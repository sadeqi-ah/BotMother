package admin

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
)

func TestSavedAudiences(t *testing.T) {
	h, st, _, _, bot, id := setupProxyTest(t, "active")
	do := func(who httpx.Identity, method, sub, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/admin/bots/"+bot.ID.String()+"/audiences"+sub, strings.NewReader(body))
		r.SetPathValue("id", bot.ID.String())
		r.SetPathValue("audience_id", strings.TrimPrefix(sub, "/"))
		r = r.WithContext(httpx.ContextWithIdentity(r.Context(), who))
		w := httptest.NewRecorder()
		switch method {
		case http.MethodPost:
			h.CreateAudience(w, r)
		case http.MethodDelete:
			h.DeleteAudience(w, r)
		default:
			h.ListAudiences(w, r)
		}
		return w
	}
	good := `{"name":" Rich ","conditions":{"match":"all","rules":[{"field":"balance","op":"gte","value":5}]}}`

	viewer := id
	viewer.Role = "viewer"
	if w := do(viewer, "POST", "", good); w.Code != http.StatusForbidden {
		t.Fatalf("viewer create = %d", w.Code)
	}
	stranger := id
	stranger.TenantID = uuid.New()
	if w := do(stranger, "GET", "", ""); w.Code != http.StatusNotFound {
		t.Fatalf("other tenant list = %d", w.Code)
	}
	for _, bad := range []string{
		`{"name":"","conditions":{"match":"all","rules":[{"field":"a","op":"eq","value":1}]}}`,
		`{"name":"x","conditions":{"match":"all","rules":[]}}`,
		`{"name":"x","conditions":{"match":"some","rules":[{"field":"a","op":"eq","value":1}]}}`,
		`{"name":"x","conditions":{"match":"all","rules":[{"field":"a","op":"drop","value":1}]}}`,
		`{"name":"x","conditions":{"match":"all","rules":[{"field":"a","op":"eq"}]}}`,
		`{"name":"x","conditions":{"match":"all","rules":[{"field":"a","op":"eq","value":null}]}}`,
		`{"name":"x","extra":1}`,
	} {
		if w := do(id, "POST", "", bad); w.Code != http.StatusBadRequest {
			t.Errorf("%s = %d", bad, w.Code)
		}
	}

	w := do(id, "POST", "", good)
	var saved savedAudienceOut
	if w.Code != http.StatusCreated || json.Unmarshal(w.Body.Bytes(), &saved) != nil || saved.Name != "Rich" {
		t.Fatalf("create = %d %s", w.Code, w.Body)
	}
	if w := do(id, "POST", "", strings.Replace(good, " Rich ", "rich", 1)); w.Code != http.StatusConflict {
		t.Errorf("duplicate name = %d", w.Code)
	}
	if w := do(viewer, "GET", "", ""); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"value":5`) {
		t.Errorf("list = %d %s", w.Code, w.Body)
	}
	if w := do(id, "DELETE", "/"+uuid.NewString(), ""); w.Code != http.StatusNotFound {
		t.Errorf("delete unknown = %d", w.Code)
	}
	if w := do(id, "DELETE", "/"+saved.ID.String(), ""); w.Code != http.StatusNoContent || len(st.audiences) != 0 {
		t.Errorf("delete = %d", w.Code)
	}
	n := len(st.audits)
	if n < 2 || st.audits[n-2].Action != "audience.create" || st.audits[n-1].Action != "audience.delete" {
		t.Errorf("audits = %+v", st.audits)
	}
}
