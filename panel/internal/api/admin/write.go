package admin

import (
	"encoding/json"
	"net/http"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
)

// CreateResource handles POST /admin/bots/{id}/resources/{resource_id}: it
// forwards a declared create to the bot. owner/operator only; active bots only;
// body required. Audits resource.create.
func (h *LifecycleHandler) CreateResource(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, doc, ok := h.loadActiveDoc(w, r, id)
	if !ok {
		return
	}

	resID := r.PathValue("resource_id")
	res := findResource(doc, resID)
	if res == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "resource not declared in active schema", false)
		return
	}
	if res.Create == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "create not declared for this resource", false)
		return
	}

	body, ok := readWriteBody(w, r, true)
	if !ok {
		return
	}

	status, ok := h.forwardWrite(w, r, bot, res.Create.Method, res.Create.Path, body)
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "resource.create", resID,
		json.RawMessage(body), map[string]any{"status": status, "ok": ok})
}

// UpdateResource handles PATCH /admin/bots/{id}/resources/{resource_id}/{row_id}:
// it substitutes the row id and forwards a declared update. owner/operator only;
// active bots only; body required. Audits resource.update.
func (h *LifecycleHandler) UpdateResource(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, doc, ok := h.loadActiveDoc(w, r, id)
	if !ok {
		return
	}

	resID := r.PathValue("resource_id")
	res := findResource(doc, resID)
	if res == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "resource not declared in active schema", false)
		return
	}
	if res.Update == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "update not declared for this resource", false)
		return
	}

	rowID := r.PathValue("row_id")
	path, ok := substituteRowID(w, res.Update.Path, rowID)
	if !ok {
		return
	}

	body, ok := readWriteBody(w, r, true)
	if !ok {
		return
	}

	status, ok := h.forwardWrite(w, r, bot, res.Update.Method, path, body)
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "resource.update", resID+"/"+rowID,
		json.RawMessage(body), map[string]any{"status": status, "ok": ok})
}
