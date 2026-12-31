package admin

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// ---- fakes ---------------------------------------------------------------

// fakeBotStore is an in-memory BotService.
type fakeBotStore struct {
	bots       map[uuid.UUID]sqlc.Bot
	schemas    map[uuid.UUID]sqlc.BotSchema
	settings   map[uuid.UUID]sqlc.BotSetting
	audits     []sqlc.InsertAuditParams
	events     []sqlc.Event
	heartbeats []sqlc.ListHeartbeatsForTenantRow
	audiences  []sqlc.SavedAudience
}

func (f *fakeBotStore) ListSavedAudiences(_ context.Context, botID uuid.UUID) ([]sqlc.SavedAudience, error) {
	var out []sqlc.SavedAudience
	for _, a := range f.audiences {
		if a.BotID == botID {
			out = append(out, a)
		}
	}
	return out, nil
}
func (f *fakeBotStore) CreateSavedAudience(_ context.Context, arg sqlc.CreateSavedAudienceParams) (sqlc.SavedAudience, error) {
	for _, a := range f.audiences {
		if a.BotID == arg.BotID && strings.EqualFold(a.Name, arg.Name) {
			return sqlc.SavedAudience{}, errNoRows
		}
	}
	a := sqlc.SavedAudience{ID: uuid.New(), BotID: arg.BotID, Name: arg.Name, Conditions: arg.Conditions}
	f.audiences = append(f.audiences, a)
	return a, nil
}
func (f *fakeBotStore) DeleteSavedAudience(_ context.Context, arg sqlc.DeleteSavedAudienceParams) (string, error) {
	for i, a := range f.audiences {
		if a.ID == arg.ID && a.BotID == arg.BotID {
			f.audiences = append(f.audiences[:i], f.audiences[i+1:]...)
			return a.Name, nil
		}
	}
	return "", errNoRows
}

func newFakeBotStore() *fakeBotStore {
	return &fakeBotStore{
		bots:     map[uuid.UUID]sqlc.Bot{},
		schemas:  map[uuid.UUID]sqlc.BotSchema{},
		settings: map[uuid.UUID]sqlc.BotSetting{},
	}
}

