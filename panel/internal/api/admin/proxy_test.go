package admin

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

type fakeCache struct {
	mu     sync.Mutex
	store  map[string][]byte
	gens   map[uuid.UUID]int64
	errGet error
	errSet error
}

func newFakeCache() *fakeCache {
	return &fakeCache{store: make(map[string][]byte), gens: make(map[uuid.UUID]int64)}
}

func (c *fakeCache) Get(_ context.Context, key string) ([]byte, bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.errGet != nil {
		return nil, false, c.errGet
	}
	val, ok := c.store[key]
	if !ok {
		return nil, false, nil
	}
	return val, true, nil
}

func (c *fakeCache) Set(_ context.Context, key string, val []byte, _ time.Duration) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.errSet != nil {
		return c.errSet
	}
	c.store[key] = val
	return nil
}

func (c *fakeCache) Close() error { return nil }

func (c *fakeCache) Generation(_ context.Context, botID uuid.UUID) (int64, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.gens[botID], nil
}

func (c *fakeCache) BumpGeneration(_ context.Context, botID uuid.UUID) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.gens[botID]++
	return nil
}

type stubCaller struct {
	lastIdem   string
	lastPath   string
	lastMethod string
	lastBody   []byte
	resp       *CallResponse
	file       *botclient.Stream
	err        error
}

func (s *stubCaller) OpenFile(_ context.Context, path string) (*botclient.Stream, error) {
	s.lastPath = path
	return s.file, s.err
}

func (s *stubCaller) Health(_ context.Context) (*CallResponse, error) {
	return s.resp, s.err
}
func (s *stubCaller) FetchSchema(_ context.Context) (*CallResponse, error) {
	return s.resp, s.err
}
func (s *stubCaller) FetchResource(_ context.Context, pathWithQuery string) (*CallResponse, error) {
	s.lastPath = pathWithQuery
	return s.resp, s.err
}
func (s *stubCaller) CallWrite(_ context.Context, method, pathWithQuery string, body []byte, idemKey string) (*CallResponse, error) {
	s.lastIdem = idemKey
	s.lastMethod = method
	s.lastPath = pathWithQuery
	s.lastBody = body
	return s.resp, s.err
}

func setupProxyTest(t *testing.T, botStatus string) (*LifecycleHandler, *fakeBotStore, *stubCaller, *fakeCache, sqlc.Bot, httpx.Identity) {
	t.Helper()
	tenantID := uuid.New()
	userID := uuid.New()
	id := httpx.Identity{UserID: userID, TenantID: tenantID, Role: "operator"}

	st := newFakeBotStore()
	caller := &stubCaller{
		resp: &CallResponse{Status: http.StatusOK, Body: []byte(`{"data":{"items":[{"id":"job_1"}]},"next_cursor":"cur_2"}`)},
	}
	fc := newFakeCache()

	keyMap := map[string][]byte{"1": []byte("01234567890123456789012345678901")}
	h := &LifecycleHandler{
		Store:        st,
		EncKeys:      keyMap,
		ActiveEncKey: "1",
		NewClient: func(baseURL, botID string, secret []byte) BotCaller {
			return caller
		},
		Cache: fc,
	}

	bot, err := st.CreateBot(context.Background(), sqlc.CreateBotParams{
		TenantID:      tenantID,
		Name:          "Downloader",
		BaseUrl:       "http://bot.local",
		HmacSecretEnc: []byte("fake_enc_secret"),
		EncKeyID:      "1",
	})
	if err != nil {
		t.Fatalf("create bot: %v", err)
	}

	if botStatus != "pending" {
		bot, err = st.UpdateBotStatus(context.Background(), sqlc.UpdateBotStatusParams{
			ID:       bot.ID,
			TenantID: tenantID,
			Status:   botStatus,
		})
		if err != nil {
			t.Fatalf("update status: %v", err)
		}
	}

	sampleDoc := `{
		"schema_version": 2,
		"bot_id": "bot_7",
		"name": "Fake Downloader",
		"version": "0.1.0",
		"base_url": "http://bot.local",
		"update_delivery": "direct",
		"config_delivery": "pull",
		"resources": [
			{
				"id": "downloads",
				"title": "Downloads",
				"request": {
					"method": "GET",
					"path": "/panel/v1/jobs",
					"pagination": "cursor",
					"default_limit": 50
				},
				"rows_path": "data.items",
				"row_id_path": "id",
				"columns": [{"path": "id", "title": "ID", "render": "text"}],
				"filters": [
					{"param": "status", "title": "Status", "options": ["queued", "done"]},
					{"param": "q", "title": "Search", "type": "string"}
				],
				"detail": {
					"method": "GET",
					"path": "/panel/v1/jobs/{id}"
				}
			},
			{
				"id": "products",
				"title": "Products",
				"request": {
					"method": "GET",
					"path": "/shop/products",
					"pagination": "none"
				},
				"rows_path": "items",
				"row_id_path": "sku",
				"columns": [{"path": "sku", "title": "SKU", "render": "text"}],
				"filters": []
			}
		]
	}`

	sc, err := st.InsertSchema(context.Background(), sqlc.InsertSchemaParams{
		BotID:         bot.ID,
		SchemaVersion: 2,
		SchemaHash:    "schemahash123",
		Document:      []byte(sampleDoc),
	})
	if err != nil {
		t.Fatalf("insert schema: %v", err)
	}
	_ = st.ActivateSchema(context.Background(), sqlc.ActivateSchemaParams{ID: sc.ID, BotID: bot.ID})

	return h, st, caller, fc, bot, id
}

