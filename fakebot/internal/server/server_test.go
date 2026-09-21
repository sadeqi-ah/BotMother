package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

func testServer() *Server {
	return New(Config{BotID: "bot_7", Secret: []byte("test-secret-key")})
}

// signedReq builds an HMAC-signed request the fakebot will accept.
func signedReq(t *testing.T, method, target string, body []byte) *http.Request {
	t.Helper()
	r := httptest.NewRequest(method, target, bytes.NewReader(body))
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	pwq := r.URL.Path
	if r.URL.RawQuery != "" {
		pwq += "?" + r.URL.RawQuery
	}
	r.Header.Set("X-Bot-Id", "bot_7")
	r.Header.Set("X-Timestamp", ts)
	r.Header.Set("X-Signature", hmackit.Sign([]byte("test-secret-key"), method, pwq, ts, body))
	return r
}

func TestSchemaAndHealth(t *testing.T) {
	h := testServer().Handler()

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/schema", nil))
	if rec.Code != 200 {
		t.Fatalf("/schema status = %d", rec.Code)
	}
	var doc map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &doc); err != nil {
		t.Fatalf("/schema not json: %v", err)
	}
	if doc["schema_version"].(float64) != 2 {
		t.Errorf("schema_version = %v, want 2", doc["schema_version"])
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
	if rec.Code != 200 {
		t.Fatalf("/health status = %d", rec.Code)
	}
	var health healthResp
	_ = json.Unmarshal(rec.Body.Bytes(), &health)
	if health.Status != "ok" || health.ConfigVersion != 7 {
		t.Errorf("health = %+v", health)
	}
}

func TestInboundSignatureRequired(t *testing.T) {
	h := testServer().Handler()

	// Unsigned -> 401.
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/panel/v1/jobs", nil))
	if rec.Code != 401 {
		t.Fatalf("unsigned status = %d, want 401", rec.Code)
	}

	// Signed -> 200.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, signedReq(t, http.MethodGet, "/panel/v1/jobs", nil))
	if rec.Code != 200 {
		t.Fatalf("signed status = %d, want 200", rec.Code)
	}
}

func TestCursorPaginationTerminates(t *testing.T) {
	h := testServer().Handler()

	seen := 0
	cursor := ""
	for iter := 0; iter < 100; iter++ {
		target := "/panel/v1/jobs?limit=10"
		if cursor != "" {
			target += "&cursor=" + cursor
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, signedReq(t, http.MethodGet, target, nil))
		if rec.Code != 200 {
			t.Fatalf("page status = %d", rec.Code)
		}
		var resp jobsResp
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode: %v", err)
		}
		seen += len(resp.Data.Items)
		if resp.NextCursor == nil {
			// Terminated.
			if seen != 57 {
				t.Errorf("paged %d items, want 57 (all jobs)", seen)
			}
			return
		}
		cursor = *resp.NextCursor
	}
	t.Fatal("pagination did not terminate within 100 pages")
}

func TestStatusFilter(t *testing.T) {
	h := testServer().Handler()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, signedReq(t, http.MethodGet, "/panel/v1/jobs?status=done&limit=200", nil))
	var resp jobsResp
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	if len(resp.Data.Items) == 0 {
		t.Fatal("expected some done jobs")
	}
	for _, j := range resp.Data.Items {
		if j.Status != "done" {
			t.Errorf("status filter leaked %q", j.Status)
		}
	}
}

func TestProductCreateThenList(t *testing.T) {
	h := testServer().Handler()
	body := []byte(`{"sku":"sku-new","title":"New","price_rial":50000,"active":true}`)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, signedReq(t, http.MethodPost, "/shop/products", body))
	if rec.Code != 200 {
		t.Fatalf("create status = %d, body=%s", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, signedReq(t, http.MethodGet, "/shop/products?limit=200", nil))
	var resp productsResp
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	var found bool
	for _, p := range resp.Items {
		if p.SKU == "sku-new" {
			found = true
		}
	}
	if !found {
		t.Error("created product not in list")
	}
}

func TestProductPartialUpdate(t *testing.T) {
	h := testServer().Handler()
	body := []byte(`{"price_rial":777}`)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, signedReq(t, http.MethodPatch, "/shop/products/sku-1", body))
	if rec.Code != 200 {
		t.Fatalf("update status = %d", rec.Code)
	}
	var p product
	_ = json.Unmarshal(rec.Body.Bytes(), &p)
	if p.PriceRial != 777 {
		t.Errorf("price = %d, want 777", p.PriceRial)
	}
	if p.Title != "Alpha" {
		t.Errorf("title should be unchanged, got %q", p.Title)
	}
}
