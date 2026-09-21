package httpx

import (
	"context"

	"github.com/google/uuid"
)

type ctxKey int

const (
	ctxKeyUser ctxKey = iota
	ctxKeyTenant
	ctxKeyRole
	ctxKeyCorrelation
)

// Identity is the authenticated principal attached to a request by the session
// middleware.
type Identity struct {
	UserID   uuid.UUID
	TenantID uuid.UUID
	Role     string
}

func withIdentity(ctx context.Context, id Identity) context.Context {
	ctx = context.WithValue(ctx, ctxKeyUser, id.UserID)
	ctx = context.WithValue(ctx, ctxKeyTenant, id.TenantID)
	ctx = context.WithValue(ctx, ctxKeyRole, id.Role)
	return ctx
}

// ContextWithIdentity attaches an identity to ctx. Exported for handlers/tests
// that need to inject an identity outside the session middleware.
func ContextWithIdentity(ctx context.Context, id Identity) context.Context {
	return withIdentity(ctx, id)
}

// IdentityFrom returns the authenticated identity, ok=false when absent.
func IdentityFrom(ctx context.Context) (Identity, bool) {
	uid, ok := ctx.Value(ctxKeyUser).(uuid.UUID)
	if !ok {
		return Identity{}, false
	}
	tid, _ := ctx.Value(ctxKeyTenant).(uuid.UUID)
	role, _ := ctx.Value(ctxKeyRole).(string)
	return Identity{UserID: uid, TenantID: tid, Role: role}, true
}

func withCorrelationID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, ctxKeyCorrelation, id)
}

// CorrelationID returns the per-request correlation id, "" when absent.
func CorrelationID(ctx context.Context) string {
	s, _ := ctx.Value(ctxKeyCorrelation).(string)
	return s
}
