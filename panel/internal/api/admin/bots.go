package admin

import (
	"context"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// BotStore is the tenant-scoped store surface for bot listings. Every method
// takes a tenant_id and includes it in the WHERE clause — this repository layer
// is the only tenant-isolation defence in the MVP (brief §5).
type BotStore interface {
	ListBots(ctx context.Context, tenantID uuid.UUID) ([]sqlc.ListBotsRow, error)
}

// BotSummary is the thin list projection returned to the browser.
type BotSummary struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	Status    string    `json:"status"`
	BaseURL   string    `json:"base_url"`
	Icon      string    `json:"icon"`
	CreatedAt time.Time `json:"created_at"`
}

// BotHandler serves /admin/bots.
type BotHandler struct {
	Store BotStore
}

// List returns the bots for the caller's active tenant.
func (h *BotHandler) List(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	rows, err := h.Store.ListBots(r.Context(), id.TenantID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list bots", false)
		return
	}
	out := make([]BotSummary, 0, len(rows))
	for _, b := range rows {
		out = append(out, BotSummary{
			ID:        b.ID,
			Name:      b.Name,
			Status:    b.Status,
			BaseURL:   b.BaseUrl,
			Icon:      b.Icon,
			CreatedAt: b.CreatedAt,
		})
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}
