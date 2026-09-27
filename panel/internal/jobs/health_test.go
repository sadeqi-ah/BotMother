package jobs

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/alerts"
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
type scriptProber struct{ result string }

func (s *scriptProber) Probe(context.Context, sqlc.Bot) string { return s.result }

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

type countingSender struct{ n int }

func (c *countingSender) Send(context.Context, string) error { c.n++; return nil }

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