func (f *fakeBotStore) CreateBot(_ context.Context, arg sqlc.CreateBotParams) (sqlc.Bot, error) {
	b := sqlc.Bot{
		ID: uuid.New(), TenantID: arg.TenantID, Name: arg.Name, Status: "pending",
		BaseUrl: arg.BaseUrl, SchemaSource: arg.SchemaSource,
		HmacSecretEnc: arg.HmacSecretEnc, EncKeyID: arg.EncKeyID,
	}
	f.bots[b.ID] = b
	return b, nil
}
func (f *fakeBotStore) GetBot(_ context.Context, arg sqlc.GetBotParams) (sqlc.Bot, error) {
	b, ok := f.bots[arg.ID]
	if !ok || b.TenantID != arg.TenantID {
		return sqlc.Bot{}, errNoRows
	}
	return b, nil
}
func (f *fakeBotStore) UpdateBotStatus(_ context.Context, arg sqlc.UpdateBotStatusParams) (sqlc.Bot, error) {
	b := f.bots[arg.ID]
	b.Status = arg.Status
	f.bots[arg.ID] = b
	return b, nil
}
func (f *fakeBotStore) UpdateBotProfile(_ context.Context, arg sqlc.UpdateBotProfileParams) (sqlc.Bot, error) {
	b := f.bots[arg.ID]
	b.Name = arg.Name
	b.Icon = arg.Icon
	f.bots[arg.ID] = b
	return b, nil
}
func (f *fakeBotStore) UpdateBotBaseURL(_ context.Context, arg sqlc.UpdateBotBaseURLParams) (sqlc.Bot, error) {
	b := f.bots[arg.ID]
	b.BaseUrl = arg.BaseUrl
	f.bots[arg.ID] = b
	return b, nil
}
func (f *fakeBotStore) RotateBotSecret(_ context.Context, arg sqlc.RotateBotSecretParams) error {
	b := f.bots[arg.ID]
	b.HmacSecretEnc = arg.HmacSecretEnc
	f.bots[arg.ID] = b
	return nil
}
func (f *fakeBotStore) InsertSchema(_ context.Context, arg sqlc.InsertSchemaParams) (sqlc.BotSchema, error) {
	s := sqlc.BotSchema{
		ID: uuid.New(), BotID: arg.BotID, SchemaVersion: arg.SchemaVersion,
		SchemaHash: arg.SchemaHash, Document: arg.Document, Source: arg.Source,
		ValidationErrors: arg.ValidationErrors,
	}
	f.schemas[s.ID] = s
	return s, nil
}
func (f *fakeBotStore) ListSchemas(_ context.Context, botID uuid.UUID) ([]sqlc.ListSchemasRow, error) {
	var out []sqlc.ListSchemasRow
	for _, s := range f.schemas {
		if s.BotID == botID {
			out = append(out, sqlc.ListSchemasRow{
				ID: s.ID, BotID: s.BotID, SchemaVersion: s.SchemaVersion, SchemaHash: s.SchemaHash,
				Source: s.Source, IsActive: s.IsActive, DryRunOk: s.DryRunOk, ValidationErrors: s.ValidationErrors,
			})
		}
	}
	return out, nil
}
func (f *fakeBotStore) DeleteStagedSchemas(_ context.Context, botID uuid.UUID) error {
	for id, s := range f.schemas {
		if s.BotID == botID && !s.IsActive {
			delete(f.schemas, id)
		}
	}
	return nil
}
func (f *fakeBotStore) GetSchema(_ context.Context, arg sqlc.GetSchemaParams) (sqlc.BotSchema, error) {
	s, ok := f.schemas[arg.ID]
	if !ok || s.BotID != arg.BotID {
		return sqlc.BotSchema{}, errNoRows
	}
	return s, nil
}
func (f *fakeBotStore) GetActiveSchema(_ context.Context, botID uuid.UUID) (sqlc.BotSchema, error) {
	for _, s := range f.schemas {
		if s.BotID == botID && s.IsActive {
			return s, nil
		}
	}
	return sqlc.BotSchema{}, errNoRows
}
func (f *fakeBotStore) MarkDryRunOK(_ context.Context, arg sqlc.MarkDryRunOKParams) error {
	s := f.schemas[arg.ID]
	s.DryRunOk = true
	f.schemas[arg.ID] = s
	return nil
}
func (f *fakeBotStore) DeactivateSchemas(_ context.Context, botID uuid.UUID) error {
	for id, s := range f.schemas {
		if s.BotID == botID {
			s.IsActive = false
			f.schemas[id] = s
		}
	}
	return nil
}
func (f *fakeBotStore) ActivateSchema(_ context.Context, arg sqlc.ActivateSchemaParams) error {
	s := f.schemas[arg.ID]
	s.IsActive = true
	f.schemas[arg.ID] = s
	return nil
}
func (f *fakeBotStore) DeleteBot(_ context.Context, arg sqlc.DeleteBotParams) error {
	b, ok := f.bots[arg.ID]
	if !ok || b.TenantID != arg.TenantID {
		return errNoRows
	}
	delete(f.bots, arg.ID)
	for id, s := range f.schemas {
		if s.BotID == arg.ID {
			delete(f.schemas, id)
		}
	}
	return nil
}
func (f *fakeBotStore) InsertAudit(_ context.Context, arg sqlc.InsertAuditParams) error {
	f.audits = append(f.audits, arg)
	return nil
}
func (f *fakeBotStore) ListAudit(_ context.Context, arg sqlc.ListAuditParams) ([]sqlc.AuditLog, error) {
	var out []sqlc.AuditLog
	for _, a := range f.audits {
		if a.TenantID == arg.TenantID {
			out = append(out, sqlc.AuditLog{
				ID: uuid.New(), TenantID: a.TenantID, BotID: a.BotID,
				ActorUserID: a.ActorUserID, Action: a.Action, Target: a.Target,
				Request: a.Request, Result: a.Result,
			})
		}
	}
	return out, nil
}
func (f *fakeBotStore) ListAuditForBot(_ context.Context, arg sqlc.ListAuditForBotParams) ([]sqlc.AuditLog, error) {
	var out []sqlc.AuditLog
	for _, a := range f.audits {
		if a.TenantID == arg.TenantID && a.BotID == arg.BotID {
			out = append(out, sqlc.AuditLog{
				ID: uuid.New(), TenantID: a.TenantID, BotID: a.BotID,
				ActorUserID: a.ActorUserID, Action: a.Action, Target: a.Target,
				Request: a.Request, Result: a.Result,
			})
		}
	}
	return out, nil
}
func (f *fakeBotStore) GetBotSettings(_ context.Context, botID uuid.UUID) (sqlc.BotSetting, error) {
	s, ok := f.settings[botID]
	if !ok {
		return sqlc.BotSetting{}, errNoRows
	}
	return s, nil
}
func (f *fakeBotStore) UpsertBotSettings(_ context.Context, arg sqlc.UpsertBotSettingsParams) (sqlc.BotSetting, error) {
	s, ok := f.settings[arg.BotID]
	if !ok {
		s = sqlc.BotSetting{BotID: arg.BotID, ConfigVersion: 1}
	} else {
		s.ConfigVersion++
	}
	s.Values = arg.Values
	if f.settings == nil {
		f.settings = map[uuid.UUID]sqlc.BotSetting{}
	}
	f.settings[arg.BotID] = s
	return s, nil
}
func (f *fakeBotStore) GetBotByID(_ context.Context, id uuid.UUID) (sqlc.Bot, error) {
	b, ok := f.bots[id]
	if !ok {
		return sqlc.Bot{}, errNoRows
	}
	return b, nil
}
func (f *fakeBotStore) ListEvents(_ context.Context, arg sqlc.ListEventsParams) ([]sqlc.Event, error) {
	var out []sqlc.Event
	for _, e := range f.events {
		if e.BotID == arg.BotID {
			out = append(out, e)
		}
	}
	return out, nil
}
func (f *fakeBotStore) ListRollups(_ context.Context, _ sqlc.ListRollupsParams) ([]sqlc.ListRollupsRow, error) {
	return nil, nil
}
func (f *fakeBotStore) ListBotsForFleet(_ context.Context, tenantID uuid.UUID) ([]sqlc.ListBotsForFleetRow, error) {
	var out []sqlc.ListBotsForFleetRow
	for _, b := range f.bots {
		if b.TenantID == tenantID {
			out = append(out, sqlc.ListBotsForFleetRow{
				ID: b.ID, Name: b.Name, Status: b.Status, BaseUrl: b.BaseUrl, LastSeenAt: b.LastSeenAt,
			})
		}
	}
	return out, nil
}
func (f *fakeBotStore) ListHeartbeatsForTenant(_ context.Context, _ uuid.UUID) ([]sqlc.ListHeartbeatsForTenantRow, error) {
	return f.heartbeats, nil
}

