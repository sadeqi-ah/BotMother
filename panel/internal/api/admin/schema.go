package admin

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// stageReq carries a pasted schema document. When empty, the handler fetches
// from the bot's GET /schema instead.
type stageReq struct {
	Document json.RawMessage `json:"document"`
}

// stageResp reports the staged schema plus its structural validation result.
type stageResp struct {
	SchemaID   uuid.UUID     `json:"schema_id"`
	Version    int32         `json:"version"`
	Hash       string        `json:"hash"`
	Source     string        `json:"source"`
	Valid      bool          `json:"valid"`
	Validation schema.Result `json:"validation"`
}

// Stage fetches (or accepts a pasted) schema, validates it structurally, and
// stores it as an inactive candidate. Activation is gated on a later dry-run
// (brief §9). owner/operator only.
func (h *LifecycleHandler) Stage(w http.ResponseWriter, r *http.Request) {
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

	var req stageReq
	_ = json.NewDecoder(r.Body).Decode(&req)

	var raw []byte
	source := "local"
	// A JSON `null` decodes to the 4-byte literal "null", not an empty slice —
	// treat it as "no document pasted" so we fall through to the remote fetch.
	if len(req.Document) > 0 && string(req.Document) != "null" {
		raw = req.Document
	} else {
		// Fetch from the bot's declared GET /schema.
		secret, err := h.decryptSecret(bot)
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open secret", false)
			return
		}
		client := h.NewClient(bot.BaseUrl, bot.ID.String(), secret)
		resp, err := client.FetchSchema(r.Context())
		if err != nil {
			httpx.WriteError(w, http.StatusBadGateway, "bot_unreachable", "could not fetch schema from bot", true)
			return
		}
		if resp.Status != http.StatusOK {
			httpx.WriteError(w, http.StatusBadGateway, "bot_error", "bot returned non-200 for /schema", true)
			return
		}
		raw = resp.Body
		source = "remote"
	}

	doc, err := schema.Parse(raw)
	if err != nil {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "invalid_schema", "schema is not valid JSON", false)
		return
	}
	result := schema.Validate(doc)
	valJSON, _ := json.Marshal(result)

	sum := sha256.Sum256(raw)
	hash := hex.EncodeToString(sum[:])

	saved, err := h.Store.InsertSchema(r.Context(), sqlc.InsertSchemaParams{
		BotID:            bot.ID,
		SchemaVersion:    int32(doc.SchemaVersion),
		SchemaHash:       hash,
		Document:         raw,
		Source:           source,
		ValidationErrors: valJSON,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not store schema", false)
		return
	}

	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "schema.import",
		saved.ID.String(), map[string]any{"source": source, "hash": hash},
		map[string]any{"valid": result.OK(), "errors": len(result.Errors)})

	httpx.WriteJSON(w, http.StatusOK, stageResp{
		SchemaID:   saved.ID,
		Version:    saved.SchemaVersion,
		Hash:       hash,
		Source:     source,
		Valid:      result.OK(),
		Validation: result,
	})
}

// stagedResp is a schema as it was staged, and whether it passed the dry run.
type stagedResp struct {
	stageResp
	DryRunOK bool `json:"dry_run_ok"`
}

// Staged returns the schema that was staged last, or null. The connect wizard
// continues from it after a reload. owner/operator only.
func (h *LifecycleHandler) Staged(w http.ResponseWriter, r *http.Request) {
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
	all, err := h.Store.ListSchemas(r.Context(), bot.ID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load schemas", false)
		return
	}
	if len(all) == 0 {
		httpx.WriteJSON(w, http.StatusOK, nil)
		return
	}
	last := all[0] // newest first
	var result schema.Result
	if err := json.Unmarshal(last.ValidationErrors, &result); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "stored validation is invalid", false)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, stagedResp{
		stageResp: stageResp{
			SchemaID:   last.ID,
			Version:    last.SchemaVersion,
			Hash:       last.SchemaHash,
			Source:     last.Source,
			Valid:      result.OK(),
			Validation: result,
		},
		DryRunOK: last.DryRunOk,
	})
}

// TestConnection calls the bot's GET /health with a signed request and reports
// whether it answered 200, and if not, why. It never activates anything. owner/operator only.
func (h *LifecycleHandler) TestConnection(w http.ResponseWriter, r *http.Request) {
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
	secret, err := h.decryptSecret(bot)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open secret", false)
		return
	}
	client := h.NewClient(bot.BaseUrl, bot.ID.String(), secret)
	resp, err := client.Health(r.Context())
	if err != nil {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"reachable": false, "error": connectionProblem(bot.BaseUrl, err)})
		return
	}
	answer := map[string]any{"reachable": resp.Status == http.StatusOK, "status": resp.Status}
	if resp.Status != http.StatusOK {
		answer["error"] = botErrorMessage(resp.Status, resp.Body)
	}
	// A proxy in front of the bot may answer with HTML, which cannot be relayed.
	if json.Valid(resp.Body) {
		answer["health"] = json.RawMessage(resp.Body)
	}
	httpx.WriteJSON(w, http.StatusOK, answer)
}

// loadBot parses :id, loads the tenant-scoped bot, and writes the appropriate
// error response when missing. ok=false means a response was already written.
func (h *LifecycleHandler) loadBot(w http.ResponseWriter, r *http.Request, tenantID uuid.UUID) (sqlc.Bot, bool) {
	botID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bot id", false)
		return sqlc.Bot{}, false
	}
	bot, err := h.Store.GetBot(r.Context(), sqlc.GetBotParams{ID: botID, TenantID: tenantID})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			httpx.WriteError(w, http.StatusNotFound, "not_found", "bot not found", false)
		} else {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not load bot", false)
		}
		return sqlc.Bot{}, false
	}
	return bot, true
}
