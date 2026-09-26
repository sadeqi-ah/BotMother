package httpx

import (
	"crypto/subtle"
	"net/http"
	"strings"
	"time"
)

const (
	csrfCookie = "botmother_csrf"
	csrfHeader = "X-CSRF-Token"
)

// CSRF enforces double-submit token verification on mutating requests
// (decision L10). A non-HttpOnly cookie carries the token; the browser must
// echo it in the X-CSRF-Token header. Safe methods pass through and get a
// freshly minted token if they lack one. Machine-to-machine ingest routes
// (/api/v1/) are HMAC-authenticated and carry no browser cookie, so they are
// exempt — the inbound HMAC middleware is their trust boundary.
func CSRF(domain string, secure bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/api/v1/") {
				next.ServeHTTP(w, r)
				return
			}
			switch r.Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
				if _, err := r.Cookie(csrfCookie); err != nil {
					setCSRFCookie(w, domain, secure)
				}
				next.ServeHTTP(w, r)
				return
			}

			c, err := r.Cookie(csrfCookie)
			hdr := r.Header.Get(csrfHeader)
			if err != nil || c.Value == "" || hdr == "" ||
				subtle.ConstantTimeCompare([]byte(c.Value), []byte(hdr)) != 1 {
				WriteError(w, http.StatusForbidden, "csrf", "csrf token mismatch", false)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func setCSRFCookie(w http.ResponseWriter, domain string, secure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     csrfCookie,
		Value:    randomToken(32),
		Path:     "/",
		Domain:   domain,
		Expires:  time.Now().Add(12 * time.Hour),
		HttpOnly: false, // JS must read it to mirror into the header
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
}
