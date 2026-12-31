package admin

import (
	"errors"
	"strings"
	"testing"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

func TestNormalizeBaseURL(t *testing.T) {
	ok := map[string]string{
		"https://bot.example.com":         "https://bot.example.com",
		"  https://bot.example.com/  ":    "https://bot.example.com",
		"http://10.0.0.12:8082":           "http://10.0.0.12:8082",
		"https://example.com/shop/":       "https://example.com/shop",
		"http://shopbot:8082":             "http://shopbot:8082",
		"https://[2001:db8::1]:8443/bot/": "https://[2001:db8::1]:8443/bot",
	}
	for in, want := range ok {
		got, err := normalizeBaseURL(in)
		if err != nil || got != want {
			t.Errorf("normalizeBaseURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, in := range []string{
		"", "bot.example.com", "ftp://bot.example.com", "https://",
		"https://user:pw@bot.example.com", "https://bot.example.com?x=1",
		"https://bot.example.com#frag", "https://bot.example.com?", "/relative/path",
	} {
		if got, err := normalizeBaseURL(in); err == nil {
			t.Errorf("normalizeBaseURL(%q) = %q, want error", in, got)
		}
	}
}

func TestUpdateBaseURL(t *testing.T) {
	healthy := stubBot{health: &CallResponse{Status: 200, Body: []byte(`{"status":"ok"}`)}}

	setup := func(t *testing.T, bot BotCaller) (*LifecycleHandler, *fakeBotStore, httpx.Identity, string) {
		h, store, id := newHarness(t, bot)
		b, _ := store.CreateBot(t.Context(), sqlc.CreateBotParams{TenantID: id.TenantID, Name: "b", BaseUrl: "https://old.example.com"})
		b.Status = "active"
		store.bots[b.ID] = b
		return h, store, id, b.ID.String()
	}
	put := func(h *LifecycleHandler, id httpx.Identity, botID, url string) (int, string) {
		rr := do(h.UpdateBaseURL, id, "PUT", "/admin/bots/x/base-url",
			map[string]string{"base_url": url}, map[string]string{"id": botID})
		return rr.Code, rr.Body.String()
	}

	t.Run("saves a healthy address and audits the move", func(t *testing.T) {
		h, store, id, botID := setup(t, healthy)
		code, body := put(h, id, botID, "https://new.example.com/")
		if code != 200 || !strings.Contains(body, `"base_url":"https://new.example.com"`) {
			t.Fatalf("PUT = %d %s", code, body)
		}
		for _, b := range store.bots {
			if b.BaseUrl != "https://new.example.com" {
				t.Fatalf("stored base_url = %q", b.BaseUrl)
			}
		}
		a := store.audits[len(store.audits)-1]
		if !strings.Contains(string(a.Request), "old.example.com") || !strings.Contains(string(a.Request), "new.example.com") {
			t.Errorf("audit request = %s", a.Request)
		}
	})

	cases := []struct {
		name     string
		bot      BotCaller
		role     string
		url      string
		wantCode int
		wantMsg  string
	}{
		{"unreachable", stubBot{err: errors.New("dial tcp: connection refused")}, "owner", "https://new.example.com", 422, "did not answer"},
		{"wrong secret", stubBot{health: &CallResponse{Status: 401, Body: []byte(`{"error":{"code":"unauthorized","message":"bad signature"}}`)}}, "owner", "https://new.example.com", 422, "bad signature"},
		{"invalid url", healthy, "owner", "new.example.com", 400, "http:// or https://"},
		{"viewer", healthy, "viewer", "https://new.example.com", 403, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h, store, id, botID := setup(t, tc.bot)
			id.Role = tc.role
			code, body := put(h, id, botID, tc.url)
			if code != tc.wantCode || !strings.Contains(body, tc.wantMsg) {
				t.Fatalf("PUT = %d %s; want %d containing %q", code, body, tc.wantCode, tc.wantMsg)
			}
			for _, b := range store.bots {
				if b.BaseUrl != "https://old.example.com" {
					t.Fatalf("base_url changed to %q on a refused update", b.BaseUrl)
				}
			}
		})
	}
}

// The address is often what is wrong with a bot that never answered, so a
// pending one can change it without an answer.
func TestUpdateBaseURLOfPendingBot(t *testing.T) {
	h, store, id := newHarness(t, stubBot{err: errors.New("dial tcp: connection refused")})
	b, _ := store.CreateBot(t.Context(), sqlc.CreateBotParams{TenantID: id.TenantID, Name: "b", BaseUrl: "https://old.example.com"})
	if _, err := store.InsertSchema(t.Context(), sqlc.InsertSchemaParams{BotID: b.ID, ValidationErrors: []byte(`{}`)}); err != nil {
		t.Fatal(err)
	}
	rr := do(h.UpdateBaseURL, id, "PUT", "/admin/bots/x/base-url",
		map[string]string{"base_url": "http://127.0.0.1:8000"}, map[string]string{"id": b.ID.String()})
	if rr.Code != 200 || store.bots[b.ID].BaseUrl != "http://127.0.0.1:8000" {
		t.Fatalf("PUT = %d %s", rr.Code, rr.Body)
	}
	if len(store.schemas) != 0 {
		t.Error("the schema staged from the old address is still there")
	}
}

func TestStagedSchema(t *testing.T) {
	h, store, id := newHarness(t, stubBot{})
	b, _ := store.CreateBot(t.Context(), sqlc.CreateBotParams{TenantID: id.TenantID, Name: "b", BaseUrl: "https://b.example.com"})
	get := func() string {
		rr := do(h.Staged, id, "GET", "/admin/bots/x/schema", nil, map[string]string{"id": b.ID.String()})
		if rr.Code != 200 {
			t.Fatalf("GET = %d %s", rr.Code, rr.Body)
		}
		return strings.TrimSpace(rr.Body.String())
	}
	if got := get(); got != "null" {
		t.Errorf("without a schema = %s, want null", got)
	}
	s, _ := store.InsertSchema(t.Context(), sqlc.InsertSchemaParams{
		BotID: b.ID, SchemaVersion: 2, SchemaHash: "abc", ValidationErrors: []byte(`{"errors":null,"warnings":null}`),
	})
	if got := get(); !strings.Contains(got, `"valid":true`) || !strings.Contains(got, `"dry_run_ok":false`) {
		t.Errorf("staged = %s", got)
	}
	_ = store.MarkDryRunOK(t.Context(), sqlc.MarkDryRunOKParams{ID: s.ID, BotID: b.ID})
	if got := get(); !strings.Contains(got, `"dry_run_ok":true`) {
		t.Errorf("after the dry run = %s", got)
	}

	id.Role = "viewer"
	if rr := do(h.Staged, id, "GET", "/x", nil, map[string]string{"id": b.ID.String()}); rr.Code != 403 {
		t.Errorf("viewer = %d, want 403", rr.Code)
	}
}

func TestRegisterRejectsBadBaseURL(t *testing.T) {
	h, store, id := newHarness(t, stubBot{})
	rr := do(h.Register, id, "POST", "/admin/bots",
		registerReq{Name: "b", BaseURL: "bot.example.com", SchemaSource: "remote"}, nil)
	if rr.Code != 400 || len(store.bots) != 0 {
		t.Fatalf("register = %d, bots = %d", rr.Code, len(store.bots))
	}
}
