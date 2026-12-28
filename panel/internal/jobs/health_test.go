package jobs

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/alerts"
	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

type fakeHealthStore struct {
	bots  []sqlc.Bot
	stale []sqlc.ListStaleNodesAllRow
}

func (f *fakeHealthStore) ListActiveBotsAll(context.Context) ([]sqlc.Bot, error) { return f.bots, nil }
func (f *fakeHealthStore) ListStaleNodesAll(context.Context) ([]sqlc.ListStaleNodesAllRow, error) {
	return f.stale, nil
}

// scriptProber returns a fixed classification for every bot.
type scriptProber struct {
	result   string
	problems []string
}

func (s *scriptProber) Probe(context.Context, sqlc.Bot) botclient.Health {
	return botclient.Health{Status: s.result, Problems: s.problems}
}

// countingLimiter always allows the first SetNX per key, then suppresses —
// mirrors the real 15m window well enough for the test.
type countingLimiter struct{ seen map[string]bool }

func (c *countingLimiter) SetNX(_ context.Context, key string, _ time.Duration) (bool, error) {
	if c.seen == nil {
		c.seen = map[string]bool{}
	}
	if c.seen[key] {
		return false, nil
	}
	c.seen[key] = true
	return true, nil
}

type countingSender struct {
	n    int
	last string
}

func (c *countingSender) Send(_ context.Context, text string) error {
	c.n++
	c.last = text
	return nil
}

func newPoller(store HealthStore, prober Prober) (*HealthPoller, *countingSender) {
	snd := &countingSender{}
	n := &alerts.Notifier{Limiter: &countingLimiter{}, Sender: snd}
	return &HealthPoller{Store: store, Prober: prober, Notifier: n}, snd
}

func TestHealthPoller_DownThreshold(t *testing.T) {
	bot := sqlc.Bot{ID: uuid.New(), Name: "acme", Status: "active"}
	store := &fakeHealthStore{bots: []sqlc.Bot{bot}}
	p, snd := newPoller(store, &scriptProber{result: "down"})

	// Polls 1 and 2: no alert yet.
	p.RunOnce(context.Background())
	p.RunOnce(context.Background())
	if snd.n != 0 {
		t.Fatalf("want 0 alerts before threshold, got %d", snd.n)
	}
	// Poll 3: exactly one alert.
	p.RunOnce(context.Background())
	if snd.n != 1 {
		t.Fatalf("want 1 alert on 3rd down poll, got %d", snd.n)
	}
	// Poll 4: still down, but rate-limited => no new alert.
	p.RunOnce(context.Background())
	if snd.n != 1 {
		t.Fatalf("want alert suppressed within window, got %d", snd.n)
	}
}

func TestHealthPoller_RecoveryResets(t *testing.T) {
	bot := sqlc.Bot{ID: uuid.New(), Name: "acme", Status: "active"}
	store := &fakeHealthStore{bots: []sqlc.Bot{bot}}
	prober := &scriptProber{result: "down"}
	p, snd := newPoller(store, prober)

	p.RunOnce(context.Background())
	p.RunOnce(context.Background())
	// Recover before the 3rd down poll.
	prober.result = "ok"
	p.RunOnce(context.Background())
	// Down again: counter reset, so 2 more downs must not alert yet.
	prober.result = "down"
	p.RunOnce(context.Background())
	p.RunOnce(context.Background())
	if snd.n != 0 {
		t.Fatalf("recovery must reset the down counter, got %d alerts", snd.n)
	}
}

func TestHealthPoller_StaleNode(t *testing.T) {
	store := &fakeHealthStore{stale: []sqlc.ListStaleNodesAllRow{
		{BotID: uuid.New(), BotName: "acme", NodeID: "eu-1", LastSeenAt: time.Now().Add(-10 * time.Minute)},
	}}
	p, snd := newPoller(store, &scriptProber{result: "ok"})
	p.RunOnce(context.Background())
	if snd.n != 1 {
		t.Fatalf("want 1 node-stale alert, got %d", snd.n)
	}
}

func TestHealthPoller_StaleNodesOfOneBotShareAMessage(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	row := func(bot uuid.UUID, node string) sqlc.ListStaleNodesAllRow {
		return sqlc.ListStaleNodesAllRow{BotID: bot, BotName: "acme", NodeID: node, LastSeenAt: time.Now().Add(-10 * time.Minute)}
	}
	p, snd := newPoller(&fakeHealthStore{stale: []sqlc.ListStaleNodesAllRow{row(a, "a-1"), row(b, "b-1"), row(b, "b-2")}}, &scriptProber{result: "ok"})
	p.RunOnce(context.Background())
	if snd.n != 2 || !strings.Contains(snd.last, "b-1") || !strings.Contains(snd.last, "b-2") {
		t.Fatalf("%d alerts, last %q", snd.n, snd.last)
	}
}

func TestHealthPoller_DegradedThenRecovered(t *testing.T) {
	store := &fakeHealthStore{bots: []sqlc.Bot{{ID: uuid.New(), Name: "acme", Status: "active"}}}
	prober := &scriptProber{result: "degraded", problems: []string{"no worker online"}}
	p, snd := newPoller(store, prober)
	poll := func(times int) {
		for range times {
			p.RunOnce(context.Background())
		}
	}
	poll(2)
	if snd.n != 0 {
		t.Fatal("alerted before the threshold")
	}
	poll(3)
	if snd.n != 1 || !strings.Contains(snd.last, "no worker online") {
		t.Fatalf("%d alerts, last %q", snd.n, snd.last)
	}
	prober.result = "unknown" // the panel's own trouble is not a recovery
	poll(1)
	if snd.n != 1 {
		t.Fatalf("unknown was treated as a change: %q", snd.last)
	}
	prober.result = "ok"
	poll(3)
	if snd.n != 2 || !strings.Contains(snd.last, "recovered") {
		t.Fatalf("%d alerts, last %q", snd.n, snd.last)
	}
}
