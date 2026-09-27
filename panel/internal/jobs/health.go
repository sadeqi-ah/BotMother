package jobs

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/alerts"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// downThreshold is the number of consecutive failed polls before a health-down
// alert fires (brief §14). Kept crisp so the alert triggers exactly on the 3rd
// poll; the 15m rate limit in the notifier prevents re-fires while still down.
const downThreshold = 3

// defaultPollInterval is how often active bots are probed. "within 3 polls"
// => first health-down alert ~90s after a bot goes dark.
const defaultPollInterval = 30 * time.Second

// HealthStore is the read surface the poller needs.
type HealthStore interface {
	ListActiveBotsAll(ctx context.Context) ([]sqlc.Bot, error)
	ListStaleNodesAll(ctx context.Context) ([]sqlc.ListStaleNodesAllRow, error)
}

// Prober probes one bot's /health and classifies it ok|degraded|down. The
// production implementation signs GET /health via botclient; the poller only
// cares whether it is "down".
type Prober interface {
	Probe(ctx context.Context, bot sqlc.Bot) string
}

// HealthPoller probes every active bot on a ticker, tracks consecutive-down
// runs, and raises rate-limited alerts for health-down and node-stale.
type HealthPoller struct {
	Store    HealthStore
	Prober   Prober
	Notifier *alerts.Notifier
	Interval time.Duration
	Logger   *slog.Logger

	// downs tracks consecutive down-polls per bot. In-memory: resets on panel
	// restart. ponytail: persist to Redis if losing the count across a restart
	// during an incident matters; upgrade when restarts get frequent.
	downs map[uuid.UUID]int
}

// RunOnce executes one poll pass over all active bots + stale nodes.
func (p *HealthPoller) RunOnce(ctx context.Context) {
	if p.downs == nil {
		p.downs = map[uuid.UUID]int{}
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
		if p.Prober.Probe(ctx, b) == "down" {
			p.downs[b.ID]++
			if p.downs[b.ID] == downThreshold {
				p.Notifier.Notify(ctx, b.ID, alerts.HealthDown,
					fmt.Sprintf("Bot %q health down for %d consecutive polls", b.Name, downThreshold))
			}
		} else {
			p.downs[b.ID] = 0 // recovered (or degraded, which is not "down")
		}
	}
	// Forget bots that are no longer active so the map doesn't grow unbounded.
	for id := range p.downs {
		if !seen[id] {
			delete(p.downs, id)
		}
	}

	stale, err := p.Store.ListStaleNodesAll(ctx)
	if err != nil {
		if p.Logger != nil {
			p.Logger.Error("health poll: list stale nodes", "err", err)
		}
		return
	}
	for _, n := range stale {
		p.Notifier.Notify(ctx, n.BotID, alerts.NodeStale,
			fmt.Sprintf("Bot %q node %q not seen for >5m (last seen %s)",
				n.BotName, n.NodeID, n.LastSeenAt.Format(time.RFC3339)))
	}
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
