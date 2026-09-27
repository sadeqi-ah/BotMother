package ingest

import (
	"context"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sadeqi-ah/botmother/panel/internal/alerts"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// Contract limits (docs/07 §7.2).
const (
	maxEventsPerBatch = 500
	maxBatchBytes     = 1 << 20 // 1 MiB
	maxPayloadBytes   = 8 << 10 // 8 KiB per event
	suspiciousSkew    = 24 * time.Hour
	dailyCapDefault   = 1_000_000
	dailyCapTTL       = 48 * time.Hour
)

// Counter is the per-bot daily ingest counter (brief §8). IncrBy adds n and
// returns the value AFTER the increment. A non-nil error is treated as "cap
// unknown" and the request is allowed (counting is best-effort; the DB is the
// source of truth). Backed by cache.Client.IncrBy in production.
type Counter interface {
	IncrBy(ctx context.Context, key string, n int64, ttl time.Duration) (int64, error)
}

// EventStore is the tx-capable store surface the events handler needs. The
// concrete *store.Store satisfies this via a small adapter (see main.go).
type EventStore interface {
	// WithTx runs fn inside a single transaction with a *sqlc.Queries bound to
	// it. A returned error rolls the whole batch back (brief §5).
	WithTx(ctx context.Context, fn func(q *sqlc.Queries) error) error
}

// EventsHandler serves POST /api/v1/ingest/events. It runs behind Verifier.Verify
// so the bot is already authenticated and attached to the context.
type EventsHandler struct {
	Store    EventStore
	Counter  Counter          // nil => no daily cap enforcement (dev)
	Cap      int64            // per-bot daily cap; 0 => dailyCapDefault
	Notifier *alerts.Notifier // nil => no cap alert (dev-safe)
}

// inEvent is one incoming event. bot_id in the body is IGNORED (I2): the bot is
// resolved from the verified header only.
type inEvent struct {
	Type           string          `json:"type"`
	IdempotencyKey string          `json:"idempotency_key"`
	OccurredAt     time.Time       `json:"occurred_at"`
	TelegramUserID *int64          `json:"telegram_user_id"`
	CorrelationID  *string         `json:"correlation_id"`
	Payload        json.RawMessage `json:"payload"`
}

type ingestReq struct {
	Events []json.RawMessage `json:"events"`
}

type errItem struct {
	Index int    `json:"index"`
	Code  string `json:"code"`
}

type ingestResp struct {
	Accepted   int       `json:"accepted"`
	Duplicates int       `json:"duplicates"`
	Rejected   int       `json:"rejected"`
	Errors     []errItem `json:"errors"`
}

// Handle validates and stores a batch. The whole batch is one transaction so a
// crash can't leave event_keys rows without their events or double-count
// rollups (brief §5).
func (h *EventsHandler) Handle(w http.ResponseWriter, r *http.Request) {
	bot, ok := BotFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no verified bot", false)
		return
	}
	// Status gate (§7.2): pending + active may post; disabled/archived may not.
	switch bot.Status {
	case "pending", "active":
	default:
		httpx.WriteError(w, http.StatusConflict, "bot_not_ingestable",
			"bot status does not permit ingest: "+bot.Status, false)
		return
	}

	// Bound the body BEFORE parsing (trust boundary). +1 so we can detect
	// oversize rather than silently truncating.
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBatchBytes+1))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "unreadable body", false)
		return
	}
	if len(body) > maxBatchBytes {
		httpx.WriteError(w, http.StatusRequestEntityTooLarge, "batch_too_large",
			"request body exceeds 1 MB", false)
		return
	}

	var req ingestReq
	if err := json.Unmarshal(body, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON body", false)
		return
	}
	if len(req.Events) > maxEventsPerBatch {
		httpx.WriteError(w, http.StatusRequestEntityTooLarge, "too_many_events",
			"at most 500 events per request", false)
		return
	}

	// Daily cap: reserve capacity for the whole batch up front (§8). Exceed =>
	// 429, nothing written. Counting is best-effort; a Counter error allows.
	if h.Counter != nil && len(req.Events) > 0 {
		capLimit := h.Cap
		if capLimit <= 0 {
			capLimit = dailyCapDefault
		}
		key := "bot:" + bot.ID.String() + ":ingest_count:" + time.Now().UTC().Format("2006-01-02")
		if n, cerr := h.Counter.IncrBy(r.Context(), key, int64(len(req.Events)), dailyCapTTL); cerr == nil {
			if n > capLimit {
				h.Notifier.Notify(r.Context(), bot.ID, alerts.CapExceeded,
					"Bot \""+bot.Name+"\" exceeded its daily ingest cap")
				httpx.WriteError(w, http.StatusTooManyRequests, "daily_cap_exceeded",
					"daily ingest cap exceeded", true)
				return
			}
		}
	}

	resp := ingestResp{Errors: []errItem{}}
	now := time.Now()

	txErr := h.Store.WithTx(r.Context(), func(q *sqlc.Queries) error {
		wrote := false
		for i, raw := range req.Events {
			// Per-event payload/shape validation is a rejection, not a batch
			// abort (§7.2): count it and continue.
			if len(raw) > maxPayloadBytes+512 { // event envelope + payload budget
				resp.Rejected++
				resp.Errors = append(resp.Errors, errItem{Index: i, Code: "event_too_large"})
				continue
			}
			var ev inEvent
			if err := json.Unmarshal(raw, &ev); err != nil {
				resp.Rejected++
				resp.Errors = append(resp.Errors, errItem{Index: i, Code: "malformed"})
				continue
			}
			if ev.Type == "" || ev.IdempotencyKey == "" || ev.OccurredAt.IsZero() {
				resp.Rejected++
				resp.Errors = append(resp.Errors, errItem{Index: i, Code: "missing_field"})
				continue
			}
			if len(ev.Payload) > maxPayloadBytes {
				resp.Rejected++
				resp.Errors = append(resp.Errors, errItem{Index: i, Code: "payload_too_large"})
				continue
			}

			// Dedup: insert the key first; 0 rows affected => duplicate.
			n, err := q.InsertEventKey(r.Context(), sqlc.InsertEventKeyParams{
				BotID:          bot.ID,
				IdempotencyKey: ev.IdempotencyKey,
			})
			if err != nil {
				return err
			}
			if n == 0 {
				resp.Duplicates++
				continue
			}

			// >24h from now => stored with time_suspicious, NOT rejected.
			suspicious := math.Abs(ev.OccurredAt.Sub(now).Seconds()) > suspiciousSkew.Seconds()

			if err := q.InsertEvent(r.Context(), sqlc.InsertEventParams{
				BotID:          bot.ID,
				Type:           ev.Type,
				IdempotencyKey: ev.IdempotencyKey,
				OccurredAt:     ev.OccurredAt,
				TelegramUserID: ev.TelegramUserID,
				CorrelationID:  ev.CorrelationID,
				Payload:        payloadBytes(ev.Payload),
				TimeSuspicious: suspicious,
			}); err != nil {
				return err
			}
			if err := q.UpsertRollup(r.Context(), sqlc.UpsertRollupParams{
				BotID: bot.ID,
				Type:  ev.Type,
				Day:   pgDate(ev.OccurredAt),
			}); err != nil {
				return err
			}
			resp.Accepted++
			wrote = true
		}
		if wrote {
			if err := q.TouchBotLastSeen(r.Context(), bot.ID); err != nil {
				return err
			}
		}
		return nil
	})
	if txErr != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not store events", true)
		return
	}

	httpx.WriteJSON(w, http.StatusOK, resp)
}

// payloadBytes returns nil for an absent payload so the column stays NULL.
func payloadBytes(p json.RawMessage) []byte {
	if len(p) == 0 {
		return nil
	}
	return []byte(p)
}

// pgDate truncates t to a UTC calendar day for the rollup key.
func pgDate(t time.Time) pgtype.Date {
	u := t.UTC()
	return pgtype.Date{
		Time:  time.Date(u.Year(), u.Month(), u.Day(), 0, 0, 0, 0, time.UTC),
		Valid: true,
	}
}
