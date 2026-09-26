package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

func TestBotDetail(t *testing.T) {
	tenantA := uuid.New()
	tenantB := uuid.New()
	userA := uuid.New()

	st := newFakeBotStore()
	h := &LifecycleHandler{
		Store: st,
	}

	bot, err := st.CreateBot(context.Background(), sqlc.CreateBotParams{
		TenantID: tenantA,
		Name:     "Test Bot",
		BaseUrl:  "http://bot.local",
	})
	if err != nil {
		t.Fatalf("create bot: %v", err)
	}

	// 1. Unauthenticated -> 401
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String(), nil)
	req.SetPathValue("id", bot.ID.String())
	h.Get(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 unauth, got %d", rec.Code)
	}

	// 2. Different tenant -> 404
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String(), nil)
	req.SetPathValue("id", bot.ID.String())
	req = req.WithContext(httpx.ContextWithIdentity(req.Context(), httpx.Identity{
		UserID:   userA,
		TenantID: tenantB,
		Role:     "operator",
	}))
	h.Get(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for different tenant, got %d", rec.Code)
	}

	// 3. Same tenant, pending bot with no active schema -> 200, schema == nil
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String(), nil)
	req.SetPathValue("id", bot.ID.String())
	req = req.WithContext(httpx.ContextWithIdentity(req.Context(), httpx.Identity{
		UserID:   userA,
		TenantID: tenantA,
		Role:     "viewer",
	}))
	h.Get(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp1 BotDetailResp
	if err := json.Unmarshal(rec.Body.Bytes(), &resp1); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if resp1.Bot.ID != bot.ID || resp1.Schema != nil || resp1.SchemaID != nil {
		t.Fatalf("expected bot without schema, got: %+v", resp1)
	}

	// 4. Activate a schema -> 200, schema != nil
	sampleDoc := `{
		"schema_version": 2,
		"bot_id": "bot_1",
		"name": "Bot One",
		"version": "1.0",
		"base_url": "http://bot.local",
		"update_delivery": "direct",
		"config_delivery": "pull",
		"resources": []
	}`
	sc, err := st.InsertSchema(context.Background(), sqlc.InsertSchemaParams{
		BotID:         bot.ID,
		SchemaVersion: 2,
		Document:      []byte(sampleDoc),
	})
	if err != nil {
		t.Fatalf("insert schema: %v", err)
	}
	if err := st.ActivateSchema(context.Background(), sqlc.ActivateSchemaParams{
		ID:    sc.ID,
		BotID: bot.ID,
	}); err != nil {
		t.Fatalf("activate: %v", err)
	}

	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String(), nil)
	req.SetPathValue("id", bot.ID.String())
	req = req.WithContext(httpx.ContextWithIdentity(req.Context(), httpx.Identity{
		UserID:   userA,
		TenantID: tenantA,
		Role:     "operator",
	}))
	h.Get(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp2 BotDetailResp
	if err := json.Unmarshal(rec.Body.Bytes(), &resp2); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if resp2.Schema == nil || resp2.SchemaID == nil || *resp2.SchemaID != sc.ID {
		t.Fatalf("expected active schema in response, got %+v", resp2)
	}
	if resp2.Schema.Name != "Bot One" {
		t.Fatalf("expected Bot One, got %s", resp2.Schema.Name)
	}
}
