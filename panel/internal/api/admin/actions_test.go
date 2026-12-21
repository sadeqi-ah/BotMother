package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// writeDoc declares a resource with row actions, create, update, plus a global
// action, to exercise the M5 write handlers.
const writeDoc = `{
  "schema_version": 2,
  "bot_id": "bot_7",
  "name": "Fake",
  "version": "0.1.0",
  "base_url": "http://bot.local",
  "update_delivery": "direct",
  "config_delivery": "pull",
  "resources": [
    {
      "id": "downloads",
      "title": "Downloads",
      "request": {"method": "GET", "path": "/panel/v1/jobs", "pagination": "cursor", "default_limit": 50},
      "rows_path": "data.items",
      "row_id_path": "id",
      "columns": [{"path": "id", "title": "ID", "render": "text"}],
      "filters": [],
      "row_actions": [
        {"id": "retry", "title": "Retry", "method": "POST", "path": "/panel/v1/jobs/{id}/retry", "confirm": false},
        {"id": "cancel", "title": "Cancel", "method": "POST", "path": "/panel/v1/jobs/{id}/cancel", "confirm": true}
      ]
    },
    {
      "id": "products",
      "title": "Products",
      "request": {"method": "GET", "path": "/shop/products", "pagination": "none"},
      "rows_path": "items",
      "row_id_path": "sku",
      "columns": [{"path": "sku", "title": "SKU", "render": "text"}],
      "filters": [],
      "create": {"method": "POST", "path": "/shop/products", "input_schema": {"type": "object"}},
      "update": {"method": "PATCH", "path": "/shop/products/{id}", "input_schema": {"type": "object"}}
    }
  ],
  "global_actions": [
    {"id": "purge_cache", "title": "Purge cache", "method": "POST", "path": "/panel/v1/purge-cache", "confirm": true}
  ]
}`

// setupWriteTest builds a handler with the write-capable schema active. role is
// the caller's role; status is the bot status.
func setupWriteTest(t *testing.T, role, status string) (*LifecycleHandler, *fakeBotStore, *stubCaller, sqlc.Bot, httpx.Identity) {
	t.Helper()
	origDecrypt := cryptoDecrypt
	cryptoDecrypt = func(map[string][]byte, string, []byte) ([]byte, error) { return []byte("secret"), nil }
	t.Cleanup(func() { cryptoDecrypt = origDecrypt })

	tenantID := uuid.New()
	id := httpx.Identity{UserID: uuid.New(), TenantID: tenantID, Role: role}

	st := newFakeBotStore()
	caller := &stubCaller{resp: &CallResponse{Status: http.StatusOK, Body: []byte(`{"ok":true}`)}}
	h := &LifecycleHandler{
		Store:        st,
		EncKeys:      map[string][]byte{"1": []byte("01234567890123456789012345678901")},
		ActiveEncKey: "1",
		NewClient:    func(string, string, []byte) BotCaller { return caller },
	}

	bot, err := st.CreateBot(context.Background(), sqlc.CreateBotParams{
		TenantID: tenantID, Name: "Fake", BaseUrl: "http://bot.local",
		HmacSecretEnc: []byte("enc"), EncKeyID: "1",
	})
	if err != nil {
		t.Fatalf("create bot: %v", err)
	}
	if status != "pending" {
		bot, err = st.UpdateBotStatus(context.Background(), sqlc.UpdateBotStatusParams{ID: bot.ID, TenantID: tenantID, Status: status})
		if err != nil {
			t.Fatalf("status: %v", err)
		}
	}
	sc, err := st.InsertSchema(context.Background(), sqlc.InsertSchemaParams{
		BotID: bot.ID, SchemaVersion: 2, SchemaHash: "h", Document: []byte(writeDoc),
	})
	if err != nil {
		t.Fatalf("insert schema: %v", err)
	}
	_ = st.ActivateSchema(context.Background(), sqlc.ActivateSchemaParams{ID: sc.ID, BotID: bot.ID})

	return h, st, caller, bot, id
}

func rowActionReq(bot sqlc.Bot, resID, actID, rowID, body string, id httpx.Identity) *http.Request {
	url := "/admin/bots/" + bot.ID.String() + "/resources/" + resID + "/actions/" + actID
	if rowID != "" {
		url += "?row_id=" + rowID
	}
	var r *http.Request
	if body == "" {
		r = httptest.NewRequest(http.MethodPost, url, nil)
	} else {
		r = httptest.NewRequest(http.MethodPost, url, strings.NewReader(body))
	}
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("resource_id", resID)
	r.SetPathValue("action_id", actID)
	return r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
}

