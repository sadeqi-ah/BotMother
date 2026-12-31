package admin

import (
	"context"
	"encoding/json"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/cache"
	"github.com/sadeqi-ah/botmother/panel/internal/crypto"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// cryptoDecrypt is a seam so tests can open secrets without real keys.
var cryptoDecrypt = crypto.Decrypt

// errNoRows is the sentinel fake stores return for a missing row; loadBot maps
// it (and pgx.ErrNoRows) to 404.
var errNoRows = pgx.ErrNoRows

// BotService is the store surface the bot lifecycle handlers need. Every method
// is tenant-scoped or takes a bot already verified in-tenant (brief §5).
type BotService interface {
	CreateBot(ctx context.Context, arg sqlc.CreateBotParams) (sqlc.Bot, error)
	GetBot(ctx context.Context, arg sqlc.GetBotParams) (sqlc.Bot, error)
	UpdateBotStatus(ctx context.Context, arg sqlc.UpdateBotStatusParams) (sqlc.Bot, error)
	UpdateBotProfile(ctx context.Context, arg sqlc.UpdateBotProfileParams) (sqlc.Bot, error)
	UpdateBotBaseURL(ctx context.Context, arg sqlc.UpdateBotBaseURLParams) (sqlc.Bot, error)
	RotateBotSecret(ctx context.Context, arg sqlc.RotateBotSecretParams) error

	InsertSchema(ctx context.Context, arg sqlc.InsertSchemaParams) (sqlc.BotSchema, error)
	ListSchemas(ctx context.Context, botID uuid.UUID) ([]sqlc.ListSchemasRow, error)
	GetSchema(ctx context.Context, arg sqlc.GetSchemaParams) (sqlc.BotSchema, error)
	GetActiveSchema(ctx context.Context, botID uuid.UUID) (sqlc.BotSchema, error)
	MarkDryRunOK(ctx context.Context, arg sqlc.MarkDryRunOKParams) error
	DeactivateSchemas(ctx context.Context, botID uuid.UUID) error
	DeleteStagedSchemas(ctx context.Context, botID uuid.UUID) error
	ActivateSchema(ctx context.Context, arg sqlc.ActivateSchemaParams) error
	DeleteBot(ctx context.Context, arg sqlc.DeleteBotParams) error

	ListEvents(ctx context.Context, arg sqlc.ListEventsParams) ([]sqlc.Event, error)
	ListRollups(ctx context.Context, arg sqlc.ListRollupsParams) ([]sqlc.ListRollupsRow, error)

	GetBotByID(ctx context.Context, id uuid.UUID) (sqlc.Bot, error)

	ListBotsForFleet(ctx context.Context, tenantID uuid.UUID) ([]sqlc.ListBotsForFleetRow, error)
	ListHeartbeatsForTenant(ctx context.Context, tenantID uuid.UUID) ([]sqlc.ListHeartbeatsForTenantRow, error)

	InsertAudit(ctx context.Context, arg sqlc.InsertAuditParams) error
	ListAudit(ctx context.Context, arg sqlc.ListAuditParams) ([]sqlc.AuditLog, error)
	ListAuditForBot(ctx context.Context, arg sqlc.ListAuditForBotParams) ([]sqlc.AuditLog, error)

	ListSavedAudiences(ctx context.Context, botID uuid.UUID) ([]sqlc.SavedAudience, error)
	CreateSavedAudience(ctx context.Context, arg sqlc.CreateSavedAudienceParams) (sqlc.SavedAudience, error)
	DeleteSavedAudience(ctx context.Context, arg sqlc.DeleteSavedAudienceParams) (string, error)

	GetBotSettings(ctx context.Context, botID uuid.UUID) (sqlc.BotSetting, error)
	UpsertBotSettings(ctx context.Context, arg sqlc.UpsertBotSettingsParams) (sqlc.BotSetting, error)
}

// LifecycleHandler serves bot registration, schema, dry-run, status, and audit.
type LifecycleHandler struct {
	Store        BotService
	EncKeys      map[string][]byte
	ActiveEncKey string
	// NewClient builds a signed bot client from a base URL, bot id, and the
	// decrypted secret. Injected so tests can stub outbound calls.
	NewClient func(baseURL, botID string, secret []byte) BotCaller
	Cache     cache.Cacher
}

// BotCaller is the outbound-call surface the handlers use (satisfied by
// *botclient.Client). Kept as an interface so tests can stub the bot.
type BotCaller interface {
	Health(ctx context.Context) (*CallResponse, error)
	FetchSchema(ctx context.Context) (*CallResponse, error)
	FetchResource(ctx context.Context, pathWithQuery string) (*CallResponse, error)
	CallWrite(ctx context.Context, method, pathWithQuery string, body []byte, idemKey string) (*CallResponse, error)
	OpenFile(ctx context.Context, path string) (*botclient.Stream, error)
}

// CallResponse mirrors botclient.Response without importing it into the
// interface signature (the adapter in main.go bridges the two).
type CallResponse struct {
	Status int
	Body   []byte
}

// decryptSecret opens a bot's stored secret with the configured keys.
func (h *LifecycleHandler) decryptSecret(bot sqlc.Bot) ([]byte, error) {
	return cryptoDecrypt(h.EncKeys, bot.EncKeyID, bot.HmacSecretEnc)
}

// ---- helpers -------------------------------------------------------------

// hasRole reports whether the identity holds one of the roles.
func hasRole(id httpx.Identity, roles ...string) bool {
	for _, want := range roles {
		if id.Role == want {
			return true
		}
	}
	return false
}

// audit writes an audit row, swallowing its error into the logger path (never
// blocks the main operation). bot may be uuid.Nil.
func (h *LifecycleHandler) audit(ctx context.Context, tenantID, botID, actor uuid.UUID, action, target string, request, result any) {
	var reqJSON, resJSON []byte
	if request != nil {
		reqJSON, _ = json.Marshal(request)
	}
	if result != nil {
		resJSON, _ = json.Marshal(result)
	}
	_ = h.Store.InsertAudit(ctx, sqlc.InsertAuditParams{
		TenantID:    tenantID,
		BotID:       uuidToPg(botID),
		ActorUserID: uuidToPg(actor),
		Action:      action,
		Target:      target,
		Request:     reqJSON,
		Result:      resJSON,
	})
}

func uuidToPg(id uuid.UUID) pgtype.UUID {
	if id == uuid.Nil {
		return pgtype.UUID{}
	}
	return pgtype.UUID{Bytes: id, Valid: true}
}
