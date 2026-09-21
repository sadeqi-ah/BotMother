package store

import (
	"context"
	"fmt"

	"golang.org/x/crypto/bcrypt"

	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// BootstrapAdmin creates the first tenant + owner user when the database has no
// users yet (gap A: there is no signup path). Idempotent — a no-op once any
// user exists. Returns true when it created the admin.
func (s *Store) BootstrapAdmin(ctx context.Context, email, password string) (bool, error) {
	if email == "" || password == "" {
		return false, nil
	}
	n, err := s.Q.CountUsers(ctx)
	if err != nil {
		return false, fmt.Errorf("count users: %w", err)
	}
	if n > 0 {
		return false, nil
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	if err != nil {
		return false, fmt.Errorf("hash password: %w", err)
	}

	tenant, err := s.Q.CreateTenant(ctx, sqlc.CreateTenantParams{Name: "Default", Slug: "default"})
	if err != nil {
		return false, fmt.Errorf("create tenant: %w", err)
	}
	user, err := s.Q.CreateUser(ctx, sqlc.CreateUserParams{
		Email:        email,
		PasswordHash: string(hash),
		Name:         "Admin",
	})
	if err != nil {
		return false, fmt.Errorf("create user: %w", err)
	}
	if err := s.Q.CreateMembership(ctx, sqlc.CreateMembershipParams{
		TenantID: tenant.ID,
		UserID:   user.ID,
		Role:     "owner",
	}); err != nil {
		return false, fmt.Errorf("create membership: %w", err)
	}
	return true, nil
}
