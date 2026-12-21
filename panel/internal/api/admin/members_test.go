package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"golang.org/x/crypto/bcrypt"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// fakeMemberStore is an in-memory MemberStore: users by id, memberships keyed
// by tenant+user, sessions by id.
type fakeMemberStore struct {
	users    map[uuid.UUID]sqlc.User
	members  map[[2]uuid.UUID]sqlc.TenantMembership
	tenants  map[uuid.UUID]sqlc.Tenant
	sessions map[string]uuid.UUID // session id -> tenant id
	audits   []sqlc.InsertAuditParams
}

func newFakeMemberStore() *fakeMemberStore {
	return &fakeMemberStore{
		users:    map[uuid.UUID]sqlc.User{},
		members:  map[[2]uuid.UUID]sqlc.TenantMembership{},
		tenants:  map[uuid.UUID]sqlc.Tenant{},
		sessions: map[string]uuid.UUID{},
	}
}

func (f *fakeMemberStore) addUser(email, password string) sqlc.User {
	hash, _ := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	u := sqlc.User{ID: uuid.New(), Email: email, PasswordHash: string(hash)}
	f.users[u.ID] = u
	return u
}

func (f *fakeMemberStore) addMember(tenant, user uuid.UUID, role string) {
	f.members[[2]uuid.UUID{tenant, user}] = sqlc.TenantMembership{TenantID: tenant, UserID: user, Role: role, CreatedAt: time.Now()}
}

func (f *fakeMemberStore) GetUserByEmail(_ context.Context, email string) (sqlc.User, error) {
	for _, u := range f.users {
		if u.Email == email {
			return u, nil
		}
	}
	return sqlc.User{}, pgx.ErrNoRows
}
func (f *fakeMemberStore) GetUserByID(_ context.Context, id uuid.UUID) (sqlc.User, error) {
	if u, ok := f.users[id]; ok {
		return u, nil
	}
	return sqlc.User{}, pgx.ErrNoRows
}
func (f *fakeMemberStore) CreateUser(_ context.Context, arg sqlc.CreateUserParams) (sqlc.User, error) {
	u := sqlc.User{ID: uuid.New(), Email: arg.Email, PasswordHash: arg.PasswordHash, Name: arg.Name}
	f.users[u.ID] = u
	return u, nil
}
func (f *fakeMemberStore) UpdateUserPassword(_ context.Context, arg sqlc.UpdateUserPasswordParams) error {
	u := f.users[arg.ID]
	u.PasswordHash = arg.PasswordHash
	f.users[arg.ID] = u
	return nil
}
func (f *fakeMemberStore) GetMembership(_ context.Context, arg sqlc.GetMembershipParams) (sqlc.TenantMembership, error) {
	if m, ok := f.members[[2]uuid.UUID{arg.TenantID, arg.UserID}]; ok {
		return m, nil
	}
	return sqlc.TenantMembership{}, pgx.ErrNoRows
}
func (f *fakeMemberStore) CreateMembership(_ context.Context, arg sqlc.CreateMembershipParams) error {
	f.addMember(arg.TenantID, arg.UserID, arg.Role)
	return nil
}
func (f *fakeMemberStore) ListTenantMembers(_ context.Context, tenantID uuid.UUID) ([]sqlc.ListTenantMembersRow, error) {
	out := []sqlc.ListTenantMembersRow{}
	for k, m := range f.members {
		if k[0] == tenantID {
			u := f.users[m.UserID]
			out = append(out, sqlc.ListTenantMembersRow{UserID: m.UserID, Email: u.Email, Name: u.Name, Role: m.Role, CreatedAt: m.CreatedAt})
		}
	}
	return out, nil
}
func (f *fakeMemberStore) CountTenantOwners(_ context.Context, tenantID uuid.UUID) (int64, error) {
	var n int64
	for k, m := range f.members {
		if k[0] == tenantID && m.Role == "owner" {
			n++
		}
	}
	return n, nil
}
func (f *fakeMemberStore) UpdateMembershipRole(_ context.Context, arg sqlc.UpdateMembershipRoleParams) (int64, error) {
	k := [2]uuid.UUID{arg.TenantID, arg.UserID}
	m, ok := f.members[k]
	if !ok {
		return 0, nil
	}
	if f.guardBlocks(arg.TenantID, m.Role, arg.Role) {
		return 0, nil
	}
	m.Role = arg.Role
	f.members[k] = m
	return 1, nil
}
func (f *fakeMemberStore) DeleteMembership(_ context.Context, arg sqlc.DeleteMembershipParams) (int64, error) {
	k := [2]uuid.UUID{arg.TenantID, arg.UserID}
	m, ok := f.members[k]
	if !ok {
		return 0, nil
	}
	if f.guardBlocks(arg.TenantID, m.Role, "") {
		return 0, nil
	}
	delete(f.members, k)
	return 1, nil
}

