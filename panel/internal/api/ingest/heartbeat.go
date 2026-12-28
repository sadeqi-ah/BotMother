package ingest

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// maxHeartbeatBody bounds the heartbeat body — it is a single small object.
const maxHeartbeatBody = 8 << 10 // 8 KiB

// maxFieldLen bounds each string field so a node cannot bloat the row.
const maxFieldLen = 256

// HeartbeatStore is the store surface the heartbeat handler needs.
type HeartbeatStore interface {
	UpsertHeartbeat(ctx context.Context, arg sqlc.UpsertHeartbeatParams) error
	RetireNode(ctx context.Context, arg sqlc.RetireNodeParams) error
	TouchBotLastSeen(ctx context.Context, id uuid.UUID) error
}

// HeartbeatHandler serves POST /api/v1/ingest/nodes/heartbeat, behind
// Verifier.Verify.
type HeartbeatHandler struct {
	Store HeartbeatStore
}

type inHeartbeat struct {
	NodeID     string `json:"node_id"`
	Role       string `json:"role"`
	Region     string `json:"region"`
	ActiveJobs int32  `json:"active_jobs"`
	Capacity   int32  `json:"capacity"`
	Version    string `json:"version"`
	Retired    bool   `json:"retired"` // the node stopped on purpose: forget it
}

// Handle upserts the node's heartbeat and touches bots.last_seen_at. first_seen_at
// is set only on insert (DB default); subsequent calls only move last_seen_at.
func (h *HeartbeatHandler) Handle(w http.ResponseWriter, r *http.Request) {
	bot, ok := BotFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no verified bot", false)
		return
	}
	switch bot.Status {
	case "pending", "active":
	default:
		httpx.WriteError(w, http.StatusConflict, "bot_not_ingestable",
			"bot status does not permit ingest: "+bot.Status, false)
		return
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, maxHeartbeatBody+1))
	if err != nil || len(body) > maxHeartbeatBody {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid heartbeat body", false)
		return
	}
	var hb inHeartbeat
	if err := json.Unmarshal(body, &hb); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON body", false)
		return
	}
	if hb.NodeID == "" || !boundedStr(hb.NodeID) || !boundedStr(hb.Role) ||
		!boundedStr(hb.Region) || !boundedStr(hb.Version) {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "missing or oversized field", false)
		return
	}

	if hb.Retired {
		if err := h.Store.RetireNode(r.Context(), sqlc.RetireNodeParams{BotID: bot.ID, NodeID: hb.NodeID}); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not retire node", true)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, struct{}{})
		return
	}

	if err := h.Store.UpsertHeartbeat(r.Context(), sqlc.UpsertHeartbeatParams{
		BotID:      bot.ID,
		NodeID:     hb.NodeID,
		Role:       hb.Role,
		Region:     hb.Region,
		ActiveJobs: hb.ActiveJobs,
		Capacity:   hb.Capacity,
		Version:    hb.Version,
	}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not store heartbeat", true)
		return
	}
	if err := h.Store.TouchBotLastSeen(r.Context(), bot.ID); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not store heartbeat", true)
		return
	}

	httpx.WriteJSON(w, http.StatusOK, struct{}{})
}

// boundedStr reports whether s is valid UTF-8 within the field length cap.
func boundedStr(s string) bool {
	return utf8.RuneCountInString(s) <= maxFieldLen && utf8.ValidString(s)
}
