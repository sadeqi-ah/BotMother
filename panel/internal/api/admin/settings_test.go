package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/api/ingest"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// settingsDoc declares a settings_schema with one secret-marked field.
const settingsDoc = `{
  "schema_version": 2,
  "bot_id": "bot_7",
  "name": "Fake",
  "version": "0.1.0",
  "base_url": "http://bot.local",
  "update_delivery": "direct",
  "config_delivery": "pull",
  "resources": [],
  "settings_schema": {
    "type": "object",
    "properties": {
      "welcome_message": {"type": "string"},
      "api_token": {"type": "string", "format": "secret"}
    }
  }
}`

func setupSettingsTest(t *testing.T, role, status string) (*LifecycleHandler, *fakeBotStore, sqlc.Bot, httpx.Identity) {
	t.Helper()
	tenantID := uuid.New()
	id := httpx.Identity{UserID: uuid.New(), TenantID: tenantID, Role: role}

	st := newFakeBotStore()
	h := &LifecycleHandler{Store: st}

	bot, err := st.CreateBot(context.Background(), sqlc.CreateBotParams{
		TenantID: tenantID, Name: "Fake", BaseUrl: "http://bot.local",
		HmacSecretEnc: []byte("enc"), EncKeyID: "1",
	})
	if err != nil {
		t.Fatalf("create bot: %v", err)
	}
	if status != "pending" {
		bot, _ = st.UpdateBotStatus(context.Background(), sqlc.UpdateBotStatusParams{ID: bot.ID, TenantID: tenantID, Status: status})
	}
	sc, _ := st.InsertSchema(context.Background(), sqlc.InsertSchemaParams{
		BotID: bot.ID, SchemaVersion: 2, SchemaHash: "h", Document: []byte(settingsDoc),
	})
	_ = st.ActivateSchema(context.Background(), sqlc.ActivateSchemaParams{ID: sc.ID, BotID: bot.ID})
	return h, st, bot, id
}

func TestGetSettings_EmptyDefault(t *testing.T) {
	h, _, bot, id := setupSettingsTest(t, "operator", "active")
	r := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/settings", nil)
	r.SetPathValue("id", bot.ID.String())
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.GetSettings(rec, r)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp settingsResp
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if resp.ConfigVersion != 0 || string(resp.Values) != "{}" {
		t.Fatalf("expected empty v0, got %+v", resp)
	}
}

func TestPutSettings_BumpsVersionAndAudits(t *testing.T) {
	h, st, bot, id := setupSettingsTest(t, "operator", "active")
	put := func(body string) settingsResp {
		r := httptest.NewRequest(http.MethodPut, "/admin/bots/"+bot.ID.String()+"/settings", strings.NewReader(body))
		r.SetPathValue("id", bot.ID.String())
		r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
		rec := httptest.NewRecorder()
		h.PutSettings(rec, r)
		if rec.Code != http.StatusOK {
			t.Fatalf("put expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		var resp settingsResp
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		return resp
	}
	first := put(`{"welcome_message":"hi"}`)
	if first.ConfigVersion != 1 {
		t.Fatalf("first version=%d, want 1", first.ConfigVersion)
	}
	second := put(`{"welcome_message":"hello"}`)
	if second.ConfigVersion != 2 {
		t.Fatalf("second version=%d, want 2", second.ConfigVersion)
	}
	if len(st.audits) != 2 || st.audits[0].Action != "config.update" {
		t.Fatalf("expected two config.update audits, got %+v", st.audits)
	}
}

func TestPutSettings_ViewerForbidden(t *testing.T) {
	h, _, bot, id := setupSettingsTest(t, "viewer", "active")
	r := httptest.NewRequest(http.MethodPut, "/admin/bots/"+bot.ID.String()+"/settings", strings.NewReader(`{}`))
	r.SetPathValue("id", bot.ID.String())
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.PutSettings(rec, r)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
}

func TestPutSettings_RejectsNonObject(t *testing.T) {
	h, _, bot, id := setupSettingsTest(t, "operator", "active")
	r := httptest.NewRequest(http.MethodPut, "/admin/bots/"+bot.ID.String()+"/settings", strings.NewReader(`[1,2,3]`))
	r.SetPathValue("id", bot.ID.String())
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.PutSettings(rec, r)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for non-object, got %d", rec.Code)
	}
}

// pullReq builds a config-pull request with the verified bot already in context
// (the ingest Verifier does this in production).
func pullReq(bot sqlc.Bot, etag string) *http.Request {
	r := httptest.NewRequest(http.MethodGet, "/api/v1/bots/"+bot.ID.String()+"/config", nil)
	r.SetPathValue("id", bot.ID.String())
	if etag != "" {
		r.Header.Set("If-None-Match", etag)
	}
	return r.WithContext(ingest.ContextWithBot(r.Context(), bot))
}

func TestPullConfig_StripsSecretAndETag(t *testing.T) {
	h, _, bot, id := setupSettingsTest(t, "operator", "active")
	// store settings including a secret-marked field
	r := httptest.NewRequest(http.MethodPut, "/admin/bots/"+bot.ID.String()+"/settings",
		strings.NewReader(`{"welcome_message":"hi","api_token":"tok_secret"}`))
	r.SetPathValue("id", bot.ID.String())
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	h.PutSettings(httptest.NewRecorder(), r)

	// pull as the bot
	rec := httptest.NewRecorder()
	h.PullConfig(rec, pullReq(bot, ""))
	if rec.Code != http.StatusOK {
		t.Fatalf("pull expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp settingsResp
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	var vals map[string]any
	_ = json.Unmarshal(resp.Values, &vals)
	if _, leaked := vals["api_token"]; leaked {
		t.Fatalf("secret field must be stripped on pull, got %v", vals)
	}
	if vals["welcome_message"] != "hi" {
		t.Fatalf("non-secret field must survive, got %v", vals)
	}
	etag := rec.Header().Get("ETag")
	if etag == "" {
		t.Fatal("expected an ETag")
	}

	// repeat with If-None-Match -> 304
	rec2 := httptest.NewRecorder()
	h.PullConfig(rec2, pullReq(bot, etag))
	if rec2.Code != http.StatusNotModified {
		t.Fatalf("expected 304 with matching ETag, got %d", rec2.Code)
	}
}

func TestPullConfig_BotIDMismatch(t *testing.T) {
	h, _, bot, _ := setupSettingsTest(t, "operator", "active")
	otherID := uuid.New()
	r := httptest.NewRequest(http.MethodGet, "/api/v1/bots/"+otherID.String()+"/config", nil)
	r.SetPathValue("id", otherID.String()) // different from verified bot
	r = r.WithContext(ingest.ContextWithBot(r.Context(), bot))
	rec := httptest.NewRecorder()
	h.PullConfig(rec, r)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on bot id mismatch, got %d", rec.Code)
	}
}

func TestListAuditLog(t *testing.T) {
	h, _, bot, id := setupSettingsTest(t, "operator", "active")
	// seed two audit rows for this bot
	for i := 0; i < 2; i++ {
		h.audit(context.Background(), id.TenantID, bot.ID, id.UserID, "config.update", "settings", nil, nil)
	}
	r := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/audit", nil)
	r.SetPathValue("id", bot.ID.String())
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	h.ListAuditLog(rec, r)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp struct {
		Entries []auditEntry `json:"entries"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if len(resp.Entries) != 2 {
		t.Fatalf("expected 2 audit entries, got %d", len(resp.Entries))
	}
}
