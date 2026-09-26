package admin

import (
	"errors"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
)

// BotDetailResp is the payload returned by GET /admin/bots/{id}.
type BotDetailResp struct {
	Bot      BotSummary       `json:"bot"`
	Schema   *schema.Document `json:"schema"`
	SchemaID *uuid.UUID       `json:"schema_id"`
}

// Get handles GET /admin/bots/{id}: tenant-scoped retrieval of bot metadata
// and its currently active schema (if one exists).
func (h *LifecycleHandler) Get(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}

	botSummary := BotSummary{
		ID:        bot.ID,
		Name:      bot.Name,
		Status:    bot.Status,
		BaseURL:   bot.BaseUrl,
		CreatedAt: bot.CreatedAt,
	}

	resp := BotDetailResp{
		Bot: botSummary,
	}

	sc, err := h.Store.GetActiveSchema(r.Context(), bot.ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, errNoRows) {
			// No active schema; return bot summary with schema=null.
			httpx.WriteJSON(w, http.StatusOK, resp)
			return
		}
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load active schema", false)
		return
	}

	doc, err := schema.Parse(sc.Document)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "stored active schema is invalid", false)
		return
	}

	resp.Schema = doc
	resp.SchemaID = &sc.ID
	httpx.WriteJSON(w, http.StatusOK, resp)
}