// guardBlocks mirrors the SQL last-owner guard in UpdateMembershipRole /
// DeleteMembership.
func (f *fakeMemberStore) guardBlocks(tenant uuid.UUID, oldRole, newRole string) bool {
	if oldRole != "owner" || newRole == "owner" {
		return false
	}
	n, _ := f.CountTenantOwners(context.Background(), tenant)
	return n <= 1
}

// racyStore reports two owners to the pre-check while the "database" only
// has one, simulating a concurrent demotion that slipped past the count.
type racyStore struct{ *fakeMemberStore }

func (racyStore) CountTenantOwners(context.Context, uuid.UUID) (int64, error) { return 2, nil }

func (f *fakeMemberStore) ListTenantsForUser(_ context.Context, userID uuid.UUID) ([]sqlc.ListTenantsForUserRow, error) {
	out := []sqlc.ListTenantsForUserRow{}
	for k, m := range f.members {
		if k[1] == userID {
			t := f.tenants[k[0]]
			out = append(out, sqlc.ListTenantsForUserRow{TenantID: k[0], Name: t.Name, Slug: t.Slug, Role: m.Role})
		}
	}
	return out, nil
}
func (f *fakeMemberStore) SetSessionTenant(_ context.Context, arg sqlc.SetSessionTenantParams) error {
	f.sessions[arg.ID] = arg.TenantID
	return nil
}
func (f *fakeMemberStore) InsertAudit(_ context.Context, arg sqlc.InsertAuditParams) error {
	f.audits = append(f.audits, arg)
	return nil
}

// memberReq builds a request with an injected identity and optional path value.
func memberReq(method, target, body string, id httpx.Identity, userID string) *http.Request {
	r := httptest.NewRequest(method, target, strings.NewReader(body))
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
	if userID != "" {
		r.SetPathValue("user_id", userID)
	}
	return r
}

type memberFixture struct {
	store  *fakeMemberStore
	h      *MembersHandler
	tenant uuid.UUID
	owner  sqlc.User
	op     sqlc.User
}

func setupMembers(t *testing.T) memberFixture {
	t.Helper()
	st := newFakeMemberStore()
	tenant := uuid.New()
	st.tenants[tenant] = sqlc.Tenant{ID: tenant, Name: "Acme", Slug: "acme"}
	owner := st.addUser("owner@example.com", "owner-password")
	op := st.addUser("op@example.com", "operator-password")
	st.addMember(tenant, owner.ID, "owner")
	st.addMember(tenant, op.ID, "operator")
	return memberFixture{store: st, h: &MembersHandler{Store: st}, tenant: tenant, owner: owner, op: op}
}

func (fx memberFixture) as(u sqlc.User) httpx.Identity {
	m := fx.store.members[[2]uuid.UUID{fx.tenant, u.ID}]
	return httpx.Identity{UserID: u.ID, TenantID: fx.tenant, Role: m.Role}
}

func TestMembersList_AnyRole(t *testing.T) {
	fx := setupMembers(t)
	w := httptest.NewRecorder()
	fx.h.List(w, memberReq("GET", "/admin/members", "", fx.as(fx.op), ""))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", w.Code, w.Body)
	}
	var resp struct{ Members []memberOut }
	_ = json.Unmarshal(w.Body.Bytes(), &resp)
	if len(resp.Members) != 2 {
		t.Fatalf("members = %d, want 2", len(resp.Members))
	}
}

