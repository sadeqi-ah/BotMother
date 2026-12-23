package admin

import (
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/sadeqi-ah/botmother/panel/internal/cache"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// maxPageSize bounds the page size an operator can ask a bot for.
const maxPageSize = 200

// ListResource handles GET /admin/bots/{id}/resources/{resource_id}.
// It validates declared filters, signs and proxies the request to the bot,
// and caches 200 responses in Redis for 30 seconds (fail-open).
func (h *LifecycleHandler) ListResource(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}
	if bot.Status != "active" {
		httpx.WriteError(w, http.StatusConflict, "bot_not_active", "bot is not active (status: "+bot.Status+")", false)
		return
	}

	sc, err := h.Store.GetActiveSchema(r.Context(), bot.ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, errNoRows) {
			httpx.WriteError(w, http.StatusConflict, "no_active_schema", "bot has no active schema", false)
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

	resourceID := r.PathValue("resource_id")
	var targetRes *schema.Resource
	for i := range doc.Resources {
		if doc.Resources[i].ID == resourceID {
			targetRes = &doc.Resources[i]
			break
		}
	}
	if targetRes == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "resource not declared in active schema", false)
		return
	}

	// Validate query parameters.
	filterMap := make(map[string]schema.Filter, len(targetRes.Filters))
	for _, f := range targetRes.Filters {
		filterMap[f.Param] = f
	}

	rawQuery := r.URL.Query()
	outQuery := url.Values{}
	pageSize := 0 // 0 = the resource's default_limit

	// Verify every incoming query param is declared.
	for k, vals := range rawQuery {
		if len(vals) > 1 {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "repeated query parameter: "+k, false)
			return
		}
		val := vals[0]
		if k == "cursor" {
			if targetRes.Request.Pagination != "cursor" {
				httpx.WriteError(w, http.StatusBadRequest, "bad_request", "pagination not supported by this resource", false)
				return
			}
			if val != "" {
				outQuery.Set("cursor", val)
			}
			continue
		}

		filter, declared := filterMap[k]
		// "limit" is part of the pagination contract, so the operator may pick a
		// page size unless the schema declares a filter of that name.
		if k == "limit" && !declared && targetRes.Request.Pagination == "cursor" {
			n, err := strconv.Atoi(val)
			if err != nil || n < 1 || n > maxPageSize {
				httpx.WriteError(w, http.StatusBadRequest, "bad_request", fmt.Sprintf("limit must be 1..%d", maxPageSize), false)
				return
			}
			pageSize = n
			continue
		}
		if !declared {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "undeclared query parameter: "+k, false)
			return
		}

		if val == "" {
			continue // omit empty
		}

		if len(filter.Options) > 0 {
			validOpt := false
			for _, opt := range filter.Options {
				if opt == val {
					validOpt = true
					break
				}
			}
			if !validOpt {
				httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid option for filter "+k+": "+val, false)
				return
			}
		}
		if filter.Type == "date" {
			if _, err := time.Parse(time.DateOnly, val); err != nil {
				httpx.WriteError(w, http.StatusBadRequest, "bad_request", "filter "+k+" must be a date (YYYY-MM-DD)", false)
				return
			}
		}
		outQuery.Set(k, val)
	}

	// If pagination=cursor, send the chosen page size or the declared default.
	if targetRes.Request.Pagination == "cursor" {
		limit := pageSize
		if limit == 0 {
			limit = targetRes.Request.DefaultLimit
		}
		if limit <= 0 {
			limit = 50
		}
		outQuery.Set("limit", fmt.Sprintf("%d", limit))
	}

	encodedQuery := outQuery.Encode()
	pathWithQuery := targetRes.Request.Path
	if encodedQuery != "" {
		pathWithQuery += "?" + encodedQuery
	}

	h.proxyRead(w, r, bot, pathWithQuery, func(gen int64) string {
		return cache.ResourceKey(bot.ID, targetRes.ID, sc.SchemaHash, gen, pathWithQuery)
	})
}

