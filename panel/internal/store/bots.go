package store

import (
	"context"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/api/admin"
)

// ListBotsForTenant returns the bots owned by tenantID. The bots table lands in
// M2; until then this returns an empty slice so the list page renders. The
// tenant_id parameter is kept in the signature now so the isolation contract
// (brief §5) is established from the start.
//
// ponytail: returns empty until M2 adds the bots table + sqlc query. Replace
// the body with a real tenant-scoped SELECT when M2 lands.
func (s *Store) ListBotsForTenant(_ context.Context, _ uuid.UUID) ([]admin.BotSummary, error) {
	return []admin.BotSummary{}, nil
}
