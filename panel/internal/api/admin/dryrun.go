package admin

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/schema"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// dryRunResp reports, per probed resource, whether rows_path resolved to an
// array and a tiny preview. Full rendering lands in M3; here we only prove the
// contract holds (rows_path extraction + reachability).
type dryRunResp struct {
	OK        bool             `json:"ok"`
	Resources []dryRunResource `json:"resources"`
}

type dryRunResource struct {
	ID       string `json:"id"`
	Reached  bool   `json:"reached"`
	RowsOK   bool   `json:"rows_ok"`
	RowCount int    `json:"row_count"`
	Error    string `json:"error,omitempty"`
}

// DryRun probes every resource's request against the live bot and checks that
// rows_path points at an array. It is MANDATORY before activation (brief §9,
// invariant I8) and marks the schema dry_run_ok only on full success.
// owner/operator only.
func (h *LifecycleHandler) DryRun(w http.ResponseWriter, r *http.Request) {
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
	schemaID, ok := parseUUIDParam(w, r, "schema_id")
	if !ok {
		return
	}
	sc, err := h.Store.GetSchema(r.Context(), sqlc.GetSchemaParams{ID: schemaID, BotID: bot.ID})
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "schema not found", false)
		return
	}

	doc, err := schema.Parse(sc.Document)
	if err != nil {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "invalid_schema", "stored schema no longer parses", false)
		return
	}
	// Structural validity is a hard precondition — never dry-run a broken doc.
	if res := schema.Validate(doc); !res.OK() {
		httpx.WriteError(w, http.StatusConflict, "invalid_schema", "schema has structural errors; fix before dry-run", false)
		return
	}

	secret, err := h.decryptSecret(bot)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open secret", false)
		return
	}
	client := h.NewClient(bot.BaseUrl, bot.ID.String(), secret)

	out := dryRunResp{OK: true}
	for _, res := range doc.Resources {
		dr := dryRunResource{ID: res.ID}
		resp, err := client.FetchResource(r.Context(), res.Request.Path)
		if err != nil {
			dr.Error = err.Error()
			out.OK = false
			out.Resources = append(out.Resources, dr)
			continue
		}
		dr.Reached = resp.Status == http.StatusOK
		if !dr.Reached {
			dr.Error = "bot returned non-200"
			out.OK = false
			out.Resources = append(out.Resources, dr)
			continue
		}
		// rows_path (a JSON pointer) must resolve to a JSON array.
		rows, ok := extractArray(resp.Body, res.RowsPath)
		if ok {
			dr.RowsOK = true
			dr.RowCount = len(rows)
		} else {
			dr.Error = "rows_path did not resolve to an array"
			out.OK = false
		}
		out.Resources = append(out.Resources, dr)
	}

	if out.OK {
		if err := h.Store.MarkDryRunOK(r.Context(), sqlc.MarkDryRunOKParams{ID: sc.ID, BotID: bot.ID}); err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not record dry-run", false)
			return
		}
	}

	h.audit(r.Context(), id.TenantID, bot.ID, id.UserID, "dry_run",
		sc.ID.String(), nil, out)

	httpx.WriteJSON(w, http.StatusOK, out)
}

// extractArray walks a dot-path ("data.items") into body and returns the array
// it points at. A leading slash and slash separators are also accepted. ok=false
// when the path is absent or the value is not an array. An empty path means the
// whole body must be an array.
func extractArray(body []byte, path string) (arr []any, ok bool) {
	var v any
	if err := json.Unmarshal(body, &v); err != nil {
		return nil, false
	}
	path = strings.Trim(strings.ReplaceAll(path, "/", "."), ".")
	if path != "" {
		for _, seg := range strings.Split(path, ".") {
			m, isMap := v.(map[string]any)
			if !isMap {
				return nil, false
			}
			v, ok = m[seg]
			if !ok {
				return nil, false
			}
		}
	}
	arr, ok = v.([]any)
	return arr, ok
}
