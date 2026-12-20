package admin

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// fakeAuthStore is an in-memory AuthStore for handler tests.
type fakeAuthStore struct {
	user        sqlc.User
	memberships []sqlc.TenantMembership
	sessions    map[string]sqlc.Session
}

func (f *fakeAuthStore) GetUserByEmail(_ context.Context, email string) (sqlc.User, error) {
	if email == f.user.Email {
		return f.user, nil
	}
	return sqlc.User{}, errors.New("not found")
}
func (f *fakeAuthStore) GetUserByID(_ context.Context, id uuid.UUID) (sqlc.User, error) {
	if id == f.user.ID {
		return f.user, nil
	}
	return sqlc.User{}, errors.New("not found")
}
func (f *fakeAuthStore) ListMembershipsForUser(_ context.Context, _ uuid.UUID) ([]sqlc.TenantMembership, error) {
	return f.memberships, nil
}
func (f *fakeAuthStore) CreateSession(_ context.Context, arg sqlc.CreateSessionParams) (sqlc.Session, error) {
	s := sqlc.Session{ID: arg.ID, UserID: arg.UserID, TenantID: arg.TenantID, ExpiresAt: arg.ExpiresAt}
	f.sessions[arg.ID] = s
	return s, nil
}
func (f *fakeAuthStore) DeleteSession(_ context.Context, id string) error {
	delete(f.sessions, id)
	return nil
}
func (f *fakeAuthStore) GetMembership(_ context.Context, arg sqlc.GetMembershipParams) (sqlc.TenantMembership, error) {
	for _, m := range f.memberships {
		if m.TenantID == arg.TenantID && m.UserID == arg.UserID {
			return m, nil
		}
	}
	return sqlc.TenantMembership{}, errors.New("not found")
}

func newTestHandler() (*AuthHandler, *fakeAuthStore) {
	uid, tid := uuid.New(), uuid.New()
	hash, _ := bcrypt.GenerateFromPassword([]byte("correct-horse"), 12)
	fs := &fakeAuthStore{
		user:        sqlc.User{ID: uid, Email: "a@b.com", PasswordHash: string(hash), Name: "Admin"},
		memberships: []sqlc.TenantMembership{{TenantID: tid, UserID: uid, Role: "owner"}},
		sessions:    map[string]sqlc.Session{},
	}
	return &AuthHandler{Store: fs, SessionTTL: time.Hour}, fs
}

func TestLogin(t *testing.T) {
	h, fs := newTestHandler()

	t.Run("wrong password 401", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/admin/login",
			strings.NewReader(`{"email":"a@b.com","password":"wrong"}`))
		w := httptest.NewRecorder()
		h.Login(w, r)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", w.Code)
		}
	})

	t.Run("unknown email 401", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/admin/login",
			strings.NewReader(`{"email":"nobody@x.com","password":"x"}`))
		w := httptest.NewRecorder()
		h.Login(w, r)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want 401", w.Code)
		}
	})

	t.Run("correct login 200 + cookie", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/admin/login",
			strings.NewReader(`{"email":"a@b.com","password":"correct-horse"}`))
		w := httptest.NewRecorder()
		h.Login(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", w.Code)
		}
		var gotCookie bool
		for _, c := range w.Result().Cookies() {
			if c.Name == "botmother_session" && c.Value != "" {
				gotCookie = true
				if !c.HttpOnly {
					t.Error("session cookie must be HttpOnly")
				}
			}
		}
		if !gotCookie {
			t.Error("expected session cookie")
		}
		if len(fs.sessions) != 1 {
			t.Errorf("sessions stored = %d, want 1", len(fs.sessions))
		}
	})

	t.Run("missing fields 400", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodPost, "/admin/login", strings.NewReader(`{}`))
		w := httptest.NewRecorder()
		h.Login(w, r)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400", w.Code)
		}
	})
}

func TestMe_NoSession401(t *testing.T) {
	h, _ := newTestHandler()
	r := httptest.NewRequest(http.MethodGet, "/admin/me", nil)
	w := httptest.NewRecorder()
	h.Me(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", w.Code)
	}
}

func TestMe_WithIdentity(t *testing.T) {
	h, fs := newTestHandler()
	m := fs.memberships[0]
	r := httptest.NewRequest(http.MethodGet, "/admin/me", nil)
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), httpx.Identity{
		UserID: m.UserID, TenantID: m.TenantID, Role: m.Role,
	}))
	w := httptest.NewRecorder()
	h.Me(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
}
