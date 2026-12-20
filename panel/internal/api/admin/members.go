package admin

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// MemberStore is the store surface for tenant member management, the
// self-service password change, and the tenant switcher. Every query is
// tenant-scoped or keyed on the caller's own user id (brief §5).
type MemberStore interface {
	GetUserByEmail(ctx context.Context, email string) (sqlc.User, error)
	GetUserByID(ctx context.Context, id uuid.UUID) (sqlc.User, error)
	CreateUser(ctx context.Context, arg sqlc.CreateUserParams) (sqlc.User, error)
	UpdateUserPassword(ctx context.Context, arg sqlc.UpdateUserPasswordParams) error

	GetMembership(ctx context.Context, arg sqlc.GetMembershipParams) (sqlc.TenantMembership, error)
	CreateMembership(ctx context.Context, arg sqlc.CreateMembershipParams) error
	ListTenantMembers(ctx context.Context, tenantID uuid.UUID) ([]sqlc.ListTenantMembersRow, error)
	CountTenantOwners(ctx context.Context, tenantID uuid.UUID) (int64, error)
	UpdateMembershipRole(ctx context.Context, arg sqlc.UpdateMembershipRoleParams) (int64, error)
	DeleteMembership(ctx context.Context, arg sqlc.DeleteMembershipParams) (int64, error)

	ListTenantsForUser(ctx context.Context, userID uuid.UUID) ([]sqlc.ListTenantsForUserRow, error)
	SetSessionTenant(ctx context.Context, arg sqlc.SetSessionTenantParams) error

	InsertAudit(ctx context.Context, arg sqlc.InsertAuditParams) error
}

// MembersHandler serves /admin/members, /admin/me/password, /admin/tenants and
// /admin/session/tenant (decisions L34–L36).
type MembersHandler struct {
	Store MemberStore
}

// minPasswordLen is the floor for operator-set and self-set passwords.
const minPasswordLen = 10

var validRoles = map[string]bool{"owner": true, "operator": true, "viewer": true}

// errLastOwner is returned when a change would leave a tenant with no owner.
var errLastOwner = errors.New("tenant must keep at least one owner")

type memberOut struct {
	UserID    uuid.UUID `json:"user_id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	Role      string    `json:"role"`
	CreatedAt string    `json:"created_at"`
}

// List handles GET /admin/members. Any role may read the member list of the
// active tenant (viewers see who has access; only owners change it).
func (h *MembersHandler) List(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	rows, err := h.Store.ListTenantMembers(r.Context(), id.TenantID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list members", false)
		return
	}
	out := make([]memberOut, 0, len(rows))
	for _, m := range rows {
		out = append(out, memberOut{
			UserID:    m.UserID,
			Email:     m.Email,
			Name:      m.Name,
			Role:      m.Role,
			CreatedAt: m.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"members": out})
}

type addMemberReq struct {
	Email    string `json:"email"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	Password string `json:"password"`
}

// Add handles POST /admin/members (owner only). There is no email delivery in
// the MVP, so the owner sets an initial password and hands it over out of band
// (L34). If the email already belongs to a user (a member of another tenant),
// that user is attached to this tenant and the password field is ignored.
func (h *MembersHandler) Add(w http.ResponseWriter, r *http.Request) {
	id, ok := h.requireOwner(w, r)
	if !ok {
		return
	}
	var req addMemberReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON body", false)
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	req.Name = strings.TrimSpace(req.Name)
	if _, err := mail.ParseAddress(req.Email); err != nil || req.Email == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "valid email required", false)
		return
	}
	if !validRoles[req.Role] {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "role must be owner, operator or viewer", false)
		return
	}

	user, err := h.Store.GetUserByEmail(r.Context(), req.Email)
	switch {
	case err == nil:
		// Existing user: attach only. Refuse a duplicate membership.
		if _, err := h.Store.GetMembership(r.Context(), sqlc.GetMembershipParams{TenantID: id.TenantID, UserID: user.ID}); err == nil {
			httpx.WriteError(w, http.StatusConflict, "already_member", "user is already a member of this tenant", false)
			return
		}
	case errors.Is(err, pgx.ErrNoRows):
		if len(req.Password) < minPasswordLen {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "password must be at least 10 characters", false)
			return
		}
		hash, herr := bcrypt.GenerateFromPassword([]byte(req.Password), 12)
		if herr != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not hash password", false)
			return
		}
		user, err = h.Store.CreateUser(r.Context(), sqlc.CreateUserParams{
			Email:        req.Email,
			PasswordHash: string(hash),
			Name:         req.Name,
		})
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not create user", false)
			return
		}
	default:
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not look up user", false)
		return
	}

	if err := h.Store.CreateMembership(r.Context(), sqlc.CreateMembershipParams{
		TenantID: id.TenantID,
		UserID:   user.ID,
		Role:     req.Role,
	}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not add member", false)
		return
	}
	h.audit(r.Context(), id, "member.add", user.ID.String(), map[string]string{"email": req.Email, "role": req.Role})
	writeJSON(w, http.StatusCreated, memberOut{
		UserID:    user.ID,
		Email:     user.Email,
		Name:      user.Name,
		Role:      req.Role,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	})
}

