package httpx

import (
	"context"
	"net/http"
	"time"

	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// SessionLookup is the minimal store surface the session middleware needs.
type SessionLookup interface {
	GetSession(ctx context.Context, id string) (sqlc.Session, error)
	GetMembership(ctx context.Context, arg sqlc.GetMembershipParams) (sqlc.TenantMembership, error)
}

const sessionCookie = "botmother_session"

// RequireSession resolves the session cookie to an Identity and attaches it to
// the request context. Requests without a valid session get 401. The active
// tenant comes from the session row (decision L6); the role is re-read from the
// membership so a revoked role takes effect immediately.
func RequireSession(sl SessionLookup) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			c, err := r.Cookie(sessionCookie)
			if err != nil || c.Value == "" {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
				return
			}
			sess, err := sl.GetSession(r.Context(), c.Value)
			if err != nil {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid session", false)
				return
			}
			mem, err := sl.GetMembership(r.Context(), sqlc.GetMembershipParams{
				TenantID: sess.TenantID,
				UserID:   sess.UserID,
			})
			if err != nil {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "no membership", false)
				return
			}
			ctx := withIdentity(r.Context(), Identity{
				UserID:   sess.UserID,
				TenantID: sess.TenantID,
				Role:     mem.Role,
			})
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// SetSessionCookie writes the session cookie (decision L9).
func SetSessionCookie(w http.ResponseWriter, id, domain string, secure bool, ttl time.Duration) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    id,
		Path:     "/",
		Domain:   domain,
		Expires:  time.Now().Add(ttl),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
}

// ClearSessionCookie expires the session cookie.
func ClearSessionCookie(w http.ResponseWriter, domain string, secure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    "",
		Path:     "/",
		Domain:   domain,
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
}
