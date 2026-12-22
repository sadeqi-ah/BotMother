package admin

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

const maxAudienceName = 60

type savedAudienceOut struct {
	ID         uuid.UUID       `json:"id"`
	Name       string          `json:"name"`
	Conditions json.RawMessage `json:"conditions"`
	CreatedAt  time.Time       `json:"created_at"`
}

func audienceOut(a sqlc.SavedAudience) savedAudienceOut {
	return savedAudienceOut{ID: a.ID, Name: a.Name, Conditions: a.Conditions, CreatedAt: a.CreatedAt}
}

// audienceBot authenticates the request and loads its tenant-scoped bot; write
// also requires owner/operator.
func (h *LifecycleHandler) audienceBot(w http.ResponseWriter, r *http.Request, write bool) (httpx.Identity, sqlc.Bot, bool) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return id, sqlc.Bot{}, false
	}
	if write && !hasRole(id, "owner", "operator") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "insufficient role", false)
		return id, sqlc.Bot{}, false
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	return id, bot, ok
}

// ListAudiences handles GET /admin/bots/{id}/audiences. All roles may read.
func (h *LifecycleHandler) ListAudiences(w http.ResponseWriter, r *http.Request) {
	_, bot, ok := h.audienceBot(w, r, false)
	if !ok {
		return
	}
	rows, err := h.Store.ListSavedAudiences(r.Context(), bot.ID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list audiences", false)
		return
	}
	out := make([]savedAudienceOut, 0, len(rows))
	for _, a := range rows {
		out = append(out, audienceOut(a))
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"audiences": out})
}

// CreateAudience handles POST /admin/bots/{id}/audiences {name, conditions}.
// The shape is checked; what a field means is the bot's business (I1).
func (h *LifecycleHandler) CreateAudience(w http.ResponseWriter, r *http.Request) {
	id, bot, ok := h.audienceBot(w, r, true)
	if !ok {
		return
	}
	body, ok := readWriteBody(w, r, true)
	if !ok {
		return
	}
	var in struct {
		Name       string            `json:"name"`
		Conditions schema.Conditions `json:"conditions"`
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "body must be {name, conditions}", false)
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > maxAudienceName {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "name must be 1 to 60 characters", false)
		return
	}
	if msg := in.Conditions.Problem(); msg != "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "conditions: "+msg, false)
		return
	}
	conditions, err := json.Marshal(in.Conditions)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid conditions", false)
		return
	}
	row, err := h.Store.CreateSavedAudience(r.Context(), sqlc.CreateSavedAudienceParams{
		BotID: bot.ID, Name: in.Name, Conditions: conditions, CreatedBy: uuidToPg(id.UserID),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusConflict, "name_taken", "an audience with this name already exists", false)
		return
	}
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not save the audience", false)
		return
	}
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "audience.create", row.Name, in, nil)
	httpx.WriteJSON(w, http.StatusCreated, audienceOut(row))
}

// DeleteAudience handles DELETE /admin/bots/{id}/audiences/{audience_id}.
func (h *LifecycleHandler) DeleteAudience(w http.ResponseWriter, r *http.Request) {
	id, bot, ok := h.audienceBot(w, r, true)
	if !ok {
		return
	}
	audienceID, err := uuid.Parse(r.PathValue("audience_id"))
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "audience not found", false)
		return
	}
	name, err := h.Store.DeleteSavedAudience(r.Context(), sqlc.DeleteSavedAudienceParams{ID: audienceID, BotID: bot.ID})
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "audience not found", false)
		return
	}
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not delete the audience", false)
		return
	}
	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "audience.delete", name, nil, nil)
	w.WriteHeader(http.StatusNoContent)
}
