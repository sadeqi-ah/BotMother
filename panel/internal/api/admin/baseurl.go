package admin

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// normalizeBaseURL checks a bot base URL and returns its canonical form
// (no trailing slash). The panel signs every request it sends there, so the
// URL must be an absolute http(s) address with a host, and must not carry
// credentials, a query or a fragment that would be mixed into signed paths.
func normalizeBaseURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	u, err := url.Parse(raw)
	if err != nil || raw == "" {
		return "", errors.New("base_url must be an absolute URL like https://bot.example.com")
	}
	switch {
	case u.Scheme != "http" && u.Scheme != "https":
		return "", errors.New("base_url must start with http:// or https://")
	case u.Host == "" || u.Hostname() == "":
		return "", errors.New("base_url needs a host")
	case u.User != nil:
		return "", errors.New("base_url must not contain credentials")
	case u.RawQuery != "" || u.ForceQuery || u.Fragment != "":
		return "", errors.New("base_url must not contain a query or fragment")
	}
	return strings.TrimRight(u.Scheme+"://"+u.Host+u.EscapedPath(), "/"), nil
}

type updateBaseURLReq struct {
	BaseURL string `json:"base_url"`
}

// UpdateBaseURL handles PUT /admin/bots/{id}/base-url: points the panel at
// the bot's new address, e.g. after moving it to another server. owner and
// operator only. The new address must answer a signed GET /health with 200
// before it is saved: that catches a typo before it cuts the bot off, and
// a bot there that holds another secret, which refuses the signature. It does
// not prove who answers: a host that ignores the signature also gives 200.
//
// A pending bot has no traffic or data yet, and a wrong address is often what
// keeps it from answering, so there no answer is needed. What was staged from
// the old address is dropped.
func (h *LifecycleHandler) UpdateBaseURL(w http.ResponseWriter, r *http.Request) {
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
	var req updateBaseURLReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON body", false)
		return
	}
	next, err := normalizeBaseURL(req.BaseURL)
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", err.Error(), false)
		return
	}
	if next == bot.BaseUrl {
		httpx.WriteJSON(w, http.StatusOK, botSummary(bot))
		return
	}

	if bot.Status == "pending" {
		if err := h.Store.DeleteStagedSchemas(r.Context(), bot.ID); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not drop the staged schema", false)
			return
		}
	} else if !h.answersAt(w, r, bot, next) {
		return
	}

	updated, err := h.Store.UpdateBotBaseURL(r.Context(), sqlc.UpdateBotBaseURLParams{
		ID: bot.ID, TenantID: id.TenantID, BaseUrl: next,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not update bot", false)
		return
	}
	// Cached reads came from the old address; drop them.
	if h.Cache != nil {
		_ = h.Cache.BumpGeneration(r.Context(), bot.ID)
	}

	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "bot.status_change",
		"update_base_url", map[string]string{"from": bot.BaseUrl, "to": next}, nil)

	httpx.WriteJSON(w, http.StatusOK, botSummary(updated))
}

// answersAt reports whether the bot answers a signed GET /health at the new
// address. If not, it has written the error response.
func (h *LifecycleHandler) answersAt(w http.ResponseWriter, r *http.Request, bot sqlc.Bot, next string) bool {
	secret, err := h.decryptSecret(bot)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open bot secret", false)
		return false
	}
	resp, err := h.NewClient(next, bot.ID.String(), secret).Health(r.Context())
	if err != nil {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "unreachable",
			"the bot did not answer: "+connectionProblem(next, err)+" Start it there first, then change the address.", true)
		return false
	}
	if resp.Status != http.StatusOK {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "health_failed",
			botErrorMessage(resp.Status, resp.Body)+" at "+next+" (is it running with this bot's id and secret?)", false)
		return false
	}
	return true
}

func botSummary(b sqlc.Bot) BotSummary {
	return BotSummary{
		ID: b.ID, Name: b.Name, Status: b.Status, BaseURL: b.BaseUrl,
		Icon: b.Icon, CreatedAt: b.CreatedAt,
	}
}
