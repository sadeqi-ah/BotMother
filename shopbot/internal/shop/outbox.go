package shop

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
)

// outboxCap bounds memory while the panel is unreachable. The oldest events
// are dropped first; the panel dedups by idempotency key, so a redelivered
// event is harmless but a lost one is gone.
const outboxCap = 10_000

// outbox buffers domain facts as panel events and flushes them in batches,
// so a slow or unreachable panel never blocks a checkout.
type outbox struct {
	mu      sync.Mutex
	pending []botsdk.Event
	botID   string
	now     func() time.Time
	log     *slog.Logger
}

func (o *outbox) add(facts ...Fact) {
	if len(facts) == 0 {
		return
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	at := o.now().UTC()
	for _, f := range facts {
		o.pending = append(o.pending, botsdk.Event{
			Type:           f.Type,
			IdempotencyKey: "shop:" + o.botID + ":" + f.Key,
			OccurredAt:     at,
			TelegramUserID: f.UserID,
			Payload:        botsdk.Payload{Title: f.Title, Fields: f.Fields},
		})
	}
	if over := len(o.pending) - outboxCap; over > 0 {
		o.log.Warn("outbox full; dropping oldest events", "dropped", over)
		o.pending = o.pending[over:]
	}
}

func (o *outbox) take() []botsdk.Event {
	o.mu.Lock()
	defer o.mu.Unlock()
	out := o.pending
	o.pending = nil
	return out
}

// putBack re-queues events that failed to send, ahead of newer ones.
func (o *outbox) putBack(evs []botsdk.Event) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.pending = append(evs, o.pending...)
}

// run flushes every interval until ctx ends. Transport and 5xx failures are
// retried on the next tick; the daily cap (429) drops the batch since
// retrying it would only fail again today.
func (o *outbox) run(ctx context.Context, bot *botsdk.Bot, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		evs := o.take()
		if len(evs) == 0 {
			continue
		}
		res, err := bot.Emit(ctx, evs...)
		switch {
		case errors.Is(err, botsdk.ErrDailyCap):
			o.log.Error("daily event cap reached; dropping batch", "events", len(evs))
		case err != nil:
			o.log.Warn("emit failed; will retry", "events", len(evs), "err", err)
			o.putBack(evs)
		default:
			o.log.Info("events sent", "accepted", res.Accepted, "duplicates", res.Duplicates, "rejected", res.Rejected)
		}
	}
}
