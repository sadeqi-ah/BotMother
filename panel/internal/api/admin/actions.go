package admin

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// maxWriteBody bounds an action/create/update request body. The panel does not
// interpret the body (I1); this is just an anti-abuse cap.
const maxWriteBody = 64 << 10 // 64 KiB

// loadActiveDoc loads the bot (tenant-scoped), enforces active status and
// owner/operator role, and returns the parsed active schema document. ok=false
// means a response was already written.
func (h *LifecycleHandler) loadActiveDoc(w http.ResponseWriter, r *http.Request, id httpx.Identity) (sqlc.Bot, *schema.Document, bool) {
	if !hasRole(id, "owner", "operator") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "insufficient role", false)
		return sqlc.Bot{}, nil, false
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return sqlc.Bot{}, nil, false
	}
	if bot.Status != "active" {
		httpx.WriteError(w, http.StatusConflict, "bot_not_active", "bot is not active (status: "+bot.Status+")", false)
		return sqlc.Bot{}, nil, false
	}
	sc, err := h.Store.GetActiveSchema(r.Context(), bot.ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, errNoRows) {
			httpx.WriteError(w, http.StatusConflict, "no_active_schema", "bot has no active schema", false)
			return sqlc.Bot{}, nil, false
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load active schema", false)
		return sqlc.Bot{}, nil, false
	}
	doc, err := schema.Parse(sc.Document)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "stored active schema is invalid", false)
		return sqlc.Bot{}, nil, false
	}
	return bot, doc, true
}

// readWriteBody reads a bounded, optionally-required JSON body. required=false
// allows an empty body (an action with no input_schema). ok=false means a
// response was already written.
func readWriteBody(w http.ResponseWriter, r *http.Request, required bool) ([]byte, bool) {
	body, err := io.ReadAll(io.LimitReader(r.Body, maxWriteBody+1))
	if err != nil || len(body) > maxWriteBody {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid or oversized body", false)
		return nil, false
	}
	if len(body) == 0 {
		if required {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "request body required", false)
			return nil, false
		}
		return nil, true
	}
	if !json.Valid(body) {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "body must be valid JSON", false)
		return nil, false
	}
	return body, true
}

// substituteRowID validates a row id and substitutes it for the {id} placeholder
// in path. It mirrors the GetResourceDetail guards. ok=false means a response
// was already written.
func substituteRowID(w http.ResponseWriter, path, rowID string) (string, bool) {
	if !strings.Contains(path, "{id}") {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "declared path missing {id} placeholder", false)
		return "", false
	}
	if rowID == "" || strings.Contains(rowID, "/") || strings.Contains(rowID, "..") {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid row id", false)
		return "", false
	}
	return strings.Replace(path, "{id}", url.PathEscape(rowID), 1), true
}

// idemKeyPattern bounds the key a browser may send: printable, no spaces, long
// enough not to collide by accident. The web app sends a UUID.
var idemKeyPattern = regexp.MustCompile(`^[A-Za-z0-9._:-]{8,128}$`)

// writeIdemKey returns the idempotency key for a write. The browser mints one
// when a form or confirm dialog opens and resends it on every retry of that
// submission, so a double click or a retried timeout reaches the bot with the
// same key and runs once (brief §8). A client that sends none still gets a
// fresh key per request (the bot contract always sees one), just without
// cross-retry protection. ok=false means a response was already written.
func writeIdemKey(w http.ResponseWriter, r *http.Request) (string, bool) {
	key := r.Header.Get("X-Idempotency-Key")
	if key == "" {
		return uuid.NewString(), true
	}
	if !idemKeyPattern.MatchString(key) {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid X-Idempotency-Key", false)
		return "", false
	}
	return key, true
}

// forwardWrite decrypts the bot secret, signs and forwards the write, and writes
// the mapped response. It returns the upstream status (for auditing) and ok.
// A non-2xx from the bot maps to 502 bot_error; a transport failure to 502
// bot_unreachable (retryable). A 2xx body must be valid JSON.
func (h *LifecycleHandler) forwardWrite(w http.ResponseWriter, r *http.Request, bot sqlc.Bot, method, path string, body []byte, idemKey string) (int, bool) {
	secret, err := h.decryptSecret(bot)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open bot secret", false)
		return 0, false
	}
	client := h.NewClient(bot.BaseUrl, bot.ID.String(), secret)
	resp, err := client.CallWrite(r.Context(), method, path, body, idemKey)
	if err != nil {
		httpx.WriteError(w, http.StatusBadGateway, "bot_unreachable", "could not reach bot: "+err.Error(), true)
		return 0, false
	}
	if resp.Status < 200 || resp.Status >= 300 {
		httpx.WriteError(w, http.StatusBadGateway, "bot_error", botErrorMessage(resp.Status, resp.Body), false)
		return resp.Status, false
	}
	// A 2xx with an empty body is acceptable (e.g. 204); only validate non-empty.
	if len(resp.Body) > 0 && !json.Valid(resp.Body) {
		httpx.WriteError(w, http.StatusBadGateway, "invalid_json", "bot returned invalid JSON", false)
		return resp.Status, false
	}
	// The write may have changed any resource of this bot (an order action
	// moves stock too), so drop all of its cached reads.
	if h.Cache != nil {
		if err := h.Cache.BumpGeneration(r.Context(), bot.ID); err != nil {
			slog.Warn("cache invalidation failed; reads may be stale for up to 30s", "bot_id", bot.ID, "err", err)
		}
	}
	w.Header().Set("Content-Type", "application/json")
	if len(resp.Body) == 0 {
		_, _ = w.Write([]byte("{}"))
	} else {
		_, _ = w.Write(resp.Body)
	}
	return resp.Status, true
}