type updateMemberReq struct {
	Role string `json:"role"`
}

// UpdateRole handles PATCH /admin/members/{user_id} (owner only). The session
// middleware re-reads the role on every request, so the change takes effect on
// the member's very next call — no session revocation needed.
func (h *MembersHandler) UpdateRole(w http.ResponseWriter, r *http.Request) {
	id, ok := h.requireOwner(w, r)
	if !ok {
		return
	}
	target, ok := h.loadMember(w, r, id.TenantID)
	if !ok {
		return
	}
	var req updateMemberReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || !validRoles[req.Role] {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "role must be owner, operator or viewer", false)
		return
	}
	if req.Role == target.Role {
		writeJSON(w, http.StatusOK, map[string]string{"role": req.Role})
		return
	}
	if !h.guardLastOwner(w, r, id.TenantID, target, req.Role) {
		return
	}
	n, err := h.Store.UpdateMembershipRole(r.Context(), sqlc.UpdateMembershipRoleParams{
		TenantID: id.TenantID,
		UserID:   target.UserID,
		Role:     req.Role,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not update role", false)
		return
	}
	if n == 0 {
		// The member exists (loadMember), so 0 rows means the SQL guard
		// refused: a concurrent change left this as the last owner.
		httpx.WriteError(w, http.StatusConflict, "last_owner", errLastOwner.Error(), false)
		return
	}
	h.audit(r.Context(), id, "member.role", target.UserID.String(), map[string]string{"from": target.Role, "to": req.Role})
	writeJSON(w, http.StatusOK, map[string]string{"role": req.Role})
}

// Remove handles DELETE /admin/members/{user_id} (owner only). It removes the
// membership, not the user: the account may still belong to other tenants.
// Invariant I7 (no delete primitive) governs bot resources, not panel admin.
func (h *MembersHandler) Remove(w http.ResponseWriter, r *http.Request) {
	id, ok := h.requireOwner(w, r)
	if !ok {
		return
	}
	target, ok := h.loadMember(w, r, id.TenantID)
	if !ok {
		return
	}
	if !h.guardLastOwner(w, r, id.TenantID, target, "") {
		return
	}
	n, err := h.Store.DeleteMembership(r.Context(), sqlc.DeleteMembershipParams{
		TenantID: id.TenantID,
		UserID:   target.UserID,
	})
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not remove member", false)
		return
	}
	if n == 0 {
		httpx.WriteError(w, http.StatusConflict, "last_owner", errLastOwner.Error(), false)
		return
	}
	h.audit(r.Context(), id, "member.remove", target.UserID.String(), map[string]string{"role": target.Role})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type changePasswordReq struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// ChangePassword handles POST /admin/me/password. Any role may change their
// own password; the current password is always re-verified.
func (h *MembersHandler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	var req changePasswordReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON body", false)
		return
	}
	if len(req.NewPassword) < minPasswordLen {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "password must be at least 10 characters", false)
		return
	}
	user, err := h.Store.GetUserByID(r.Context(), id.UserID)
	if err != nil {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "user not found", false)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.CurrentPassword)) != nil {
		httpx.WriteError(w, http.StatusForbidden, "wrong_password", "current password is incorrect", false)
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), 12)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not hash password", false)
		return
	}
	if err := h.Store.UpdateUserPassword(r.Context(), sqlc.UpdateUserPasswordParams{ID: id.UserID, PasswordHash: string(hash)}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not update password", false)
		return
	}
	h.audit(r.Context(), id, "user.password_change", id.UserID.String(), nil)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type tenantOut struct {
	TenantID uuid.UUID `json:"tenant_id"`
	Name     string    `json:"name"`
	Slug     string    `json:"slug"`
	Role     string    `json:"role"`
	Active   bool      `json:"active"`
}

