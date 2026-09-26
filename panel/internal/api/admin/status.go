package admin

import (
	"encoding/json"
	"net/http"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// allowedTransitions is the bot status state machine (brief §5). A target status
// is reachable only from the listed current states.
var allowedTransitions = map[string]map[string]bool{
	"active":   {"pending": true, "paused": true},
	"paused":   {"active": true},
	"archived": {"pending": true, "paused": true, "active": true},
}

// Activate turns a dry-run-verified schema into the bot's active schema and
// flips the bot to active. Activation is REFUSED unless the schema passed a
// dry-run (invariant I8). owner/operator only.
func (h *LifecycleHandler) Activate(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	if !hasRole(id, "owner", "operator") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "insufficient role", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}
	schemaID, ok := parseUUIDParam(w, r, "schema_id")
	if !ok {
		return
	}
	sc, err := h.Store.GetSchema(r.Context(), sqlc.GetSchemaParams{ID: schemaID, BotID: bot.ID})
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "schema not found", false)
		return
	}
	if !sc.DryRunOk {
		httpx.WriteError(w, http.StatusConflict, "dry_run_required", "schema must pass a dry-run before activation", false)
		return
	}

	// Deactivate any current active schema, then activate this one. The partial
	// unique index guarantees at most one active per bot.
	if err := h.Store.DeactivateSchemas(r.Context(), bot.ID); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not deactivate current schema", false)
		return
	}
	if err := h.Store.ActivateSchema(r.Context(), sqlc.ActivateSchemaParams{ID: sc.ID, BotID: bot.ID}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not activate schema", false)
		return
	}
	if _, err := h.transition(r, id.TenantID, bot, "active"); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not set bot active", false)
		return
	}

	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "schema.activate",
		sc.ID.String(), map[string]string{"hash": sc.SchemaHash}, nil)

	httpx.WriteJSON(w, http.StatusOK, map[string]any{"status": "active", "active_schema_id": sc.ID})
}

type statusReq struct {
	Status string `json:"status"`
}

// SetStatus performs a guarded status transition (pause/resume/archive).
// owner/operator only.
func (h *LifecycleHandler) SetStatus(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	if !hasRole(id, "owner", "operator") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "insufficient role", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}
	var req statusReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Status == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "status required", false)
		return
	}
	allowedFrom, known := allowedTransitions[req.Status]
	if !known {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "unknown target status", false)
		return
	}
	if !allowedFrom[bot.Status] {
		httpx.WriteError(w, http.StatusConflict, "invalid_transition",
			"cannot move from "+bot.Status+" to "+req.Status, false)
		return
	}
	updated, err := h.transition(r, id.TenantID, bot, req.Status)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not change status", false)
		return
	}

	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "bot.status_change",
		req.Status, map[string]string{"from": bot.Status}, map[string]string{"to": updated.Status})

	httpx.WriteJSON(w, http.StatusOK, map[string]string{"status": updated.Status})
}

// Delete permanently removes a bot and all its schemas/audit-log links
// (bot_schemas cascade; audit_logs.bot_id is set null). Only owner/operator.
// Irreversible; the UI must confirm before calling this.
func (h *LifecycleHandler) Delete(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	if !hasRole(id, "owner", "operator") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "insufficient role", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}

	// Audit before deleting: audit_logs.bot_id has an FK to bots, so we must
	// record the row while the bot still exists (bot_id is SET NULL on delete).
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "bot.status_change",
		"delete", map[string]string{"name": bot.Name, "from": bot.Status}, nil)

	if err := h.Store.DeleteBot(r.Context(), sqlc.DeleteBotParams{ID: bot.ID, TenantID: id.TenantID}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not delete bot", false)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// transition updates the bot status without re-checking the transition table
// (callers gate it). Returns the updated row.
func (h *LifecycleHandler) transition(r *http.Request, tenantID uuid.UUID, bot sqlc.Bot, status string) (sqlc.Bot, error) {
	return h.Store.UpdateBotStatus(r.Context(), sqlc.UpdateBotStatusParams{
		ID: bot.ID, TenantID: tenantID, Status: status,
	})
}

// parseUUIDParam parses a path value as uuid, writing a 400 on failure.
func parseUUIDParam(w http.ResponseWriter, r *http.Request, name string) (uuid.UUID, bool) {
	v, err := uuid.Parse(r.PathValue(name))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid "+name, false)
		return uuid.Nil, false
	}
	return v, true
}