// GetResourceDetail handles GET /admin/bots/{id}/resources/{resource_id}/{row_id}.
// It proxies the detail request to the bot and caches 200 responses in Redis.
func (h *LifecycleHandler) GetResourceDetail(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}
	if bot.Status != "active" {
		httpx.WriteError(w, http.StatusConflict, "bot_not_active", "bot is not active (status: "+bot.Status+")", false)
		return
	}

	sc, err := h.Store.GetActiveSchema(r.Context(), bot.ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, errNoRows) {
			httpx.WriteError(w, http.StatusConflict, "no_active_schema", "bot has no active schema", false)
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

	resourceID := r.PathValue("resource_id")
	var targetRes *schema.Resource
	for i := range doc.Resources {
		if doc.Resources[i].ID == resourceID {
			targetRes = &doc.Resources[i]
			break
		}
	}
	if targetRes == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "resource not declared in active schema", false)
		return
	}

	if targetRes.Detail == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "detail not declared for this resource", false)
		return
	}
	if targetRes.Detail.Method != http.MethodGet {
		httpx.WriteError(w, http.StatusMethodNotAllowed, "method_not_allowed", "detail method must be GET", false)
		return
	}
	if !strings.Contains(targetRes.Detail.Path, "{id}") {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "detail path missing {id} placeholder", false)
		return
	}

	// No query parameters allowed on detail view.
	if len(r.URL.Query()) > 0 {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "query parameters not allowed on detail view", false)
		return
	}

	rowID := r.PathValue("row_id")
	if rowID == "" || strings.Contains(rowID, "/") || strings.Contains(rowID, "..") {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid row id", false)
		return
	}

	escapedID := url.PathEscape(rowID)
	detailPath := strings.Replace(targetRes.Detail.Path, "{id}", escapedID, 1)

	h.proxyRead(w, r, bot, detailPath, func(gen int64) string {
		return cache.DetailKey(bot.ID, targetRes.ID, sc.SchemaHash, gen, rowID)
	})
}

// maxChartDays bounds the period an operator can ask a chart for.
const maxChartDays = 366

// GetChart handles GET /admin/bots/{id}/charts/{chart_id}?days=N: it proxies a
// declared overview chart. The bot computes every point (I1).
func (h *LifecycleHandler) GetChart(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	bot, ok := h.loadBot(w, r, id.TenantID)
	if !ok {
		return
	}
	if bot.Status != "active" {
		httpx.WriteError(w, http.StatusConflict, "bot_not_active", "bot is not active (status: "+bot.Status+")", false)
		return
	}
	sc, err := h.Store.GetActiveSchema(r.Context(), bot.ID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, errNoRows) {
			httpx.WriteError(w, http.StatusConflict, "no_active_schema", "bot has no active schema", false)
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
	chartID, path := r.PathValue("chart_id"), ""
	for _, c := range doc.Charts {
		if c.ID == chartID {
			path = c.Path
			break
		}
	}
	if path == "" {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "chart not declared in active schema", false)
		return
	}
	days, err := strconv.Atoi(r.URL.Query().Get("days"))
	if err != nil || days < 1 || days > maxChartDays {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", fmt.Sprintf("days must be 1..%d", maxChartDays), false)
		return
	}
	path += "?days=" + strconv.Itoa(days)
	h.proxyRead(w, r, bot, path, func(gen int64) string {
		// "charts:" cannot collide with a resource id, which allows no colon.
		return cache.ResourceKey(bot.ID, "charts:"+chartID, sc.SchemaHash, gen, path)
	})
}

// proxyRead answers a declared read: from the 30-second cache when it can, else
// by signing the request and calling the bot. Every cache failure falls open.
func (h *LifecycleHandler) proxyRead(w http.ResponseWriter, r *http.Request, bot sqlc.Bot, path string, key func(gen int64) string) {
	// Reads are keyed by the bot's write generation; if it can't be read,
	// skip the cache rather than risk serving a pre-write copy.
	useCache, cacheKey := h.Cache != nil, ""
	if useCache {
		gen, err := h.Cache.Generation(r.Context(), bot.ID)
		if err != nil {
			slog.Warn("cache generation error, bypassing cache", "bot_id", bot.ID, "err", err)
			useCache = false
		} else {
			cacheKey = key(gen)
		}
	}
	if useCache {
		cached, hit, err := h.Cache.Get(r.Context(), cacheKey)
		if err != nil {
			slog.Warn("read cache get error, falling open", "key", cacheKey, "err", err)
		} else if hit {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("X-Cache", "HIT")
			_, _ = w.Write(cached)
			return
		}
	}

	secret, err := h.decryptSecret(bot)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open bot secret", false)
		return
	}
	client := h.NewClient(bot.BaseUrl, bot.ID.String(), secret)
	resp, err := client.FetchResource(r.Context(), path)
	if err != nil {
		httpx.WriteError(w, http.StatusBadGateway, "bot_unreachable", "could not reach bot: "+err.Error(), true)
		return
	}
	if resp.Status != http.StatusOK {
		httpx.WriteError(w, http.StatusBadGateway, "bot_error", botErrorMessage(resp.Status, resp.Body), false)
		return
	}
	if !json.Valid(resp.Body) {
		httpx.WriteError(w, http.StatusBadGateway, "invalid_json", "bot returned invalid JSON", false)
		return
	}

	if useCache {
		if err := h.Cache.Set(r.Context(), cacheKey, resp.Body, 30*time.Second); err != nil {
			slog.Warn("read cache set error", "key", cacheKey, "err", err)
		}
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Cache", "MISS")
	_, _ = w.Write(resp.Body)
}