// stubBot is a stubbed BotCaller returning canned responses.
type stubBot struct {
	health   *CallResponse
	schema   *CallResponse
	resource *CallResponse
	err      error
}

func (s stubBot) Health(context.Context) (*CallResponse, error) { return s.health, s.err }
func (s stubBot) FetchSchema(context.Context) (*CallResponse, error) {
	return s.schema, s.err
}
func (s stubBot) FetchResource(context.Context, string) (*CallResponse, error) {
	return s.resource, s.err
}
func (s stubBot) CallWrite(context.Context, string, string, []byte, string) (*CallResponse, error) {
	return s.resource, s.err
}

// ---- harness -------------------------------------------------------------

func newHarness(t *testing.T, bot BotCaller) (*LifecycleHandler, *fakeBotStore, httpx.Identity) {
	t.Helper()
	// Replace real decryption with identity passthrough so we don't need real keys.
	orig := cryptoDecrypt
	cryptoDecrypt = func(_ map[string][]byte, _ string, ct []byte) ([]byte, error) { return ct, nil }
	t.Cleanup(func() { cryptoDecrypt = orig })

	store := newFakeBotStore()
	h := &LifecycleHandler{
		Store:        store,
		EncKeys:      map[string][]byte{"1": bytes.Repeat([]byte("A"), 32)},
		ActiveEncKey: "1",
		NewClient:    func(string, string, []byte) BotCaller { return bot },
	}
	id := httpx.Identity{UserID: uuid.New(), TenantID: uuid.New(), Role: "owner"}
	return h, store, id
}