func TestRunRowAction(t *testing.T) {
	h, st, caller, bot, id := setupWriteTest(t, "operator", "active")

	rec := httptest.NewRecorder()
	h.RunRowAction(rec, rowActionReq(bot, "downloads", "retry", "job_1", "", id))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if caller.lastPath != "/panel/v1/jobs/job_1/retry" {
		t.Fatalf("expected {id} substituted, got %s", caller.lastPath)
	}
	if caller.lastMethod != http.MethodPost {
		t.Fatalf("expected POST, got %s", caller.lastMethod)
	}
	if len(st.audits) != 1 || st.audits[0].Action != "action.execute" {
		t.Fatalf("expected one action.execute audit, got %+v", st.audits)
	}
}

func TestRunRowAction_UnknownAction(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "operator", "active")
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, rowActionReq(bot, "downloads", "nope", "job_1", "", id))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec.Code)
	}
}

func TestRunRowAction_NotActive(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "operator", "pending")
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, rowActionReq(bot, "downloads", "retry", "job_1", "", id))
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d", rec.Code)
	}
}

func TestRunRowAction_ViewerForbidden(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "viewer", "active")
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, rowActionReq(bot, "downloads", "retry", "job_1", "", id))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestRunRowAction_MissingRowID(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "operator", "active")
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, rowActionReq(bot, "downloads", "retry", "", "", id))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing row_id, got %d", rec.Code)
	}
}

func TestRunRowAction_BotError(t *testing.T) {
	h, _, caller, bot, id := setupWriteTest(t, "operator", "active")
	caller.resp = &CallResponse{Status: http.StatusInternalServerError, Body: []byte(`{"e":1}`)}
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, rowActionReq(bot, "downloads", "retry", "job_1", "", id))
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("expected 502 bot_error, got %d", rec.Code)
	}
}