func TestListResource_ValidationAndSigning(t *testing.T) {
	// Mock crypto decrypt for tests
	origDecrypt := cryptoDecrypt
	cryptoDecrypt = func(keys map[string][]byte, keyID string, ciphertext []byte) ([]byte, error) {
		return []byte("testsecret"), nil
	}
	defer func() { cryptoDecrypt = origDecrypt }()

	h, _, caller, fc, bot, id := setupProxyTest(t, "active")

	// 1. Valid request with filters + cursor
	req := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads?status=done&q=hello&cursor=abc", nil)
	req.SetPathValue("id", bot.ID.String())
	req.SetPathValue("resource_id", "downloads")
	req = req.WithContext(httpx.ContextWithIdentity(req.Context(), id))
	rec := httptest.NewRecorder()

	h.ListResource(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("X-Cache") != "MISS" {
		t.Fatalf("expected X-Cache: MISS on first request, got %s", rec.Header().Get("X-Cache"))
	}
	expectedQuery := "/panel/v1/jobs?cursor=abc&limit=50&q=hello&status=done"
	if caller.lastPath != expectedQuery {
		t.Fatalf("expected path %s, got %s", expectedQuery, caller.lastPath)
	}

	// 1b. The operator's page size replaces the default; out of range -> 400
	for _, c := range []struct {
		limit string
		code  int
		path  string
	}{
		{"100", http.StatusOK, "/panel/v1/jobs?limit=100"},
		{"0", http.StatusBadRequest, ""},
		{"201", http.StatusBadRequest, ""},
		{"x", http.StatusBadRequest, ""},
	} {
		r := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads?limit="+c.limit, nil)
		r.SetPathValue("id", bot.ID.String())
		r.SetPathValue("resource_id", "downloads")
		r = r.WithContext(httpx.ContextWithIdentity(r.Context(), id))
		w := httptest.NewRecorder()
		h.ListResource(w, r)
		if w.Code != c.code {
			t.Fatalf("limit=%s: expected %d, got %d", c.limit, c.code, w.Code)
		}
		if c.path != "" && caller.lastPath != c.path {
			t.Fatalf("limit=%s: expected %s, got %s", c.limit, c.path, caller.lastPath)
		}
	}

	// 2. Repeat request -> Cache HIT
	rec2 := httptest.NewRecorder()
	h.ListResource(rec2, req)
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 on cached request, got %d", rec2.Code)
	}
	if rec2.Header().Get("X-Cache") != "HIT" {
		t.Fatalf("expected X-Cache: HIT, got %s", rec2.Header().Get("X-Cache"))
	}

	// 3. Undeclared query param -> 400
	reqBad := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads?unknown_param=123", nil)
	reqBad.SetPathValue("id", bot.ID.String())
	reqBad.SetPathValue("resource_id", "downloads")
	reqBad = reqBad.WithContext(httpx.ContextWithIdentity(reqBad.Context(), id))
	recBad := httptest.NewRecorder()
	h.ListResource(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on undeclared query param, got %d", recBad.Code)
	}

	// 4. Invalid option for options filter -> 400
	reqBadOpt := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads?status=invalid_status", nil)
	reqBadOpt.SetPathValue("id", bot.ID.String())
	reqBadOpt.SetPathValue("resource_id", "downloads")
	reqBadOpt = reqBadOpt.WithContext(httpx.ContextWithIdentity(reqBadOpt.Context(), id))
	recBadOpt := httptest.NewRecorder()
	h.ListResource(recBadOpt, reqBadOpt)
	if recBadOpt.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on invalid option, got %d", recBadOpt.Code)
	}

	// 5. Undeclared resource -> 404
	reqNoRes := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/nonexistent", nil)
	reqNoRes.SetPathValue("id", bot.ID.String())
	reqNoRes.SetPathValue("resource_id", "nonexistent")
	reqNoRes = reqNoRes.WithContext(httpx.ContextWithIdentity(reqNoRes.Context(), id))
	recNoRes := httptest.NewRecorder()
	h.ListResource(recNoRes, reqNoRes)
	if recNoRes.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on nonexistent resource, got %d", recNoRes.Code)
	}

	// 6. Pagination none resource (products) -> no limit, no cursor allowed
	reqProducts := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/products", nil)
	reqProducts.SetPathValue("id", bot.ID.String())
	reqProducts.SetPathValue("resource_id", "products")
	reqProducts = reqProducts.WithContext(httpx.ContextWithIdentity(reqProducts.Context(), id))
	recProducts := httptest.NewRecorder()
	caller.resp = &CallResponse{Status: http.StatusOK, Body: []byte(`{"items":[]}`)}
	h.ListResource(recProducts, reqProducts)
	if recProducts.Code != http.StatusOK {
		t.Fatalf("expected 200 on products, got %d: %s", recProducts.Code, recProducts.Body.String())
	}
	if caller.lastPath != "/shop/products" {
		t.Fatalf("expected /shop/products with no query, got %s", caller.lastPath)
	}

	// 7. Fail-open when Redis errors
	fc.errGet = errors.New("redis connection refused")
	recFailOpen := httptest.NewRecorder()
	h.ListResource(recFailOpen, req)
	if recFailOpen.Code != http.StatusOK {
		t.Fatalf("expected 200 on redis fail-open, got %d", recFailOpen.Code)
	}
	if recFailOpen.Header().Get("X-Cache") != "MISS" {
		t.Fatalf("expected X-Cache: MISS on redis error, got %s", recFailOpen.Header().Get("X-Cache"))
	}
}