func do(h http.HandlerFunc, id httpx.Identity, method, target string, body any, vars map[string]string) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, target, &buf)
	for k, v := range vars {
		req.SetPathValue(k, v)
	}
	req = req.WithContext(httpx.ContextWithIdentity(req.Context(), id))
	rr := httptest.NewRecorder()
	h(rr, req)
	return rr
}

func fakebotSchema(t *testing.T) []byte {
	t.Helper()
	p := filepath.Join("..", "..", "..", "..", "fakebot", "internal", "server", "schema.json")
	data, err := os.ReadFile(p)
	if err != nil {
		t.Fatalf("read fakebot schema: %v", err)
	}
	return data
}

// ---- tests ---------------------------------------------------------------

func TestRegisterMintsSecretOnce(t *testing.T) {
	h, store, id := newHarness(t, stubBot{})
	rr := do(h.Register, id, "POST", "/admin/bots",
		registerReq{Name: "b", BaseURL: "http://x", SchemaSource: "remote"}, nil)
	if rr.Code != 200 {
		t.Fatalf("code=%d body=%s", rr.Code, rr.Body)
	}
	var resp registerResp
	_ = json.Unmarshal(rr.Body.Bytes(), &resp)
	if resp.Secret == "" {
		t.Error("secret must be returned once")
	}
	if len(store.bots) != 1 {
		t.Errorf("bots=%d, want 1", len(store.bots))
	}
	if resp.Status != "pending" {
		t.Errorf("status=%q, want pending", resp.Status)
	}
}