// ListTenants handles GET /admin/tenants: every tenant the caller belongs to.
func (h *MembersHandler) ListTenants(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	rows, err := h.Store.ListTenantsForUser(r.Context(), id.UserID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list tenants", false)
		return
	}
	out := make([]tenantOut, 0, len(rows))
	for _, t := range rows {
		out = append(out, tenantOut{TenantID: t.TenantID, Name: t.Name, Slug: t.Slug, Role: t.Role, Active: t.TenantID == id.TenantID})
	}
	writeJSON(w, http.StatusOK, map[string]any{"tenants": out})
}

type switchTenantReq struct {
	TenantID uuid.UUID `json:"tenant_id"`
}

// SwitchTenant handles POST /admin/session/tenant: re-points the current
// session at another tenant the caller is a member of (decision L6).
func (h *MembersHandler) SwitchTenant(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	var req switchTenantReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TenantID == uuid.Nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "tenant_id required", false)
		return
	}
	mem, err := h.Store.GetMembership(r.Context(), sqlc.GetMembershipParams{TenantID: req.TenantID, UserID: id.UserID})
	if err != nil {
		// Same answer for "no such tenant" and "not your tenant".
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "not a member of that tenant", false)
		return
	}
	c, err := r.Cookie("botmother_session")
	if err != nil || c.Value == "" {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}
	if err := h.Store.SetSessionTenant(r.Context(), sqlc.SetSessionTenantParams{ID: c.Value, TenantID: req.TenantID}); err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not switch tenant", false)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tenant_id": req.TenantID, "role": mem.Role})
}

// ---- helpers -------------------------------------------------------------

func (h *MembersHandler) requireOwner(w http.ResponseWriter, r *http.Request) (httpx.Identity, bool) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return id, false
	}
	if !hasRole(id, "owner") {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "only owners can manage members", false)
		return id, false
	}
	return id, true
}

// loadMember resolves {user_id} to a membership in the caller's tenant; a user
// outside the tenant is a 404, never a cross-tenant leak.
func (h *MembersHandler) loadMember(w http.ResponseWriter, r *http.Request, tenantID uuid.UUID) (sqlc.TenantMembership, bool) {
	uid, err := uuid.Parse(r.PathValue("user_id"))
	if err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid user id", false)
		return sqlc.TenantMembership{}, false
	}
	m, err := h.Store.GetMembership(r.Context(), sqlc.GetMembershipParams{TenantID: tenantID, UserID: uid})
	if err != nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "member not found", false)
		return sqlc.TenantMembership{}, false
	}
	return m, true
}

// guardLastOwner writes the error response and returns false when the change
// must be refused.
func (h *MembersHandler) guardLastOwner(w http.ResponseWriter, r *http.Request, tenantID uuid.UUID, target sqlc.TenantMembership, newRole string) bool {
	err := h.ensureNotLastOwner(r.Context(), tenantID, target, newRole)
	switch {
	case err == nil:
		return true
	case errors.Is(err, errLastOwner):
		httpx.WriteError(w, http.StatusConflict, "last_owner", errLastOwner.Error(), false)
	default:
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not check owners", false)
	}
	return false
}

// ensureNotLastOwner returns errLastOwner when applying newRole to target
// would leave the tenant with zero owners. newRole == "" means the membership
// is being removed.
//
// This is the friendly pre-check that yields a clear 409 without a write. The
// authoritative guard is in SQL (UpdateMembershipRole / DeleteMembership lock
// the tenant's owner rows), which closes the race where two owners demote each
// other concurrently and both pass this count.
func (h *MembersHandler) ensureNotLastOwner(ctx context.Context, tenantID uuid.UUID, target sqlc.TenantMembership, newRole string) error {
	if target.Role != "owner" || newRole == "owner" {
		return nil // not losing an owner
	}
	n, err := h.Store.CountTenantOwners(ctx, tenantID)
	if err != nil {
		return err
	}
	if n <= 1 {
		return errLastOwner
	}
	return nil
}

func (h *MembersHandler) audit(ctx context.Context, id httpx.Identity, action, target string, request any) {
	var reqJSON []byte
	if request != nil {
		reqJSON, _ = json.Marshal(request)
	}
	_ = h.Store.InsertAudit(ctx, sqlc.InsertAuditParams{
		TenantID:    id.TenantID,
		ActorUserID: uuidToPg(id.UserID),
		Action:      action,
		Target:      target,
		Request:     reqJSON,
	})
}