// TestRunRowAction_BotErrorMessageRelayed: a refusal in the contract's error
// envelope reaches the operator with the bot's reason; any other body keeps
// the bare status (TestRunRowAction_BotError above).
func TestRunRowAction_BotErrorMessageRelayed(t *testing.T) {
	h, _, caller, bot, id := setupWriteTest(t, "operator", "active")
	caller.resp = &CallResponse{Status: http.StatusConflict,
		Body: []byte(`{"error":{"code":"invalid_transition","message":"invalid status transition: pending -> shipped","retryable":false}}`)}
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, rowActionReq(bot, "downloads", "retry", "job_1", "", id))
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502", rec.Code)
	}
	want := "bot returned status 409: invalid status transition: pending -> shipped"
	var env struct {
		Error struct{ Code, Message string } `json:"error"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &env)
	if env.Error.Code != "bot_error" || env.Error.Message != want {
		t.Errorf("error = %+v, want message %q", env.Error, want)
	}
}

func TestBotErrorMessage(t *testing.T) {
	long := strings.Repeat("x", maxBotErrMsg+50)
	for _, c := range []struct {
		body, want string
	}{
		{`{"e":1}`, "bot returned status 400"},
		{`not json`, "bot returned status 400"},
		{`{"error":{"message":"  "}}`, "bot returned status 400"},
		{`{"error":{"message":"bad sku"}}`, "bot returned status 400: bad sku"},
		{`{"error":{"message":"` + long + `"}}`, "bot returned status 400: " + long[:maxBotErrMsg] + "…"},
	} {
		if got := botErrorMessage(400, []byte(c.body)); got != c.want {
			t.Errorf("botErrorMessage(%.30q) = %.60q, want %.60q", c.body, got, c.want)
		}
	}
}

func TestRunGlobalAction(t *testing.T) {
	h, st, caller, bot, id := setupWriteTest(t, "operator", "active")
	r := httptest.NewRequest(http.MethodPost, "/admin/bots/"+bot.ID.String()+"/actions/purge_cache", nil)
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("action_id", "purge_cache")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.RunGlobalAction(rec, r)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if caller.lastPath != "/panel/v1/purge-cache" {
		t.Fatalf("unexpected path %s", caller.lastPath)
	}
	if len(st.audits) != 1 || st.audits[0].Action != "action.execute" {
		t.Fatalf("expected one action.execute audit, got %+v", st.audits)
	}
}

func TestCreateResource(t *testing.T) {
	h, st, caller, bot, id := setupWriteTest(t, "operator", "active")
	r := httptest.NewRequest(http.MethodPost, "/admin/bots/"+bot.ID.String()+"/resources/products",
		strings.NewReader(`{"sku":"s1","title":"T","price_rial":100}`))
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("resource_id", "products")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.CreateResource(rec, r)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if caller.lastMethod != http.MethodPost || caller.lastPath != "/shop/products" {
		t.Fatalf("unexpected %s %s", caller.lastMethod, caller.lastPath)
	}
	if len(st.audits) != 1 || st.audits[0].Action != "resource.create" {
		t.Fatalf("expected resource.create audit, got %+v", st.audits)
	}
}

func TestCreateResource_EmptyBody(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "operator", "active")
	r := httptest.NewRequest(http.MethodPost, "/admin/bots/"+bot.ID.String()+"/resources/products", nil)
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("resource_id", "products")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.CreateResource(rec, r)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty body, got %d", rec.Code)
	}
}

func TestCreateResource_NotDeclared(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "operator", "active")
	// downloads has no create
	r := httptest.NewRequest(http.MethodPost, "/admin/bots/"+bot.ID.String()+"/resources/downloads",
		strings.NewReader(`{}`))
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("resource_id", "downloads")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.CreateResource(rec, r)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec.Code)
	}
}

func TestUpdateResource(t *testing.T) {
	h, st, caller, bot, id := setupWriteTest(t, "operator", "active")
	r := httptest.NewRequest(http.MethodPatch, "/admin/bots/"+bot.ID.String()+"/resources/products/sku-1",
		strings.NewReader(`{"title":"New"}`))
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("resource_id", "products")
	r.SetPathValue("row_id", "sku-1")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.UpdateResource(rec, r)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if caller.lastMethod != http.MethodPatch || caller.lastPath != "/shop/products/sku-1" {
		t.Fatalf("unexpected %s %s", caller.lastMethod, caller.lastPath)
	}
	if len(st.audits) != 1 || st.audits[0].Action != "resource.update" {
		t.Fatalf("expected resource.update audit, got %+v", st.audits)
	}
}

func TestRunGlobalAction_ViewerForbidden(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "viewer", "active")
	r := httptest.NewRequest(http.MethodPost, "/admin/bots/"+bot.ID.String()+"/actions/purge_cache", nil)
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("action_id", "purge_cache")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.RunGlobalAction(rec, r)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestCreateResource_ViewerForbidden(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "viewer", "active")
	r := httptest.NewRequest(http.MethodPost, "/admin/bots/"+bot.ID.String()+"/resources/products",
		strings.NewReader(`{"sku":"s1"}`))
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("resource_id", "products")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.CreateResource(rec, r)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestUpdateResource_ViewerForbidden(t *testing.T) {
	h, _, _, bot, id := setupWriteTest(t, "viewer", "active")
	r := httptest.NewRequest(http.MethodPatch, "/admin/bots/"+bot.ID.String()+"/resources/products/sku-1",
		strings.NewReader(`{"title":"New"}`))
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("resource_id", "products")
	r.SetPathValue("row_id", "sku-1")
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.UpdateResource(rec, r)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestWrite_IdempotencyKeyForwardedAndAudited(t *testing.T) {
	h, st, caller, bot, id := setupWriteTest(t, "operator", "active")

	r := rowActionReq(bot, "downloads", "retry", "job_1", "", id)
	r.Header.Set("X-Idempotency-Key", "7d3c9b1e-1f2a-4c5d-8e9f-0a1b2c3d4e5f")
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, r)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if caller.lastIdem != "7d3c9b1e-1f2a-4c5d-8e9f-0a1b2c3d4e5f" {
		t.Fatalf("browser key not forwarded to bot, got %q", caller.lastIdem)
	}
	if len(st.audits) != 1 || !strings.Contains(string(st.audits[0].Result), `"idempotency_key":"7d3c9b1e-1f2a-4c5d-8e9f-0a1b2c3d4e5f"`) {
		t.Fatalf("key missing from audit result: %+v", st.audits)
	}
}

func TestWrite_IdempotencyKeyMintedWhenAbsent(t *testing.T) {
	h, _, caller, bot, id := setupWriteTest(t, "operator", "active")
	rec := httptest.NewRecorder()
	h.RunGlobalAction(rec, globalActionReqForIdem(bot, id))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if len(caller.lastIdem) < 8 {
		t.Fatalf("expected a server-minted key, got %q", caller.lastIdem)
	}
}

func TestWrite_IdempotencyKeyInvalid(t *testing.T) {
	h, st, caller, bot, id := setupWriteTest(t, "operator", "active")
	r := rowActionReq(bot, "downloads", "retry", "job_1", "", id)
	r.Header.Set("X-Idempotency-Key", "bad key with spaces")
	rec := httptest.NewRecorder()
	h.RunRowAction(rec, r)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}
	if caller.lastPath != "" || len(st.audits) != 0 {
		t.Fatalf("invalid key must not reach the bot or the audit log")
	}
}

func globalActionReqForIdem(bot sqlc.Bot, id httpx.Identity) *http.Request {
	r := httptest.NewRequest(http.MethodPost, "/admin/bots/"+bot.ID.String()+"/actions/purge_cache", nil)
	r.SetPathValue("id", bot.ID.String())
	r.SetPathValue("action_id", "purge_cache")
	return r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
}