// findAction returns the action with id in the list, or nil.
func findAction(list []schema.Action, id string) *schema.Action {
	for i := range list {
		if list[i].ID == id {
			return &list[i]
		}
	}
	return nil
}

// findResource returns the resource with id in the doc, or nil.
func findResource(doc *schema.Document, id string) *schema.Resource {
	for i := range doc.Resources {
		if doc.Resources[i].ID == id {
			return &doc.Resources[i]
		}
	}
	return nil
}

// RunRowAction handles POST /admin/bots/{id}/resources/{resource_id}/actions/{action_id}.
// It resolves a declared row action, substitutes the row id, signs and forwards
// the call, and audits action.execute. owner/operator only; active bots only.
func (h *LifecycleHandler) RunRowAction(w http.ResponseWriter, r *http.Request) {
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
	actID := r.PathValue("action_id")
	act := findAction(res.RowActions, actID)
	if act == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "action not declared for this resource", false)
		return
	}

	// row_id comes from the query (?row_id=...) since it is not a path segment
	// here; require it for a row action.
	rowID := r.URL.Query().Get("row_id")
	path, ok := substituteRowID(w, act.Path, rowID)
	if !ok {
		return
	}

	body, ok := readWriteBody(w, r, false)
	if !ok {
		return
	}
	key, ok := writeIdemKey(w, r)
	if !ok {
		return
	}

	status, ok := h.forwardWrite(w, r, bot, http.MethodPost, path, body, key)
	target := resID + "/" + actID + "/" + rowID
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "action.execute", target,
		redactSecrets(bodyOrNull(body), act.InputSchema), writeResult(status, ok, key))
}

// maxBulkRows bounds how many rows one bulk action may name.
const maxBulkRows = 1000

// RunBulkAction handles POST /admin/bots/{id}/resources/{resource_id}/bulk-actions/{action_id}:
// a declared action over several picked rows, whose ids the body carries under
// the action's ids_param. owner/operator only; active bots only.
func (h *LifecycleHandler) RunBulkAction(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, doc, ok := h.loadActiveDoc(w, r, id)
	if !ok {
		return
	}
	resID, actID := r.PathValue("resource_id"), r.PathValue("action_id")
	res := findResource(doc, resID)
	if res == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "resource not declared in active schema", false)
		return
	}
	act := findAction(res.BulkActions, actID)
	if act == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "bulk action not declared for this resource", false)
		return
	}
	body, ok := readWriteBody(w, r, true)
	if !ok {
		return
	}
	// An empty or missing list must never reach a bot that could read it as
	// "every row".
	var fields map[string]json.RawMessage
	var ids []json.RawMessage
	if json.Unmarshal(body, &fields) != nil || json.Unmarshal(fields[act.IDsParam], &ids) != nil ||
		len(ids) == 0 || len(ids) > maxBulkRows {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request",
			fmt.Sprintf("%s must list 1..%d rows", act.IDsParam, maxBulkRows), false)
		return
	}
	key, ok := writeIdemKey(w, r)
	if !ok {
		return
	}
	status, ok := h.forwardWrite(w, r, bot, http.MethodPost, act.Path, body, key)
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "action.execute", resID+"/"+actID,
		redactSecrets(body, act.InputSchema), writeResult(status, ok, key))
}

// RunGlobalAction handles POST /admin/bots/{id}/actions/{action_id}: a document
// global action, not attached to a row. owner/operator only; active bots only.
func (h *LifecycleHandler) RunGlobalAction(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, doc, ok := h.loadActiveDoc(w, r, id)
	if !ok {
		return
	}

	actID := r.PathValue("action_id")
	act := findAction(doc.GlobalActions, actID)
	if act == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "global action not declared", false)
		return
	}
	if strings.Contains(act.Path, "{id}") {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "global action path must not contain {id}", false)
		return
	}

	body, ok := readWriteBody(w, r, false)
	if !ok {
		return
	}
	key, ok := writeIdemKey(w, r)
	if !ok {
		return
	}

	status, ok := h.forwardWrite(w, r, bot, http.MethodPost, act.Path, body, key)
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "action.execute", actID,
		redactSecrets(bodyOrNull(body), act.InputSchema), writeResult(status, ok, key))
}

// writeResult is the audit result for a forwarded write. The key lets an
// operator match retries of one submission (same key, several audit rows) to a
// single execution on the bot.
func writeResult(status int, ok bool, key string) map[string]any {
	return map[string]any{"status": status, "ok": ok, "idempotency_key": key}
}

// bodyOrNull returns the body for auditing, or "null" when empty (so the audit
// request column is valid JSON).
func bodyOrNull(body []byte) []byte {
	if len(body) == 0 {
		return []byte("null")
	}
	return body
}

// maxBotErrMsg caps the bot-supplied text the panel shows an operator.
const maxBotErrMsg = 300

// botErrorMessage describes a non-2xx bot response. When the body is the
// contract's error envelope ({"error":{"message":...}}) its message is shown
// verbatim after the status, so an operator sees why a write was refused
// (e.g. "invalid status transition"). The panel only relays the string; it
// never branches on it (I1). Anything else falls back to the bare status.
func botErrorMessage(status int, body []byte) string {
	msg := fmt.Sprintf("bot returned status %d", status)
	var env struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(body, &env) != nil {
		return msg
	}
	text := strings.TrimSpace(strings.ToValidUTF8(env.Error.Message, ""))
	if text == "" {
		return msg
	}
	if r := []rune(text); len(r) > maxBotErrMsg {
		text = string(r[:maxBotErrMsg]) + "…"
	}
	return msg + ": " + text
}