func TestFullLifecycle(t *testing.T) {
	// downloads uses rows_path "data.items"; products uses "items". One canned
	// body satisfies both so every resource probe sees an array.
	rowsBody := []byte(`{"data":{"items":[{"id":1},{"id":2}]},"items":[{"id":1}]}`)
	bot := stubBot{
		health:   &CallResponse{Status: 200, Body: []byte(`{"status":"ok"}`)},
		schema:   &CallResponse{Status: 200, Body: fakebotSchema(t)},
		resource: &CallResponse{Status: 200, Body: rowsBody},
	}
	h, store, id := newHarness(t, bot)

	// register
	rr := do(h.Register, id, "POST", "/admin/bots",
		registerReq{Name: "b", BaseURL: "http://x", SchemaSource: "remote"}, nil)
	var reg registerResp
	_ = json.Unmarshal(rr.Body.Bytes(), &reg)
	botID := reg.ID.String()

	// test-connection
	rr = do(h.TestConnection, id, "POST", "/admin/bots/x/test-connection", nil, map[string]string{"id": botID})
	if rr.Code != 200 {
		t.Fatalf("test-connection code=%d", rr.Code)
	}

	// stage (fetch remote)
	rr = do(h.Stage, id, "POST", "/admin/bots/x/schema", stageReq{}, map[string]string{"id": botID})
	if rr.Code != 200 {
		t.Fatalf("stage code=%d body=%s", rr.Code, rr.Body)
	}
	var st stageResp
	_ = json.Unmarshal(rr.Body.Bytes(), &st)
	if !st.Valid {
		t.Fatalf("fakebot schema must be structurally valid, got %+v", st.Validation.Errors)
	}
	schemaID := st.SchemaID.String()

	// activation must be REFUSED before dry-run
	rr = do(h.Activate, id, "POST", "/a", nil, map[string]string{"id": botID, "schema_id": schemaID})
	if rr.Code != http.StatusConflict {
		t.Fatalf("activate before dry-run: code=%d, want 409", rr.Code)
	}

	// dry-run
	rr = do(h.DryRun, id, "POST", "/d", nil, map[string]string{"id": botID, "schema_id": schemaID})
	if rr.Code != 200 {
		t.Fatalf("dry-run code=%d body=%s", rr.Code, rr.Body)
	}
	var dr dryRunResp
	_ = json.Unmarshal(rr.Body.Bytes(), &dr)
	if !dr.OK {
		t.Fatalf("dry-run not ok: %+v", dr.Resources)
	}
	if !store.schemas[st.SchemaID].DryRunOk {
		t.Error("schema must be marked dry_run_ok")
	}

	// now activation succeeds
	rr = do(h.Activate, id, "POST", "/a", nil, map[string]string{"id": botID, "schema_id": schemaID})
	if rr.Code != 200 {
		t.Fatalf("activate code=%d body=%s", rr.Code, rr.Body)
	}
	if store.bots[reg.ID].Status != "active" {
		t.Errorf("bot status=%q, want active", store.bots[reg.ID].Status)
	}
	if !store.schemas[st.SchemaID].IsActive {
		t.Error("schema must be active")
	}
}

func TestStatusTransitionGuard(t *testing.T) {
	h, store, id := newHarness(t, stubBot{})
	b := sqlc.Bot{ID: uuid.New(), TenantID: id.TenantID, Status: "pending"}
	store.bots[b.ID] = b

	// pending -> paused is not allowed (paused only from active).
	rr := do(h.SetStatus, id, "POST", "/s", statusReq{Status: "paused"}, map[string]string{"id": b.ID.String()})
	if rr.Code != http.StatusConflict {
		t.Fatalf("pending->paused: code=%d, want 409", rr.Code)
	}

	// pending -> archived is allowed.
	rr = do(h.SetStatus, id, "POST", "/s", statusReq{Status: "archived"}, map[string]string{"id": b.ID.String()})
	if rr.Code != 200 {
		t.Fatalf("pending->archived: code=%d body=%s", rr.Code, rr.Body)
	}
}

func TestDryRunFailsOnNonArrayRows(t *testing.T) {
	bot := stubBot{
		schema:   &CallResponse{Status: 200, Body: fakebotSchema(t)},
		resource: &CallResponse{Status: 200, Body: []byte(`{"data":{"items":{"not":"an array"}}}`)},
	}
	h, _, id := newHarness(t, bot)
	rr := do(h.Register, id, "POST", "/admin/bots",
		registerReq{Name: "b", BaseURL: "http://x", SchemaSource: "remote"}, nil)
	var reg registerResp
	_ = json.Unmarshal(rr.Body.Bytes(), &reg)
	rr = do(h.Stage, id, "POST", "/s", stageReq{}, map[string]string{"id": reg.ID.String()})
	var st stageResp
	_ = json.Unmarshal(rr.Body.Bytes(), &st)

	rr = do(h.DryRun, id, "POST", "/d", nil,
		map[string]string{"id": reg.ID.String(), "schema_id": st.SchemaID.String()})
	var dr dryRunResp
	_ = json.Unmarshal(rr.Body.Bytes(), &dr)
	if dr.OK {
		t.Error("dry-run must fail when rows_path is not an array")
	}
}

