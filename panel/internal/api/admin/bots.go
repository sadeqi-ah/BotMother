package admin

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
)

// BotStore is the tenant-scoped store surface for bot listings. Every method
// takes a tenant_id and includes it in the WHERE clause — this repository layer
// is the only tenant-isolation defence in the MVP (brief §5).
type BotStore interface {
	ListBotsForTenant(ctx context.Context, tenantID uuid.UUID) ([]BotSummary, error)
}

// BotSummary is the thin list projection returned to the browser.
type BotSummary struct {
	ID     uuid.UUID `json:"id"`
	Name   string    `json:"name"`
	Status string    `json:"status"`
}

// BotHandler serves /admin/bots.
type BotHandler struct {
	Store BotStore
}

// List returns the bots for the caller's active tenant. Empty in M0.
func (h *BotHandler) List(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bots, err := h.Store.ListBotsForTenant(r.Context(), id.TenantID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list bots", false)
		return
	}
	if bots == nil {
		bots = []BotSummary{}
	}
	httpx.WriteJSON(w, http.StatusOK, bots)
}
