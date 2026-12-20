// Package admin holds the panel-facing (browser -> panel) HTTP handlers.
// Session cookie auth, CSRF protected. See docs/07-endpoints.md §7.3.
package admin

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// AuthStore is the store surface the auth handlers need.
type AuthStore interface {
	GetUserByEmail(ctx context.Context, email string) (sqlc.User, error)
	ListMembershipsForUser(ctx context.Context, userID uuid.UUID) ([]sqlc.TenantMembership, error)
	CreateSession(ctx context.Context, arg sqlc.CreateSessionParams) (sqlc.Session, error)
	DeleteSession(ctx context.Context, id string) error
	GetMembership(ctx context.Context, arg sqlc.GetMembershipParams) (sqlc.TenantMembership, error)
	GetUserByID(ctx context.Context, id uuid.UUID) (sqlc.User, error)
}

// AuthHandler serves /admin/login, /admin/logout, /admin/me.
type AuthHandler struct {
	Store        AuthStore
	SessionTTL   time.Duration
	CookieDomain string
	CookieSecure bool
}

type loginReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type meResp struct {
	UserID   uuid.UUID `json:"user_id"`
	Email    string    `json:"email"`
	Name     string    `json:"name"`
	TenantID uuid.UUID `json:"tenant_id"`
	Role     string    `json:"role"`
}

// Login verifies email+password and mints a session. To avoid leaking which
// emails exist, every credential failure returns the same 401.
func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Email == "" || req.Password == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "email and password required", false)
		return
	}

	user, err := h.Store.GetUserByEmail(r.Context(), req.Email)
	if err != nil {
		// Run a dummy hash compare to keep timing uniform for unknown emails.
		_ = bcrypt.CompareHashAndPassword([]byte("$2a$12$" +
			"0000000000000000000000000000000000000000000000000000"), []byte(req.Password))
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid credentials", false)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)) != nil {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid credentials", false)
		return
	}

	memberships, err := h.Store.ListMembershipsForUser(r.Context(), user.ID)
	if err != nil || len(memberships) == 0 {
		httpx.WriteError(w, http.StatusForbidden, "no_tenant", "user has no tenant membership", false)
		return
	}
	// Default active tenant = first membership (decision L6; switcher post-M1).
	active := memberships[0]

	sid := newSessionID()
	if _, err := h.Store.CreateSession(r.Context(), sqlc.CreateSessionParams{
		ID:        sid,
		UserID:    user.ID,
		TenantID:  active.TenantID,
		ExpiresAt: time.Now().Add(h.SessionTTL),
	}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not create session", false)
		return
	}

	httpx.SetSessionCookie(w, sid, h.CookieDomain, h.CookieSecure, h.SessionTTL)
	httpx.WriteJSON(w, http.StatusOK, meResp{
		UserID:   user.ID,
		Email:    user.Email,
		Name:     user.Name,
		TenantID: active.TenantID,
		Role:     active.Role,
	})
}

// Logout deletes the session and clears the cookie.
func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("botmother_session"); err == nil && c.Value != "" {
		_ = h.Store.DeleteSession(r.Context(), c.Value)
	}
	httpx.ClearSessionCookie(w, h.CookieDomain, h.CookieSecure)
	httpx.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// Me returns the current identity. Requires the session middleware.
func (h *AuthHandler) Me(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	// The identity carries user+tenant+role; confirm the membership, then load
	// email/name for the account menu.
	_, err := h.Store.GetMembership(r.Context(), sqlc.GetMembershipParams{
		TenantID: id.TenantID,
		UserID:   id.UserID,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no membership", false)
		return
	}
	user, err := h.Store.GetUserByID(r.Context(), id.UserID)
	if err != nil {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "user not found", false)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, meResp{
		UserID:   id.UserID,
		Email:    user.Email,
		Name:     user.Name,
		TenantID: id.TenantID,
		Role:     id.Role,
	})
}

func newSessionID() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(errors.New("crypto/rand failed"))
	}
	return hex.EncodeToString(b)
}
