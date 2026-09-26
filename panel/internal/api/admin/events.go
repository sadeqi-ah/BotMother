package admin

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// defaultEventLimit / maxEventLimit bound a page of the timeline.
const (
	defaultEventLimit = 50
	maxEventLimit     = 200
	maxRollupWindow   = 365
)

// eventOut is the JSON shape returned for one event in the timeline.
type eventOut struct {
	ID             uuid.UUID       `json:"id"`
	Type           string          `json:"type"`
	OccurredAt     time.Time       `json:"occurred_at"`
	ReceivedAt     time.Time       `json:"received_at"`
	TelegramUserID *int64          `json:"telegram_user_id,omitempty"`
	CorrelationID  *string         `json:"correlation_id,omitempty"`
	Payload        json.RawMessage `json:"payload"`
	TimeSuspicious bool            `json:"time_suspicious"`
}

type eventsResp struct {
	Events     []eventOut `json:"events"`
	NextCursor string     `json:"next_cursor,omitempty"`
}

// ListEvents handles GET /admin/bots/{id}/events. All roles may read.
// Cursor pagination over (occurred_at desc, id desc). Optional ?type= filter,
// restricted to declared event types.
func (h *LifecycleHandler) ListEvents(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}

	limit := defaultEventLimit
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n <= 0 {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid limit", false)
			return
		}
		limit = min(n, maxEventLimit)
	}

	params := sqlc.ListEventsParams{BotID: bot.ID, Limit: int32(limit + 1)}

	// Optional type filter: must be a declared event type (I4).
	if t := r.URL.Query().Get("type"); t != "" {
		if !h.eventTypeDeclared(r, bot.ID, t) {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "undeclared event type", false)
			return
		}
		params.Type = &t
	}

	// Optional cursor.
	if c := r.URL.Query().Get("cursor"); c != "" {
		ts, cid, err := decodeCursor(c)
		if err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid cursor", false)
			return
		}
		params.BeforeTs = pgtype.Timestamptz{Time: ts, Valid: true}
		params.BeforeID = pgtype.UUID{Bytes: cid, Valid: true}
	}

	rows, err := h.Store.ListEvents(r.Context(), params)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list events", false)
		return
	}

	resp := eventsResp{Events: make([]eventOut, 0, limit)}
	// Over-fetched one row to know whether another page exists.
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	for _, e := range rows {
		resp.Events = append(resp.Events, eventOut{
			ID:             e.ID,
			Type:           e.Type,
			OccurredAt:     e.OccurredAt,
			ReceivedAt:     e.ReceivedAt,
			TelegramUserID: e.TelegramUserID,
			CorrelationID:  e.CorrelationID,
			Payload:        json.RawMessage(e.Payload),
			TimeSuspicious: e.TimeSuspicious,
		})
	}
	if hasMore && len(rows) > 0 {
		last := rows[len(rows)-1]
		resp.NextCursor = encodeCursor(last.OccurredAt, last.ID)
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

type rollupOut struct {
	Type  string `json:"type"`
	Day   string `json:"day"`
	Count int64  `json:"count"`
}

// ListRollups handles GET /admin/bots/{id}/events/rollups?window_days=N.
// Feeds dashboard `events` cards. All roles may read.
func (h *LifecycleHandler) ListRollups(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}

	window := 30
	if v := r.URL.Query().Get("window_days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n <= 0 {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid window_days", false)
			return
		}
		window = min(n, maxRollupWindow)
	}
	since := time.Now().UTC().AddDate(0, 0, -window)
	rows, err := h.Store.ListRollups(r.Context(), sqlc.ListRollupsParams{
		BotID: bot.ID,
		Day:   pgtype.Date{Time: time.Date(since.Year(), since.Month(), since.Day(), 0, 0, 0, 0, time.UTC), Valid: true},
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list rollups", false)
		return
	}
	out := make([]rollupOut, 0, len(rows))
	for _, rr := range rows {
		out = append(out, rollupOut{Type: rr.Type, Day: rr.Day.Time.Format("2006-01-02"), Count: rr.Count})
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"rollups": out, "window_days": window})
}

// eventTypeDeclared reports whether t is a declared event type in the bot's
// active schema (I4: nothing undeclared is queryable).
func (h *LifecycleHandler) eventTypeDeclared(r *http.Request, botID uuid.UUID, t string) bool {
	sc, err := h.Store.GetActiveSchema(r.Context(), botID)
	if err != nil {
		return false
	}
	doc, err := schema.Parse(sc.Document)
	if err != nil {
		return false
	}
	for _, e := range doc.Events {
		if e.Type == t {
			return true
		}
	}
	return false
}

// --- cursor helpers -------------------------------------------------------
// The cursor is opaque base64 of "<unixnano>:<uuid>", matching the
// (occurred_at desc, id desc) sort so paging is stable across equal timestamps.

func encodeCursor(ts time.Time, id uuid.UUID) string {
	raw := strconv.FormatInt(ts.UTC().UnixNano(), 10) + ":" + id.String()
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeCursor(s string) (time.Time, uuid.UUID, error) {
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return time.Time{}, uuid.Nil, err
	}
	nanoStr, idStr, ok := strings.Cut(string(b), ":")
	if !ok {
		return time.Time{}, uuid.Nil, errors.New("bad cursor")
	}
	nano, err := strconv.ParseInt(nanoStr, 10, 64)
	if err != nil {
		return time.Time{}, uuid.Nil, err
	}
	id, err := uuid.Parse(idStr)
	if err != nil {
		return time.Time{}, uuid.Nil, err
	}
	return time.Unix(0, nano).UTC(), id, nil
}
