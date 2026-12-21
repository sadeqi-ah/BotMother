package ingest

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/alerts"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// fakeCounter drives the daily-cap path. err simulates Redis down (=> allow).
type fakeCounter struct {
	total int64
	err   error
}

func (c *fakeCounter) IncrBy(_ context.Context, _ string, n int64, _ time.Duration) (int64, error) {
	if c.err != nil {
		return 0, c.err
	}
	c.total += n
	return c.total, nil
}

// fakeStore records whether the batch transaction was ever opened. When run is
// true it invokes fn against a nil *sqlc.Queries only if the test expects the
// happy path (guarded so cap-reject tests never dereference it).
type fakeStore struct {
	txCalled bool
	run      func(fn func(q *sqlc.Queries) error) error
}

func (s *fakeStore) WithTx(_ context.Context, fn func(q *sqlc.Queries) error) error {
	s.txCalled = true
	if s.run != nil {
		return s.run(fn)
	}
	return nil
}

// ctxWithBot injects a verified bot the way Verify would.
func ctxWithBot(b sqlc.Bot) context.Context {
	return context.WithValue(context.Background(), botCtxKey{}, b)
}

func post(body string) *http.Request {
	r := httptest.NewRequest("POST", "/api/v1/ingest/events", strings.NewReader(body))
	return r
}

func TestEventsCapReservesWholeBatch(t *testing.T) {
	bot := sqlc.Bot{ID: uuid.New(), Status: "active"}
	// cap=5, batch of 3 pushes total from 4 -> 7 > 5: reject, nothing written.
	counter := &fakeCounter{total: 4}
	store := &fakeStore{}
	sender := &capSender{}
	notifier := &alerts.Notifier{Sender: sender}
	h := &EventsHandler{Store: store, Counter: counter, Cap: 5, Notifier: notifier}

	body := `{"events":[{"type":"a","idempotency_key":"1","occurred_at":"2026-09-26T00:00:00Z"},` +
		`{"type":"a","idempotency_key":"2","occurred_at":"2026-09-26T00:00:00Z"},` +
		`{"type":"a","idempotency_key":"3","occurred_at":"2026-09-26T00:00:00Z"}]}`
	rec := httptest.NewRecorder()
	req := post(body).WithContext(ctxWithBot(bot))
	h.Handle(rec, req)

	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("code = %d, want 429", rec.Code)
	}
	if store.txCalled {
		t.Error("cap exceeded but transaction was opened (should write nothing)")
	}
	if sender.sent != 1 {
		t.Errorf("cap exceeded should raise exactly one alert, got %d", sender.sent)
	}
}

// capSender counts alert sends for the cap-exceeded test.
type capSender struct{ sent int }

func (c *capSender) Send(context.Context, string) error { c.sent++; return nil }

func TestEventsCounterErrorAllows(t *testing.T) {
	bot := sqlc.Bot{ID: uuid.New(), Status: "active"}
	store := &fakeStore{} // WithTx returns nil, no fn run
	h := &EventsHandler{Store: store, Counter: &fakeCounter{err: errBoom}, Cap: 1}

	rec := httptest.NewRecorder()
	req := post(`{"events":[{"type":"a","idempotency_key":"1","occurred_at":"2026-09-26T00:00:00Z"}]}`).
		WithContext(ctxWithBot(bot))
	h.Handle(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("counter error should allow; code = %d, want 200", rec.Code)
	}
	if !store.txCalled {
		t.Error("counter error should still open the transaction")
	}
}

func TestEventsStatusGate(t *testing.T) {
	for _, st := range []string{"disabled", "archived"} {
		bot := sqlc.Bot{ID: uuid.New(), Status: st}
		store := &fakeStore{}
		h := &EventsHandler{Store: store, Counter: &fakeCounter{}, Cap: 100}
		rec := httptest.NewRecorder()
		req := post(`{"events":[]}`).WithContext(ctxWithBot(bot))
		h.Handle(rec, req)
		if rec.Code != http.StatusConflict {
			t.Errorf("status %q: code = %d, want 409", st, rec.Code)
		}
		if store.txCalled {
			t.Errorf("status %q: non-ingestable bot opened a transaction", st)
		}
	}
}

func TestEventsTooManyEvents(t *testing.T) {
	bot := sqlc.Bot{ID: uuid.New(), Status: "active"}
	store := &fakeStore{}
	h := &EventsHandler{Store: store, Counter: &fakeCounter{}, Cap: 10_000_000}

	var evs []string
	for i := 0; i < maxEventsPerBatch+1; i++ {
		evs = append(evs, `{"type":"a","idempotency_key":"x","occurred_at":"2026-09-26T00:00:00Z"}`)
	}
	rec := httptest.NewRecorder()
	req := post(`{"events":[` + strings.Join(evs, ",") + `]}`).WithContext(ctxWithBot(bot))
	h.Handle(rec, req)

	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("code = %d, want 413", rec.Code)
	}
	if store.txCalled {
		t.Error("oversize batch opened a transaction")
	}
}

func TestEventsUnauthorizedWithoutBot(t *testing.T) {
	h := &EventsHandler{Store: &fakeStore{}, Counter: &fakeCounter{}}
	rec := httptest.NewRecorder()
	h.Handle(rec, post(`{"events":[]}`)) // no bot in context
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("code = %d, want 401", rec.Code)
	}
}

func TestPgDateTruncatesToUTCDay(t *testing.T) {
	// A late-evening non-UTC instant must land on the correct UTC calendar day.
	in := time.Date(2026, 9, 26, 23, 30, 0, 0, time.FixedZone("x", 2*3600)) // 21:30Z
	d := pgDate(in)
	if !d.Valid {
		t.Fatal("date not valid")
	}
	y, m, day := d.Time.Date()
	if y != 2026 || m != time.September || day != 26 {
		t.Errorf("pgDate = %04d-%02d-%02d, want 2026-09-26", y, m, day)
	}
	if d.Time.Hour() != 0 || d.Time.Location() != time.UTC {
		t.Errorf("pgDate not truncated to UTC midnight: %v", d.Time)
	}
}

func TestPayloadBytesNilForEmpty(t *testing.T) {
	if payloadBytes(nil) != nil {
		t.Error("nil payload should stay nil (SQL NULL)")
	}
	if payloadBytes(json.RawMessage(`{}`)) == nil {
		t.Error("non-empty payload dropped")
	}
}

var errBoom = errBoomT("boom")

type errBoomT string

func (e errBoomT) Error() string { return string(e) }