func TestListResource_BotStatusAndErrors(t *testing.T) {
	origDecrypt := cryptoDecrypt
	cryptoDecrypt = func(keys map[string][]byte, keyID string, ciphertext []byte) ([]byte, error) {
		return []byte("testsecret"), nil
	}
	defer func() { cryptoDecrypt = origDecrypt }()

	// 1. Pending bot -> 409
	hPending, _, _, _, botPending, id := setupProxyTest(t, "pending")
	req := httptest.NewRequest(http.MethodGet, "/admin/bots/"+botPending.ID.String()+"/resources/downloads", nil)
	req.SetPathValue("id", botPending.ID.String())
	req.SetPathValue("resource_id", "downloads")
	req = req.WithContext(httpx.ContextWithIdentity(req.Context(), id))
	rec := httptest.NewRecorder()
	hPending.ListResource(rec, req)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 for pending bot, got %d", rec.Code)
	}

	// 2. Active bot with bot error (500) -> 502 Bad Gateway
	hActive, _, caller, _, botActive, idActive := setupProxyTest(t, "active")
	caller.resp = &CallResponse{Status: http.StatusInternalServerError, Body: []byte(`internal error`)}
	reqErr := httptest.NewRequest(http.MethodGet, "/admin/bots/"+botActive.ID.String()+"/resources/downloads", nil)
	reqErr.SetPathValue("id", botActive.ID.String())
	reqErr.SetPathValue("resource_id", "downloads")
	reqErr = reqErr.WithContext(httpx.ContextWithIdentity(reqErr.Context(), idActive))
	recErr := httptest.NewRecorder()
	hActive.ListResource(recErr, reqErr)
	if recErr.Code != http.StatusBadGateway {
		t.Fatalf("expected 502 bad gateway on bot error, got %d", recErr.Code)
	}
}