func TestMembersAdd(t *testing.T) {
	cases := []struct {
		name   string
		asOp   bool
		body   string
		status int
	}{
		{"operator forbidden", true, `{"email":"new@example.com","role":"viewer","password":"long-enough-pw"}`, http.StatusForbidden},
		{"bad role", false, `{"email":"new@example.com","role":"admin","password":"long-enough-pw"}`, http.StatusBadRequest},
		{"bad email", false, `{"email":"nope","role":"viewer","password":"long-enough-pw"}`, http.StatusBadRequest},
		{"short password", false, `{"email":"new@example.com","role":"viewer","password":"short"}`, http.StatusBadRequest},
		{"already member", false, `{"email":"op@example.com","role":"viewer"}`, http.StatusConflict},
		{"new user created", false, `{"email":"New@Example.com","name":"Nia","role":"viewer","password":"long-enough-pw"}`, http.StatusCreated},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fx := setupMembers(t)
			actor := fx.owner
			if tc.asOp {
				actor = fx.op
			}
			w := httptest.NewRecorder()
			fx.h.Add(w, memberReq("POST", "/admin/members", tc.body, fx.as(actor), ""))
			if w.Code != tc.status {
				t.Fatalf("status = %d, want %d, body %s", w.Code, tc.status, w.Body)
			}
			if tc.status == http.StatusCreated {
				u, err := fx.store.GetUserByEmail(context.Background(), "new@example.com")
				if err != nil {
					t.Fatal("email was not normalised to lower case")
				}
				if fx.store.members[[2]uuid.UUID{fx.tenant, u.ID}].Role != "viewer" {
					t.Fatal("membership not created with requested role")
				}
				if len(fx.store.audits) != 1 || fx.store.audits[0].Action != "member.add" {
					t.Fatalf("audits = %+v, want one member.add", fx.store.audits)
				}
			}
		})
	}
}

func TestMembersAdd_ExistingUserOtherTenantIsAttached(t *testing.T) {
	fx := setupMembers(t)
	other := fx.store.addUser("elsewhere@example.com", "their-own-password")
	fx.store.addMember(uuid.New(), other.ID, "owner")

	w := httptest.NewRecorder()
	fx.h.Add(w, memberReq("POST", "/admin/members", `{"email":"elsewhere@example.com","role":"operator"}`, fx.as(fx.owner), ""))
	if w.Code != http.StatusCreated {
		t.Fatalf("status = %d, body %s", w.Code, w.Body)
	}
	if bcrypt.CompareHashAndPassword([]byte(fx.store.users[other.ID].PasswordHash), []byte("their-own-password")) != nil {
		t.Fatal("existing user's password must not change")
	}
	if fx.store.members[[2]uuid.UUID{fx.tenant, other.ID}].Role != "operator" {
		t.Fatal("existing user not attached to tenant")
	}
}

func TestMembersUpdateRole(t *testing.T) {
	fx := setupMembers(t)
	w := httptest.NewRecorder()
	fx.h.UpdateRole(w, memberReq("PATCH", "/", `{"role":"viewer"}`, fx.as(fx.owner), fx.op.ID.String()))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", w.Code, w.Body)
	}
	if fx.store.members[[2]uuid.UUID{fx.tenant, fx.op.ID}].Role != "viewer" {
		t.Fatal("role not updated")
	}

	// A user outside the tenant is a 404, not a cross-tenant write.
	w = httptest.NewRecorder()
	fx.h.UpdateRole(w, memberReq("PATCH", "/", `{"role":"viewer"}`, fx.as(fx.owner), uuid.NewString()))
	if w.Code != http.StatusNotFound {
		t.Fatalf("foreign user status = %d, want 404", w.Code)
	}
}

func TestMembersLastOwnerGuard(t *testing.T) {
	t.Run("demote sole owner refused", func(t *testing.T) {
		fx := setupMembers(t)
		w := httptest.NewRecorder()
		fx.h.UpdateRole(w, memberReq("PATCH", "/", `{"role":"operator"}`, fx.as(fx.owner), fx.owner.ID.String()))
		if w.Code != http.StatusConflict {
			t.Fatalf("status = %d, want 409 last_owner", w.Code)
		}
		if fx.store.members[[2]uuid.UUID{fx.tenant, fx.owner.ID}].Role != "owner" {
			t.Fatal("sole owner was demoted")
		}
	})
	t.Run("remove sole owner refused", func(t *testing.T) {
		fx := setupMembers(t)
		w := httptest.NewRecorder()
		fx.h.Remove(w, memberReq("DELETE", "/", "", fx.as(fx.owner), fx.owner.ID.String()))
		if w.Code != http.StatusConflict {
			t.Fatalf("status = %d, want 409 last_owner", w.Code)
		}
	})
	t.Run("SQL guard catches race past pre-check", func(t *testing.T) {
		fx := setupMembers(t)
		h := &MembersHandler{Store: racyStore{fx.store}}
		w := httptest.NewRecorder()
		h.UpdateRole(w, memberReq("PATCH", "/", `{"role":"viewer"}`, fx.as(fx.owner), fx.owner.ID.String()))
		if w.Code != http.StatusConflict {
			t.Fatalf("role: status = %d, want 409", w.Code)
		}
		w = httptest.NewRecorder()
		h.Remove(w, memberReq("DELETE", "/", "", fx.as(fx.owner), fx.owner.ID.String()))
		if w.Code != http.StatusConflict {
			t.Fatalf("remove: status = %d, want 409", w.Code)
		}
		if len(fx.store.audits) != 0 {
			t.Fatal("a refused change must not be audited")
		}
	})
	t.Run("demote one of two owners allowed", func(t *testing.T) {
		fx := setupMembers(t)
		fx.store.addMember(fx.tenant, fx.op.ID, "owner")
		w := httptest.NewRecorder()
		fx.h.UpdateRole(w, memberReq("PATCH", "/", `{"role":"viewer"}`, fx.as(fx.owner), fx.owner.ID.String()))
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, body %s", w.Code, w.Body)
		}
	})
	t.Run("remove non-owner with sole owner allowed", func(t *testing.T) {
		fx := setupMembers(t)
		w := httptest.NewRecorder()
		fx.h.Remove(w, memberReq("DELETE", "/", "", fx.as(fx.owner), fx.op.ID.String()))
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, body %s", w.Code, w.Body)
		}
		if _, ok := fx.store.members[[2]uuid.UUID{fx.tenant, fx.op.ID}]; ok {
			t.Fatal("membership not removed")
		}
	})
}

