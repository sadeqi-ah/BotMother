package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

func testServer() *Server {
	s, err := New(Config{BotID: "bot_7", Secret: []byte("test-secret-key")})
	if err != nil {
		panic(err)
	}
	return s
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
	if method != http.MethodGet {
		idemSeq++
		r.Header.Set("X-Idempotency-Key", "test-key-"+strconv.Itoa(idemSeq))
	}
	return r
}

// idemSeq gives each signed write its own key unless a test overrides it.
var idemSeq int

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
	var health botsdk.Health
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

func TestWritesAreIdempotent(t *testing.T) {
	h := testServer().Handler()
	body := []byte(`{"sku":"sku-idem","title":"Once","price_rial":1,"active":true}`)
	send := func(key string, b []byte) *httptest.ResponseRecorder {
		r := signedReq(t, http.MethodPost, "/shop/products", b)
		if key == "" {
			r.Header.Del("X-Idempotency-Key")
		} else {
			r.Header.Set("X-Idempotency-Key", key)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, r)
		return rec
	}

	if rec := send("", body); rec.Code != http.StatusBadRequest {
		t.Fatalf("missing key: status = %d, want 400", rec.Code)
	}

	first := send("k-1", body)
	if first.Code != 200 || first.Header().Get("Idempotent-Replayed") != "" {
		t.Fatalf("first: status=%d replayed=%q", first.Code, first.Header().Get("Idempotent-Replayed"))
	}
	again := send("k-1", body)
	if again.Code != 200 || again.Header().Get("Idempotent-Replayed") != "true" {
		t.Fatalf("retry: status=%d replayed=%q", again.Code, again.Header().Get("Idempotent-Replayed"))
	}
	if again.Body.String() != first.Body.String() {
		t.Errorf("replay body differs: %s vs %s", again.Body.String(), first.Body.String())
	}

	other := []byte(`{"sku":"sku-other","title":"Other","price_rial":1,"active":true}`)
	if rec := send("k-1", other); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("reused key, new body: status = %d, want 422", rec.Code)
	}

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, signedReq(t, http.MethodGet, "/shop/products?limit=200", nil))
	var resp productsResp
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	n := 0
	for _, p := range resp.Items {
		if p.SKU == "sku-idem" {
			n++
		}
	}
	if n != 1 {
		t.Errorf("product created %d times, want exactly 1", n)
	}
}

func TestChat(t *testing.T) {
	s := testServer()
	s.chat.reply = time.Hour
	h := s.Handler()
	call := func(method, path, body string, want int, out any) {
		t.Helper()
		rec := httptest.NewRecorder()
		var raw []byte
		if method == http.MethodPost {
			raw = []byte(body)
		}
		h.ServeHTTP(rec, signedReq(t, method, "/panel/v1/chat"+path, raw))
		if rec.Code != want {
			t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body)
		}
		if out != nil {
			if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
	}
	type list struct {
		Items  []botsdk.Conversation `json:"items"`
		Unread int                   `json:"unread"`
	}
	var l list
	call("GET", "/conversations?limit=2", "", 200, &l)
	if len(l.Items) != 2 || l.Unread != 5 {
		t.Fatalf("got %d items, %d unread", len(l.Items), l.Unread)
	}
	const sara = "/conversations/10000000"
	seen, cursor := map[string]bool{}, ""
	var newest string
	for range 10 {
		var page struct {
			Items []botsdk.ChatMessage `json:"items"`
			Next  *string              `json:"next_cursor"`
		}
		call("GET", sara+"/messages?limit=20&cursor="+cursor, "", 200, &page)
		for _, m := range page.Items {
			if seen[m.ID] {
				t.Fatalf("message %s twice", m.ID)
			}
			seen[m.ID] = true
			if newest == "" {
				newest = m.ID
			}
		}
		if page.Next == nil {
			break
		}
		cursor = *page.Next
	}
	if len(seen) != 67 {
		t.Errorf("paged %d messages", len(seen))
	}
	call("POST", sara+"/read", `{"up_to":"`+newest+`"}`, 200, nil)
	var c botsdk.Conversation
	call("GET", sara, "", 200, &c)
	if c.Unread != 0 {
		t.Errorf("unread %d after reading", c.Unread)
	}
	var sent struct{ Message botsdk.ChatMessage }
	call("POST", sara+"/messages", `{"text":"hi","reply_to":"`+newest+`"}`, 200, &sent)
	if sent.Message.ReplyTo == nil || sent.Message.ReplyTo.ID != newest {
		t.Errorf("reply lost its quote: %+v", sent.Message)
	}
	call("POST", sara+"/messages", `{"text":"hi","reply_to":"999999"}`, 400, nil)
	call("POST", sara+"/messages/delete", `{"ids":[]}`, 400, nil)
	call("POST", sara+"/messages/delete", `{"ids":["`+newest+`"]}`, 200, nil)
	call("POST", sara+"/delete", `{}`, 200, nil)
	call("GET", "/conversations", "", 200, &l)
	if len(l.Items) != 4 {
		t.Errorf("an emptied conversation is still listed: %d", len(l.Items))
	}
	call("GET", "/conversations/404", "", 404, nil)
	call("GET", "/files/photo", "", 200, nil)
	call("GET", "/files/nope", "", 404, nil)
}
