package admin

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sadeqi-ah/botmother/panel/internal/api/ingest"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// maxSettingsBody bounds a settings PUT. Central config is small.
const maxSettingsBody = 32 << 10 // 32 KiB

type settingsResp struct {
	Values        json.RawMessage `json:"values"`
	ConfigVersion int64           `json:"config_version"`
	UpdatedAt     string          `json:"updated_at,omitempty"`
	// SecretsSet names the secret fields that hold a stored value. Their
	// values are never sent to a browser (see browserSettings).
	SecretsSet []string `json:"secrets_set,omitempty"`
}

// activeSettingsSchema returns the active schema's settings_schema, or nil.
func (h *LifecycleHandler) activeSettingsSchema(ctx context.Context, botID uuid.UUID) json.RawMessage {
	sc, err := h.Store.GetActiveSchema(ctx, botID)
	if err != nil {
		return nil
	}
	doc, err := schema.Parse(sc.Document)
	if err != nil {
		return nil
	}
	return doc.SettingsSchema
}

// browserSettings is the only shape settings leave the panel in towards a
// browser: secret fields stripped, plus which of them are set. Any role may
// read settings, so a secret in this response would reach viewers.
func browserSettings(row sqlc.BotSetting, settingsSchema json.RawMessage) settingsResp {
	var stored map[string]json.RawMessage
	_ = json.Unmarshal(row.Values, &stored)
	return settingsResp{
		Values:        stripSecretFields(row.Values, settingsSchema),
		ConfigVersion: row.ConfigVersion,
		UpdatedAt:     row.UpdatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		SecretsSet:    secretsSet(stored, secretFieldNames(settingsSchema)),
	}
}

// GetSettings handles GET /admin/bots/{id}/settings. Any authenticated role in
// the tenant may read the current central settings. A bot with no stored row
// returns an empty object at version 0.
func (h *LifecycleHandler) GetSettings(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}
	row, err := h.Store.GetBotSettings(r.Context(), bot.ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, errNoRows) {
			writeJSON(w, http.StatusOK, settingsResp{Values: json.RawMessage("{}"), ConfigVersion: 0})
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load settings", false)
		return
	}
	writeJSON(w, http.StatusOK, browserSettings(row, h.activeSettingsSchema(r.Context(), bot.ID)))
}

// PutSettings handles PUT /admin/bots/{id}/settings. owner/operator only. The
// body must be a JSON object (I1: the panel does not interpret domain meaning,
// so validation is shape+size only; the bot remains the authority). The write
// bumps config_version and audits config.update. Unlike actions, settings do NOT
// require an active bot — an operator may pre-stage config.
func (h *LifecycleHandler) PutSettings(w http.ResponseWriter, r *http.Request) {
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

	body, ok := readWriteBody(w, r, true)
	if !ok {
		return
	}
	if len(body) > maxSettingsBody {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "settings too large", false)
		return
	}
	// Must decode to a JSON object (not an array/scalar).
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(body, &obj); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "settings must be a JSON object", false)
		return
	}

	// Secrets: the browser never holds the stored values, so a blank secret
	// means "keep", null means "clear", anything else replaces it.
	settingsSchema := h.activeSettingsSchema(r.Context(), bot.ID)
	secretNames := secretFieldNames(settingsSchema)
	var replaced, cleared []string
	if len(secretNames) > 0 {
		stored := map[string]json.RawMessage{}
		if prev, err := h.Store.GetBotSettings(r.Context(), bot.ID); err == nil {
			_ = json.Unmarshal(prev.Values, &stored)
		} else if !errors.Is(err, pgx.ErrNoRows) && !errors.Is(err, errNoRows) {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load settings", false)
			return
		}
		obj, replaced, cleared = mergeSecrets(obj, stored, secretNames)
		merged, err := json.Marshal(obj)
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not save settings", false)
			return
		}
		body = merged
	}

	row, err := h.Store.UpsertBotSettings(r.Context(), sqlc.UpsertBotSettingsParams{
		BotID:  bot.ID,
		Values: body,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not save settings", false)
		return
	}
	result := map[string]any{"config_version": row.ConfigVersion}
	if len(replaced) > 0 {
		result["secrets_replaced"] = replaced
	}
	if len(cleared) > 0 {
		result["secrets_cleared"] = cleared
	}
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "config.update", "settings",
		redactSecrets(body, settingsSchema), result)
	writeJSON(w, http.StatusOK, browserSettings(row, settingsSchema))
}

