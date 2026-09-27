package alerts

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
)

type fakeLimiter struct {
	allow map[string]bool // key -> next SetNX returns ok
	err   error
	calls int
}

func (f *fakeLimiter) SetNX(_ context.Context, key string, _ time.Duration) (bool, error) {
	f.calls++
	if f.err != nil {
		return false, f.err
	}
	ok := f.allow[key]
	f.allow[key] = false // subsequent calls in-window are suppressed
	return ok, nil
}

type fakeSender struct{ sent int }

func (f *fakeSender) Send(_ context.Context, _ string) error { f.sent++; return nil }

func TestNotify(t *testing.T) {
	id := uuid.New()
	key := "bot:" + id.String() + ":alert:" + string(HealthDown)

	t.Run("first fires, second suppressed within window", func(t *testing.T) {
		lim := &fakeLimiter{allow: map[string]bool{key: true}}
		snd := &fakeSender{}
		n := &Notifier{Limiter: lim, Sender: snd}
		n.Notify(context.Background(), id, HealthDown, "down")
		n.Notify(context.Background(), id, HealthDown, "down")
		if snd.sent != 1 {
			t.Fatalf("want 1 send, got %d", snd.sent)
		}
	})

	t.Run("nil Sender is a no-op", func(t *testing.T) {
		n := &Notifier{Limiter: &fakeLimiter{allow: map[string]bool{}}}
		n.Notify(context.Background(), id, HealthDown, "down") // must not panic
	})

	t.Run("limiter error skips send", func(t *testing.T) {
		lim := &fakeLimiter{allow: map[string]bool{}, err: errors.New("redis down")}
		snd := &fakeSender{}
		n := &Notifier{Limiter: lim, Sender: snd}
		n.Notify(context.Background(), id, HealthDown, "down")
		if snd.sent != 0 {
			t.Fatalf("want 0 send on limiter error, got %d", snd.sent)
		}
	})

	t.Run("distinct conditions alert independently", func(t *testing.T) {
		k2 := "bot:" + id.String() + ":alert:" + string(NodeStale)
		lim := &fakeLimiter{allow: map[string]bool{key: true, k2: true}}
		snd := &fakeSender{}
		n := &Notifier{Limiter: lim, Sender: snd}
		n.Notify(context.Background(), id, HealthDown, "down")
		n.Notify(context.Background(), id, NodeStale, "stale")
		if snd.sent != 2 {
			t.Fatalf("want 2 sends across conditions, got %d", snd.sent)
		}
	})
}