func TestChangePassword(t *testing.T) {
	fx := setupMembers(t)
	w := httptest.NewRecorder()
	fx.h.ChangePassword(w, memberReq("POST", "/", `{"current_password":"wrong","new_password":"a-new-password"}`, fx.as(fx.op), ""))
	if w.Code != http.StatusForbidden {
		t.Fatalf("wrong current: status = %d, want 403", w.Code)
	}
	w = httptest.NewRecorder()
	fx.h.ChangePassword(w, memberReq("POST", "/", `{"current_password":"operator-password","new_password":"a-new-password"}`, fx.as(fx.op), ""))
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", w.Code, w.Body)
	}
	if bcrypt.CompareHashAndPassword([]byte(fx.store.users[fx.op.ID].PasswordHash), []byte("a-new-password")) != nil {
		t.Fatal("password not updated")
	}
}

func TestSwitchTenant(t *testing.T) {
	fx := setupMembers(t)
	second := uuid.New()
	fx.store.tenants[second] = sqlc.Tenant{ID: second, Name: "Beta", Slug: "beta"}

	r := memberReq("POST", "/", `{"tenant_id":"`+second.String()+`"}`, fx.as(fx.op), "")
	r.AddCookie(&http.Cookie{Name: "botmother_session", Value: "sid-1"})
	w := httptest.NewRecorder()
	fx.h.SwitchTenant(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatalf("non-member: status = %d, want 403", w.Code)
	}

	fx.store.addMember(second, fx.op.ID, "viewer")
	r = memberReq("POST", "/", `{"tenant_id":"`+second.String()+`"}`, fx.as(fx.op), "")
	r.AddCookie(&http.Cookie{Name: "botmother_session", Value: "sid-1"})
	w = httptest.NewRecorder()
	fx.h.SwitchTenant(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", w.Code, w.Body)
	}
	if fx.store.sessions["sid-1"] != second {
		t.Fatal("session tenant not re-pointed")
	}
}

func TestListTenantAudit_IncludesBotID(t *testing.T) {
	store := newFakeBotStore()
	tenant := uuid.New()
	botID := uuid.New()
	store.audits = []sqlc.InsertAuditParams{
		{TenantID: tenant, BotID: pgtype.UUID{Bytes: botID, Valid: true}, Action: "action.run"},
		{TenantID: tenant, Action: "member.add"},
		{TenantID: uuid.New(), Action: "other.tenant"},
	}
	h := &LifecycleHandler{Store: store}
	r := httptest.NewRequest("GET", "/admin/audit", nil)
	r = r.WithContext(httpx.ContextWithIdentity(r.Context(), httpx.Identity{UserID: uuid.New(), TenantID: tenant, Role: "viewer"}))
	w := httptest.NewRecorder()
	h.ListTenantAudit(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", w.Code, w.Body)
	}
	var resp struct{ Entries []auditEntry }
	_ = json.Unmarshal(w.Body.Bytes(), &resp)
	if len(resp.Entries) != 2 {
		t.Fatalf("entries = %d, want 2", len(resp.Entries))
	}
	if resp.Entries[0].BotID == nil || *resp.Entries[0].BotID != botID {
		t.Fatal("bot-scoped entry lost its bot_id")
	}
	if resp.Entries[1].BotID != nil {
		t.Fatal("tenant-level entry should have no bot_id")
	}
}
