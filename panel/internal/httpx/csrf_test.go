package httpx

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCSRF(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	mw := CSRF("", false)(ok)

	tests := []struct {
		name       string
		method     string
		cookie     string
		header     string
		wantStatus int
	}{
		{"GET mints token", http.MethodGet, "", "", http.StatusOK},
		{"POST matching token", http.MethodPost, "tok123", "tok123", http.StatusOK},
		{"POST missing header", http.MethodPost, "tok123", "", http.StatusForbidden},
		{"POST missing cookie", http.MethodPost, "", "tok123", http.StatusForbidden},
		{"POST mismatch", http.MethodPost, "tok123", "other", http.StatusForbidden},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(tt.method, "/x", nil)
			if tt.cookie != "" {
				r.AddCookie(&http.Cookie{Name: csrfCookie, Value: tt.cookie})
			}
			if tt.header != "" {
				r.Header.Set(csrfHeader, tt.header)
			}
			w := httptest.NewRecorder()
			mw.ServeHTTP(w, r)
			if w.Code != tt.wantStatus {
				t.Errorf("status = %d, want %d", w.Code, tt.wantStatus)
			}
		})
	}
}

func TestCSRF_GetSetsCookieWhenMissing(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {})
	mw := CSRF("", false)(ok)
	r := httptest.NewRequest(http.MethodGet, "/x", nil)
	w := httptest.NewRecorder()
	mw.ServeHTTP(w, r)

	var found bool
	for _, c := range w.Result().Cookies() {
		if c.Name == csrfCookie && c.Value != "" {
			found = true
			if c.HttpOnly {
				t.Error("csrf cookie must NOT be HttpOnly (JS mirrors it into header)")
			}
		}
	}
	if !found {
		t.Error("expected csrf cookie to be minted on GET")
	}
}
