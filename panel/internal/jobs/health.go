package jobs

import (
	"context"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/alerts"
	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// alertThreshold is the number of consecutive polls with the same bad status
// before an alert fires (brief §14). Kept crisp so the alert triggers exactly on
// the 3rd poll and not again until the status changes.
const alertThreshold = 3

// defaultPollInterval is how often active bots are probed. "within 3 polls"
// => first health-down alert ~90s after a bot goes dark.
const defaultPollInterval = 30 * time.Second

// HealthStore is the read surface the poller needs.
type HealthStore interface {
	ListActiveBotsAll(ctx context.Context) ([]sqlc.Bot, error)
	ListStaleNodesAll(ctx context.Context) ([]sqlc.ListStaleNodesAllRow, error)
}

// Prober probes one bot's /health and classifies it ok|degraded|down. The
// production implementation signs GET /health via botclient.
type Prober interface {
	Probe(ctx context.Context, bot sqlc.Bot) botclient.Health
}

// run counts consecutive polls with one status.
type run struct {
	status  string
	polls   int
	alerted bool // an alert went out and no recovery message followed yet
}

// HealthPoller probes every active bot on a ticker, tracks runs of the same bad
// status, and raises rate-limited alerts for bots that are down or degraded, for
// their recovery, and for stale nodes.
type HealthPoller struct {
	Store    HealthStore
	Prober   Prober
	Notifier *alerts.Notifier
	Interval time.Duration
	Logger   *slog.Logger

	// runs tracks the current status run per bot. In-memory: resets on panel
	// restart. ponytail: persist to Redis if losing the count across a restart
	// during an incident matters; upgrade when restarts get frequent.
	runs map[uuid.UUID]run
}

// RunOnce executes one poll pass over all active bots + stale nodes.
func (p *HealthPoller) RunOnce(ctx context.Context) {
	if p.runs == nil {
		p.runs = map[uuid.UUID]run{}
	}
	bots, err := p.Store.ListActiveBotsAll(ctx)
	if err != nil {
		if p.Logger != nil {
			p.Logger.Error("health poll: list active bots", "err", err)
		}
		return
	}
	seen := make(map[uuid.UUID]bool, len(bots))
	for _, b := range bots {
		seen[b.ID] = true
		p.runs[b.ID] = p.judge(ctx, b, p.runs[b.ID], p.Prober.Probe(ctx, b))
	}
	// Forget bots that are no longer active so the map doesn't grow unbounded.
	for id := range p.runs {
		if !seen[id] {
			delete(p.runs, id)
		}
	}

	stale, err := p.Store.ListStaleNodesAll(ctx)
	if err != nil {
		if p.Logger != nil {
			p.Logger.Error("health poll: list stale nodes", "err", err)
		}
		return
	}
	// One message per bot: the rate limit is per bot, so a message per node would
	// name the first one and silently drop the rest. Rows are ordered by bot.
	for len(stale) > 0 {
		end := slices.IndexFunc(stale, func(n sqlc.ListStaleNodesAllRow) bool { return n.BotID != stale[0].BotID })
		if end < 0 {
			end = len(stale)
		}
		bot := stale[:end]
		stale = stale[end:]
		names := make([]string, 0, len(bot))
		for _, n := range bot {
			if len(names) == maxNamedNodes {
				names = append(names, fmt.Sprintf("and %d more", len(bot)-maxNamedNodes))
				break
			}
			names = append(names, fmt.Sprintf("%q (last seen %s)", n.NodeID, n.LastSeenAt.Format(time.RFC3339)))
		}
		p.Notifier.Notify(ctx, bot[0].BotID, alerts.NodeStale,
			fmt.Sprintf("Bot %q nodes not seen for >5m: %s", bot[0].BotName, strings.Join(names, ", ")))
	}
}

// maxNamedNodes keeps a stale-node alert readable when a whole fleet is gone.
const maxNamedNodes = 10

// judge continues or restarts the bot's status run and alerts on its transitions.
func (p *HealthPoller) judge(ctx context.Context, b sqlc.Bot, r run, h botclient.Health) run {
	if h.Status == botclient.HealthUnknown {
		return r // the panel could not ask; that says nothing about the bot
	}
	if h.Status != r.status {
		r.status, r.polls = h.Status, 0
	}
	r.polls++
	if h.Status == botclient.HealthOK {
		if r.alerted {
			p.Notifier.Notify(ctx, b.ID, alerts.HealthRecovered, fmt.Sprintf("Bot %q recovered", b.Name))
			r.alerted = false
		}
		return r
	}
	if r.polls != alertThreshold {
		return r
	}
	cond, text := alerts.HealthDown, fmt.Sprintf("Bot %q health down for %d consecutive polls", b.Name, alertThreshold)
	if h.Status == botclient.HealthDegraded {
		cond, text = alerts.HealthDegraded, fmt.Sprintf("Bot %q is degraded", b.Name)
	}
	if len(h.Problems) > 0 {
		text += ":\n- " + strings.Join(h.Problems, "\n- ")
	}
	p.Notifier.Notify(ctx, b.ID, cond, text)
	r.alerted = true
	return r
}

// Start runs RunOnce immediately then every Interval until ctx is cancelled.
// Mirrors DailyMaintenance.Start.
func (p *HealthPoller) Start(ctx context.Context) {
	if p.Interval <= 0 {
		p.Interval = defaultPollInterval
	}
	go func() {
		p.RunOnce(ctx)
		t := time.NewTicker(p.Interval)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				p.RunOnce(ctx)
			}
		}
	}()
}
