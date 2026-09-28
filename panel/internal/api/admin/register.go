package admin

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/crypto"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

type registerReq struct {
	Name         string `json:"name"`
	BaseURL      string `json:"base_url"`
	SchemaSource string `json:"schema_source"`
	Icon         string `json:"icon"`
}

type registerResp struct {
	ID     uuid.UUID `json:"id"`
	Name   string    `json:"name"`
	Status string    `json:"status"`
	// Secret is shown exactly ONCE. It is never stored in plaintext and never
	// returned again (brief §12.1).
	Secret string `json:"secret"`
}

var validSchemaSource = map[string]bool{
	"remote": true, "local": true, "remote_with_override": true,
}

// Register mints a bot + HMAC secret, encrypts the secret at rest, and returns
// the plaintext secret once. Only owner/operator may register.
func (h *LifecycleHandler) Register(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	if !hasRole(id, "owner", "operator") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "insufficient role", false)
		return
	}

	var req registerReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil ||
		req.Name == "" || req.BaseURL == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "name and base_url required", false)
		return
	}
	if !validSchemaSource[req.SchemaSource] {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid schema_source", false)
		return
	}

	secret := newSecret()
	enc, keyID, err := crypto.Encrypt(h.EncKeys, h.ActiveEncKey, []byte(secret))
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not seal secret", false)
		return
	}

	bot, err := h.Store.CreateBot(r.Context(), sqlc.CreateBotParams{
		TenantID:      id.TenantID,
		Name:          req.Name,
		BaseUrl:       req.BaseURL,
		SchemaSource:  req.SchemaSource,
		HmacSecretEnc: enc,
		EncKeyID:      keyID,
		Icon:          req.Icon,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not create bot", false)
		return
	}

	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "bot.status_change",
		"create", map[string]string{"name": req.Name}, map[string]string{"status": "pending"})

	httpx.WriteJSON(w, http.StatusOK, registerResp{
		ID:     bot.ID,
		Name:   bot.Name,
		Status: bot.Status,
		Secret: secret,
	})
}

// RotateSecret mints a new secret, moving the current one to the previous slot
// (the 24h previous-secret validity window is enforced in M6). Shown once.
func (h *LifecycleHandler) RotateSecret(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	if !hasRole(id, "owner", "operator") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "insufficient role", false)
		return
	}
	botID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bot id", false)
		return
	}
	if _, err := h.Store.GetBot(r.Context(), sqlc.GetBotParams{ID: botID, TenantID: id.TenantID}); err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "bot not found", false)
		return
	}

	secret := newSecret()
	enc, keyID, err := crypto.Encrypt(h.EncKeys, h.ActiveEncKey, []byte(secret))
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not seal secret", false)
		return
	}
	if err := h.Store.RotateBotSecret(r.Context(), sqlc.RotateBotSecretParams{
		ID: botID, TenantID: id.TenantID, HmacSecretEnc: enc, EncKeyID: keyID,
	}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not rotate secret", false)
		return
	}

	h.audit(r.Context(), id.TenantID, botID, id.UserID, "bot.status_change",
		"rotate_secret", nil, nil)

	httpx.WriteJSON(w, http.StatusOK, map[string]string{"secret": secret})
}

// newSecret returns a 32-byte random secret as hex (64 chars).
func newSecret() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic("crypto/rand failed")
	}
	return hex.EncodeToString(b)
}

type updateProfileReq struct {
	Name string `json:"name"`
	Icon string `json:"icon"`
}

// UpdateProfile handles PATCH /admin/bots/{id}: edits the bot's display name and
// icon (Hugeicons export name). owner/operator only. base_url and status are not
// editable here (base_url is register-time; status has its own transition path).
func (h *LifecycleHandler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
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
	var req updateProfileReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Name == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "name required", false)
		return
	}
	updated, err := h.Store.UpdateBotProfile(r.Context(), sqlc.UpdateBotProfileParams{
		ID: bot.ID, TenantID: id.TenantID, Name: req.Name, Icon: req.Icon,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not update bot", false)
		return
	}

	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "bot.status_change",
		"update_profile", map[string]string{"name": req.Name, "icon": req.Icon}, nil)

	httpx.WriteJSON(w, http.StatusOK, BotSummary{
		ID:        updated.ID,
		Name:      updated.Name,
		Status:    updated.Status,
		BaseURL:   updated.BaseUrl,
		Icon:      updated.Icon,
		CreatedAt: updated.CreatedAt,
	})
}
