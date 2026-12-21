package admin

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

const leakToken = "tok_live_SHOULD_NEVER_LEAK"

func settingsCall(t *testing.T, h *LifecycleHandler, bot sqlc.Bot, id httpx.Identity, method, body string) (int, string) {
	t.Helper()
	r := httptest.NewRequest(method, "/admin/bots/"+bot.ID.String()+"/settings", strings.NewReader(body))
	r.SetPathValue("id", bot.ID.String())
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	rec := httptest.NewRecorder()
	if method == http.MethodGet {
		h.GetSettings(rec, r)
	} else {
		h.PutSettings(rec, r)
	}
	return rec.Code, rec.Body.String()
}

func storedValues(t *testing.T, st *fakeBotStore, bot sqlc.Bot) map[string]any {
	t.Helper()
	row, err := st.GetBotSettings(t.Context(), bot.ID)
	if err != nil {
		t.Fatalf("stored settings: %v", err)
	}
	var v map[string]any
	_ = json.Unmarshal(row.Values, &v)
	return v
}

// TestSettingsSecretsNeverReachBrowserOrAudit covers the whole lifecycle of a
// secret setting: set, read (any role), keep on a blank save, replace, clear.
func TestSettingsSecretsNeverReachBrowserOrAudit(t *testing.T) {
	h, st, bot, operator := setupSettingsTest(t, "operator", "active")
	viewer := operator
	viewer.Role = "viewer"

	// Set.
	code, body := settingsCall(t, h, bot, operator, http.MethodPut,
		`{"welcome_message":"hi","api_token":"`+leakToken+`"}`)
	if code != 200 || strings.Contains(body, leakToken) {
		t.Fatalf("PUT = %d %s", code, body)
	}
	var resp settingsResp
	_ = json.Unmarshal([]byte(body), &resp)
	if len(resp.SecretsSet) != 1 || resp.SecretsSet[0] != "api_token" {
		t.Errorf("secrets_set = %v", resp.SecretsSet)
	}
	if storedValues(t, st, bot)["api_token"] != leakToken {
		t.Fatal("secret not stored")
	}

	// Read as viewer: no value, but marked set.
	code, body = settingsCall(t, h, bot, viewer, http.MethodGet, "")
	if code != 200 || strings.Contains(body, leakToken) || !strings.Contains(body, `"secrets_set":["api_token"]`) {
		t.Fatalf("GET = %d %s", code, body)
	}

	// Blank save (the browser never has the value) keeps it; so does "".
	for _, b := range []string{`{"welcome_message":"hello"}`, `{"welcome_message":"hey","api_token":""}`} {
		if code, _ := settingsCall(t, h, bot, operator, http.MethodPut, b); code != 200 {
			t.Fatalf("PUT %s = %d", b, code)
		}
		if got := storedValues(t, st, bot)["api_token"]; got != leakToken {
			t.Fatalf("after %s api_token = %v, want kept", b, got)
		}
	}

	// Replace.
	settingsCall(t, h, bot, operator, http.MethodPut, `{"api_token":"tok_new"}`)
	if got := storedValues(t, st, bot)["api_token"]; got != "tok_new" {
		t.Fatalf("api_token = %v, want replaced", got)
	}

	// Clear.
	settingsCall(t, h, bot, operator, http.MethodPut, `{"api_token":null}`)
	if _, ok := storedValues(t, st, bot)["api_token"]; ok {
		t.Fatal("api_token not cleared")
	}

	// No audit row carries a secret value; the replace and clear are named.
	var sawReplace, sawClear bool
	for _, a := range st.audits {
		if strings.Contains(string(a.Request), leakToken) || strings.Contains(string(a.Request), "tok_new") {
			t.Errorf("audit request leaks a secret: %s", a.Request)
		}
		sawReplace = sawReplace || strings.Contains(string(a.Result), `"secrets_replaced":["api_token"]`)
		sawClear = sawClear || strings.Contains(string(a.Result), `"secrets_cleared":["api_token"]`)
	}
	if !sawReplace || !sawClear {
		t.Errorf("audit results missing secret changes: replace=%v clear=%v", sawReplace, sawClear)
	}
}

func TestRedactSecrets(t *testing.T) {
	sch := json.RawMessage(`{"type":"object","properties":{"key":{"type":"string","format":"secret"},"note":{"type":"string"}}}`)
	for _, c := range []struct{ body, want string }{
		{`{"key":"abc","note":"n"}`, `{"key":"[redacted]","note":"n"}`},
		{`{"note":"n"}`, `{"note":"n"}`},
		{`{"key":null}`, `{"key":null}`},
		{`null`, `null`},
		{`["abc"]`, `"[redacted]"`}, // not an object: fail closed
	} {
		if got := string(redactSecrets([]byte(c.body), sch)); got != c.want {
			t.Errorf("redactSecrets(%s) = %s, want %s", c.body, got, c.want)
		}
	}
	// No secret declared: untouched, even when not an object.
	if got := string(redactSecrets([]byte(`["abc"]`), json.RawMessage(`{"properties":{"a":{}}}`))); got != `["abc"]` {
		t.Errorf("no-secret schema altered body: %s", got)
	}
}