func TestGetResourceDetail(t *testing.T) {
	origDecrypt := cryptoDecrypt
	cryptoDecrypt = func(keys map[string][]byte, keyID string, ciphertext []byte) ([]byte, error) {
		return []byte("testsecret"), nil
	}
	defer func() { cryptoDecrypt = origDecrypt }()

	h, _, caller, _, bot, id := setupProxyTest(t, "active")

	// 1. Valid detail request
	caller.resp = &CallResponse{Status: http.StatusOK, Body: []byte(`{"id":"job_1001","status":"done"}`)}
	req := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads/job_1001", nil)
	req.SetPathValue("id", bot.ID.String())
	req.SetPathValue("resource_id", "downloads")
	req.SetPathValue("row_id", "job_1001")
	req = req.WithContext(httpx.ContextWithIdentity(req.Context(), id))
	rec := httptest.NewRecorder()

	h.GetResourceDetail(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if caller.lastPath != "/panel/v1/jobs/job_1001" {
		t.Fatalf("expected path /panel/v1/jobs/job_1001, got %s", caller.lastPath)
	}
	if rec.Header().Get("X-Cache") != "MISS" {
		t.Fatalf("expected X-Cache: MISS, got %s", rec.Header().Get("X-Cache"))
	}

	// 2. Repeat request -> HIT
	rec2 := httptest.NewRecorder()
	h.GetResourceDetail(rec2, req)
	if rec2.Header().Get("X-Cache") != "HIT" {
		t.Fatalf("expected X-Cache: HIT, got %s", rec2.Header().Get("X-Cache"))
	}

	// 3. Query params forbidden on detail -> 400
	reqQuery := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads/job_1001?foo=bar", nil)
	reqQuery.SetPathValue("id", bot.ID.String())
	reqQuery.SetPathValue("resource_id", "downloads")
	reqQuery.SetPathValue("row_id", "job_1001")
	reqQuery = reqQuery.WithContext(httpx.ContextWithIdentity(reqQuery.Context(), id))
	recQuery := httptest.NewRecorder()
	h.GetResourceDetail(recQuery, reqQuery)
	if recQuery.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on detail query params, got %d", recQuery.Code)
	}

	// 4. Resource without detail (products) -> 404
	reqNoDetail := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/products/sku_1", nil)
	reqNoDetail.SetPathValue("id", bot.ID.String())
	reqNoDetail.SetPathValue("resource_id", "products")
	reqNoDetail.SetPathValue("row_id", "sku_1")
	reqNoDetail = reqNoDetail.WithContext(httpx.ContextWithIdentity(reqNoDetail.Context(), id))
	recNoDetail := httptest.NewRecorder()
	h.GetResourceDetail(recNoDetail, reqNoDetail)
	if recNoDetail.Code != http.StatusNotFound {
		t.Fatalf("expected 404 when detail not declared, got %d", recNoDetail.Code)
	}

	// 5. Path traversal / slashes in row_id -> 400
	reqTraversal := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads/..", nil)
	reqTraversal.SetPathValue("id", bot.ID.String())
	reqTraversal.SetPathValue("resource_id", "downloads")
	reqTraversal.SetPathValue("row_id", "..")
	reqTraversal = reqTraversal.WithContext(httpx.ContextWithIdentity(reqTraversal.Context(), id))
	recTraversal := httptest.NewRecorder()
	h.GetResourceDetail(recTraversal, reqTraversal)
	if recTraversal.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on path traversal row_id, got %d", recTraversal.Code)
	}
}

// TestWriteInvalidatesCachedReads: a cached list must not survive a
// successful write to the same bot (the edit form saved, then the table
// kept showing the old value for up to 30 s).
func TestWriteInvalidatesCachedReads(t *testing.T) {
	origDecrypt := cryptoDecrypt
	cryptoDecrypt = func(map[string][]byte, string, []byte) ([]byte, error) { return []byte("testsecret"), nil }
	defer func() { cryptoDecrypt = origDecrypt }()

	h, _, _, _, bot, id := setupProxyTest(t, "active")
	list := func() string {
		req := httptest.NewRequest(http.MethodGet, "/admin/bots/"+bot.ID.String()+"/resources/downloads", nil)
		req.SetPathValue("id", bot.ID.String())
		req.SetPathValue("resource_id", "downloads")
		req = req.WithContext(httpx.ContextWithIdentity(req.Context(), id))
		rec := httptest.NewRecorder()
		h.ListResource(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("list = %d %s", rec.Code, rec.Body.String())
		}
		return rec.Header().Get("X-Cache")
	}

	if got := list(); got != "MISS" {
		t.Fatalf("first read X-Cache = %s, want MISS", got)
	}
	if got := list(); got != "HIT" {
		t.Fatalf("second read X-Cache = %s, want HIT", got)
	}

	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/", nil)
	if _, ok := h.forwardWrite(w, r, bot, http.MethodPost, "/panel/v1/jobs", []byte(`{}`), "k1"); !ok {
		t.Fatalf("write failed: %d %s", w.Code, w.Body.String())
	}

	if got := list(); got != "MISS" {
		t.Fatalf("read after write X-Cache = %s, want MISS", got)
	}
}