func TestNonOwnerForbidden(t *testing.T) {
	h, _, id := newHarness(t, stubBot{})
	id.Role = "viewer"
	rr := do(h.Register, id, "POST", "/admin/bots",
		registerReq{Name: "b", BaseURL: "http://x", SchemaSource: "remote"}, nil)
	if rr.Code != http.StatusForbidden {
		t.Errorf("viewer register: code=%d, want 403", rr.Code)
	}
}

func TestDeleteBot(t *testing.T) {
	h, store, id := newHarness(t, stubBot{})
	b := sqlc.Bot{ID: uuid.New(), TenantID: id.TenantID, Status: "active"}
	store.bots[b.ID] = b
	store.schemas[uuid.New()] = sqlc.BotSchema{ID: uuid.New(), BotID: b.ID, IsActive: true}

	// viewer may not delete
	viewer := id
	viewer.Role = "viewer"
	rr := do(h.Delete, viewer, "DELETE", "/admin/bots/x", nil, map[string]string{"id": b.ID.String()})
	if rr.Code != http.StatusForbidden {
		t.Fatalf("viewer delete: code=%d, want 403", rr.Code)
	}

	// cross-tenant delete is a 404 (loadBot scopes by tenant)
	other := httpx.Identity{UserID: uuid.New(), TenantID: uuid.New(), Role: "owner"}
	rr = do(h.Delete, other, "DELETE", "/admin/bots/x", nil, map[string]string{"id": b.ID.String()})
	if rr.Code != http.StatusNotFound {
		t.Fatalf("cross-tenant delete: code=%d, want 404", rr.Code)
	}
	if _, gone := store.bots[b.ID]; gone == false {
		t.Fatal("bot must survive a cross-tenant delete attempt")
	}

	// owner deletes: 204 and bot + its schemas are gone
	rr = do(h.Delete, id, "DELETE", "/admin/bots/x", nil, map[string]string{"id": b.ID.String()})
	if rr.Code != http.StatusNoContent {
		t.Fatalf("owner delete: code=%d body=%s, want 204", rr.Code, rr.Body)
	}
	if _, ok := store.bots[b.ID]; ok {
		t.Error("bot must be removed after delete")
	}
	for _, s := range store.schemas {
		if s.BotID == b.ID {
			t.Error("bot schemas must be removed after delete")
		}
	}
}

func (stubBot) OpenFile(context.Context, string) (*botclient.Stream, error) { return nil, nil }

func TestTestConnectionSaysWhyItFailed(t *testing.T) {
	for _, tc := range []struct {
		name  string
		bot   stubBot
		reach bool
		want  string // in "error"
	}{
		{"ok", stubBot{health: &CallResponse{Status: 200, Body: []byte(`{"status":"ok"}`)}}, true, ""},
		{"wrong secret", stubBot{health: &CallResponse{Status: 401, Body: []byte(`{"error":{"message":"bad signature"}}`)}}, false, "bad signature"},
		{"HTML from a proxy", stubBot{health: &CallResponse{Status: 502, Body: []byte(`<h1>Bad gateway</h1>`)}}, false, "status 502"},
		{"empty body", stubBot{health: &CallResponse{Status: 404}}, false, "status 404"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h, _, id := newHarness(t, tc.bot)
			var reg registerResp
			rr := do(h.Register, id, "POST", "/admin/bots",
				registerReq{Name: "b", BaseURL: "http://x", SchemaSource: "remote"}, nil)
			_ = json.Unmarshal(rr.Body.Bytes(), &reg)

			rr = do(h.TestConnection, id, "POST", "/t", nil, map[string]string{"id": reg.ID.String()})
			var got struct {
				Reachable bool   `json:"reachable"`
				Error     string `json:"error"`
			}
			if err := json.Unmarshal(rr.Body.Bytes(), &got); err != nil {
				t.Fatalf("body %q: %v", rr.Body, err)
			}
			if got.Reachable != tc.reach || !strings.Contains(got.Error, tc.want) || (tc.want == "") != (got.Error == "") {
				t.Errorf("got %+v", got)
			}
		})
	}
}