// PullConfig handles GET /api/v1/bots/{id}/config — the BOT→PANEL pull endpoint
// (config_delivery=pull). It is HMAC-verified by the ingest Verifier, so the
// authenticated bot is already in the context; the {id} path segment must match
// that bot. Fields declared with "format":"secret" in the active settings_schema
// are STRIPPED before delivery unless the bot proves it needs them — the panel
// never returns secrets over a pull. Supports ETag/If-None-Match (304) keyed on
// config_version so the bot polls cheaply.
func (h *LifecycleHandler) PullConfig(w http.ResponseWriter, r *http.Request) {
	bot, ok := ingest.BotFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no verified bot", false)
		return
	}
	// The {id} in the path must match the HMAC-verified bot (defence in depth).
	if pathID, err := uuid.Parse(r.PathValue("id")); err != nil || pathID != bot.ID {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "bot id mismatch", false)
		return
	}

	row, err := h.Store.GetBotSettings(r.Context(), bot.ID)
	values := json.RawMessage("{}")
	var version int64
	if err == nil {
		values = row.Values
		version = row.ConfigVersion
	} else if !errors.Is(err, pgx.ErrNoRows) && !errors.Is(err, errNoRows) {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load config", false)
		return
	}

	// Strip secret-marked fields declared in the active settings_schema.
	if sc, serr := h.Store.GetActiveSchema(r.Context(), bot.ID); serr == nil {
		if doc, derr := schema.Parse(sc.Document); derr == nil && len(doc.SettingsSchema) > 0 {
			values = stripSecretFields(values, doc.SettingsSchema)
		}
	}

	etag := configETag(bot.ID, version)
	if match := r.Header.Get("If-None-Match"); match != "" && match == etag {
		w.Header().Set("ETag", etag)
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("ETag", etag)
	w.Header().Set("X-Config-Version", strconv.FormatInt(version, 10))
	writeJSON(w, http.StatusOK, settingsResp{Values: values, ConfigVersion: version})
}

// configETag is a weak validator keyed on the bot id + config version.
func configETag(botID uuid.UUID, version int64) string {
	sum := sha256.Sum256([]byte(botID.String() + ":" + strconv.FormatInt(version, 10)))
	return `"` + hex.EncodeToString(sum[:8]) + `"`
}

// stripSecretFields removes top-level keys whose settings_schema property is
// declared with "format":"secret". A malformed schema or values object is left
// unchanged (fail-open on the strip is safe: the schema is operator-controlled,
// and the worst case is delivering a field the operator explicitly typed). Only
// top-level secret fields are handled; nested secret fields are out of scope
// (ponytail: flat secret fields only — add recursive walk when a nested
// settings_schema needs secret stripping).
func stripSecretFields(values, settingsSchema json.RawMessage) json.RawMessage {
	var vals map[string]json.RawMessage
	if err := json.Unmarshal(values, &vals); err != nil {
		return values
	}
	var sch struct {
		Properties map[string]struct {
			Format string `json:"format"`
		} `json:"properties"`
	}
	if err := json.Unmarshal(settingsSchema, &sch); err != nil {
		return values
	}
	changed := false
	for name, prop := range sch.Properties {
		if prop.Format == "secret" {
			if _, present := vals[name]; present {
				delete(vals, name)
				changed = true
			}
		}
	}
	if !changed {
		return values
	}
	out, err := json.Marshal(vals)
	if err != nil {
		return values
	}
	return out
}

// writeJSON writes v as a JSON response with the given status.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// defaultAuditLimit / maxAuditLimit bound one page of the audit trail.
const (
	defaultAuditLimit = 50
	maxAuditLimit     = 200
)

type auditEntry struct {
	ID        uuid.UUID       `json:"id"`
	Action    string          `json:"action"`
	Target    string          `json:"target"`
	BotID     *uuid.UUID      `json:"bot_id,omitempty"`
	ActorID   *uuid.UUID      `json:"actor_user_id,omitempty"`
	Request   json.RawMessage `json:"request,omitempty"`
	Result    json.RawMessage `json:"result,omitempty"`
	CreatedAt string          `json:"created_at"`
}

// ListAuditLog handles GET /admin/bots/{id}/audit. Any authenticated role in
// the tenant may read one bot's audit trail (tenant+bot scoped). ?limit= caps
// the page (default 50, max 200).
func (h *LifecycleHandler) ListAuditLog(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}

	limit := auditLimit(r)
	rows, err := h.Store.ListAuditForBot(r.Context(), sqlc.ListAuditForBotParams{
		TenantID: id.TenantID,
		BotID:    pgtype.UUID{Bytes: bot.ID, Valid: true},
		Limit:    int32(limit),
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load audit log", false)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": auditEntries(rows)})
}

// ListTenantAudit handles GET /admin/audit (brief §7.3): the tenant-wide audit
// trail — bot writes/actions plus panel-admin events (members, passwords).
// Any authenticated role may read it. ?limit= as for the per-bot trail.
func (h *LifecycleHandler) ListTenantAudit(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	rows, err := h.Store.ListAudit(r.Context(), sqlc.ListAuditParams{
		TenantID: id.TenantID,
		Limit:    int32(auditLimit(r)),
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load audit log", false)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": auditEntries(rows)})
}

// auditLimit reads ?limit= (default 50, capped at 200).
func auditLimit(r *http.Request) int {
	limit := defaultAuditLimit
	if q := r.URL.Query().Get("limit"); q != "" {
		if n, err := strconv.Atoi(q); err == nil && n > 0 {
			limit = n
		}
	}
	if limit > maxAuditLimit {
		limit = maxAuditLimit
	}
	return limit
}

func auditEntries(rows []sqlc.AuditLog) []auditEntry {
	out := make([]auditEntry, 0, len(rows))
	for _, a := range rows {
		e := auditEntry{
			ID:        a.ID,
			Action:    a.Action,
			Target:    a.Target,
			Request:   json.RawMessage(a.Request),
			Result:    json.RawMessage(a.Result),
			CreatedAt: a.CreatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		}
		if a.BotID.Valid {
			bot := uuid.UUID(a.BotID.Bytes)
			e.BotID = &bot
		}
		if a.ActorUserID.Valid {
			actor := uuid.UUID(a.ActorUserID.Bytes)
			e.ActorID = &actor
		}
		out = append(out, e)
	}
	return out
}
