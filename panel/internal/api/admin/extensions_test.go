package admin

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

const extensionsDoc = `{
  "schema_version": 2, "bot_id": "bot_7", "name": "Fake", "version": "0.2.0",
  "base_url": "http://bot.local", "update_delivery": "direct", "config_delivery": "pull",
  "chat": {"path": "/v1/chat"},
  "charts": [{"id": "sales", "title": "Sales", "path": "/v1/charts/sales", "kind": "daily", "render": "money"}],
  "resources": [{
    "id": "users", "title": "Users",
    "request": {"method": "GET", "path": "/v1/users", "pagination": "none"},
    "rows_path": "items", "row_id_path": "id",
    "columns": [{"path": "id", "title": "ID", "render": "text"}],
    "filters": [{"param": "from", "title": "From", "type": "date"}],
    "update": {"method": "PATCH", "path": "/v1/users/{id}", "input_schema_path": "form"},
    "bulk_actions": [{"id": "message", "title": "Message", "method": "POST", "path": "/v1/users/message", "ids_param": "ids",
      "input_schema": {"type": "object", "properties": {"text": {"type": "string"}, "pin": {"type": "string", "format": "secret"}}}}]
  }]
}`

func setupExtensionsTest(t *testing.T, role string) (*LifecycleHandler, *fakeBotStore, *stubCaller, sqlc.Bot, httpx.Identity) {
	t.Helper()
	h, st, caller, bot, id := setupWriteTest(t, role, "active")
	sc, err := st.InsertSchema(context.Background(), sqlc.InsertSchemaParams{
		BotID: bot.ID, SchemaVersion: 2, SchemaHash: "ext", Document: []byte(extensionsDoc),
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.DeactivateSchemas(context.Background(), bot.ID); err != nil {
		t.Fatal(err)
	}
	if err := st.ActivateSchema(context.Background(), sqlc.ActivateSchemaParams{ID: sc.ID, BotID: bot.ID}); err != nil {
		t.Fatal(err)
	}
	return h, st, caller, bot, id
}

func extensionReq(method, target, body string, bot sqlc.Bot, id httpx.Identity, path map[string]string) *http.Request {
	r := httptest.NewRequest(method, target, strings.NewReader(body))
	r.SetPathValue("id", bot.ID.String())
	for k, v := range path {
		r.SetPathValue(k, v)
	}
	return r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
}

func TestDateFilter(t *testing.T) {
	h, _, caller, bot, id := setupExtensionsTest(t, "viewer")
	for val, want := range map[string]int{
		"2026-02-28": http.StatusOK, "2026-02-30": http.StatusBadRequest,
		"yesterday": http.StatusBadRequest, "2026-2-1": http.StatusBadRequest,
	} {
		rec := httptest.NewRecorder()
		h.ListResource(rec, extensionReq(http.MethodGet, "/x?from="+val, "", bot, id, map[string]string{"resource_id": "users"}))
		if rec.Code != want {
			t.Errorf("from=%s: got %d, want %d", val, rec.Code, want)
		}
	}
	if caller.lastPath != "/v1/users?from=2026-02-28" {
		t.Errorf("only the valid date may reach the bot, got %s", caller.lastPath)
	}
}

func TestGetChart(t *testing.T) {
	h, _, caller, bot, id := setupExtensionsTest(t, "viewer")
	h.Cache = newFakeCache()
	get := func(chart, query string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		h.GetChart(rec, extensionReq(http.MethodGet, "/x"+query, "", bot, id, map[string]string{"chart_id": chart}))
		return rec
	}
	if rec := get("sales", "?days=30"); rec.Code != http.StatusOK || caller.lastPath != "/v1/charts/sales?days=30" {
		t.Fatalf("got %d, path %s", rec.Code, caller.lastPath)
	}
	if rec := get("sales", "?days=30"); rec.Header().Get("X-Cache") != "HIT" {
		t.Error("second read should come from the cache")
	}
	if rec := get("sales", "?days=7"); rec.Header().Get("X-Cache") != "MISS" {
		t.Error("another period must not reuse the cached one")
	}
	for _, q := range []string{"", "?days=0", "?days=367", "?days=7%26x=1"} {
		if rec := get("sales", q); rec.Code != http.StatusBadRequest {
			t.Errorf("%q: got %d", q, rec.Code)
		}
	}
	if rec := get("nope", "?days=7"); rec.Code != http.StatusNotFound {
		t.Errorf("undeclared chart: got %d", rec.Code)
	}
}

func TestRunBulkAction(t *testing.T) {
	run := func(role, action, body string) (int, *fakeBotStore, *stubCaller) {
		h, st, caller, bot, id := setupExtensionsTest(t, role)
		rec := httptest.NewRecorder()
		h.RunBulkAction(rec, extensionReq(http.MethodPost, "/x", body, bot, id,
			map[string]string{"resource_id": "users", "action_id": action}))
		return rec.Code, st, caller
	}

	code, st, caller := run("operator", "message", `{"ids":[7,"8"],"text":"hi","pin":"1234"}`)
	if code != http.StatusOK || caller.lastPath != "/v1/users/message" || caller.lastMethod != http.MethodPost {
		t.Fatalf("got %d %s %s", code, caller.lastMethod, caller.lastPath)
	}
	if len(st.audits) != 1 {
		t.Fatalf("want one audit row, got %d", len(st.audits))
	}
	if req := string(st.audits[0].Request); strings.Contains(req, "1234") || !strings.Contains(req, `"ids":[7,"8"]`) {
		t.Errorf("audit must name the rows and hide the secret: %s", req)
	}

	tooMany := `{"ids":[` + strings.Repeat("1,", maxBulkRows) + `1]}`
	for _, body := range []string{`{"text":"hi"}`, `{"ids":[]}`, `{"ids":null}`, `{"ids":"all"}`, tooMany} {
		code, _, caller := run("operator", "message", body)
		if code != http.StatusBadRequest || caller.lastPath != "" {
			t.Errorf("%.30s: got %d, reached the bot at %q", body, code, caller.lastPath)
		}
	}
	if code, _, _ := run("viewer", "message", `{"ids":[1]}`); code != http.StatusForbidden {
		t.Errorf("viewer: got %d", code)
	}
	if code, _, _ := run("owner", "nope", `{"ids":[1]}`); code != http.StatusNotFound {
		t.Errorf("undeclared action: got %d", code)
	}
}

// The panel can't tell which field of a per-row form is a credential, so the
// audit log must keep none of the values.
func TestUpdateWithRowFormAuditsNoValues(t *testing.T) {
	h, st, _, bot, id := setupExtensionsTest(t, "owner")
	rec := httptest.NewRecorder()
	h.UpdateResource(rec, extensionReq(http.MethodPatch, "/x", `{"api_key":"sk_live","label":null}`, bot, id,
		map[string]string{"resource_id": "users", "row_id": "7"}))
	if rec.Code != http.StatusOK || len(st.audits) != 1 {
		t.Fatalf("got %d, %d audits: %s", rec.Code, len(st.audits), rec.Body.String())
	}
	req := string(st.audits[0].Request)
	if strings.Contains(req, "sk_live") || !strings.Contains(req, "api_key") || !strings.Contains(req, `"label":null`) {
		t.Errorf("audit request: %s", req)
	}
}
