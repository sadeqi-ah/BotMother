package shop

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

const (
	testBotID  = "bot_shop"
	testSecret = "shop-secret"
)

// recorder is a Messenger that remembers what it sent.
type recorder struct {
	mu   sync.Mutex
	sent map[int64][]string
}

func (r *recorder) Send(_ context.Context, id int64, text string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.sent == nil {
		r.sent = map[int64][]string{}
	}
	r.sent[id] = append(r.sent[id], text)
	return nil
}

func (r *recorder) count(id int64) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.sent[id])
}

func testShop(t *testing.T, msg Messenger) *Server {
	t.Helper()
	s, err := New(Config{BotID: testBotID, Secret: []byte(testSecret), BaseURL: "http://shop.test:8082", Messenger: msg})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

var idemSeq int

func call(t *testing.T, s *Server, method, target string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var raw []byte
	if body != nil {
		raw, _ = json.Marshal(body)
	}
	r := httptest.NewRequest(method, target, bytes.NewReader(raw))
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	pwq := r.URL.Path
	if r.URL.RawQuery != "" {
		pwq += "?" + r.URL.RawQuery
	}
	r.Header.Set("X-Bot-Id", testBotID)
	r.Header.Set("X-Timestamp", ts)
	r.Header.Set("X-Signature", hmackit.Sign([]byte(testSecret), method, pwq, ts, raw))
	if method != http.MethodGet {
		idemSeq++
		r.Header.Set("X-Idempotency-Key", "shop-test-"+strconv.Itoa(idemSeq))
	}
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, r)
	return rec
}

func decodeBody[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
		t.Fatalf("body %q: %v", rec.Body.String(), err)
	}
	return v
}

func TestSchemaServedWithBaseURL(t *testing.T) {
	s := testShop(t, nil)
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/schema", nil))
	doc := decodeBody[map[string]any](t, rec)
	if doc["bot_id"] != testBotID || doc["base_url"] != "http://shop.test:8082" {
		t.Errorf("bot_id=%v base_url=%v", doc["bot_id"], doc["base_url"])
	}
}

func TestUnsignedRequestRejected(t *testing.T) {
	s := testShop(t, nil)
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/shop/orders", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("status = %d, want 401", rec.Code)
	}
}

// TestChatToPanelFlow walks one order from a Telegram message through the
// operator's panel actions.
func TestChatToPanelFlow(t *testing.T) {
	msg := &recorder{}
	s := testShop(t, msg)

	if got := s.Reply(42, "Sara", "sara", "/start"); !strings.Contains(got, "/catalog") {
		t.Errorf("/start reply = %q", got)
	}
	if got := s.Reply(42, "Sara", "sara", "/catalog"); !strings.Contains(got, "only 3 left") {
		t.Errorf("/catalog should flag low stock: %q", got)
	}
	reply := s.Reply(42, "Sara", "sara", "/buy p1 1 VIP25")
	if !strings.Contains(reply, "SO-1001") || !strings.Contains(reply, "Discount (VIP25)") {
		t.Fatalf("/buy reply = %q", reply)
	}

	// Panel list: filter + summary for the dashboard card.
	rec := call(t, s, http.MethodGet, "/shop/orders?status=pending", nil)
	list := decodeBody[ordersResp](t, rec)
	if len(list.Orders) != 1 || list.Summary.Pending != 1 || list.Orders[0].Customer.TgID != 42 {
		t.Fatalf("orders = %+v", list)
	}
	if rec := call(t, s, http.MethodGet, "/shop/orders?status=paid", nil); len(decodeBody[ordersResp](t, rec).Orders) != 0 {
		t.Error("status filter ignored")
	}

	// Illegal move -> 409 in the panel envelope.
	rec = call(t, s, http.MethodPost, "/shop/orders/SO-1001/ship", map[string]any{"carrier": "post", "tracking_code": "1"})
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "invalid_transition") {
		t.Errorf("ship pending = %d %s", rec.Code, rec.Body.String())
	}
	// Action without input_schema posts an empty body.
	if rec := call(t, s, http.MethodPost, "/shop/orders/SO-1001/pay", nil); rec.Code != 200 {
		t.Fatalf("pay = %d %s", rec.Code, rec.Body.String())
	}
	rec = call(t, s, http.MethodPost, "/shop/orders/SO-1001/ship", map[string]any{"carrier": "tipax", "tracking_code": "TX9", "notify": true})
	if o := decodeBody[Order](t, rec); o.Status != StatusShipped || o.TrackingURL == "" {
		t.Fatalf("ship = %d %+v", rec.Code, o)
	}
	waitFor(t, func() bool { return msg.count(42) >= 2 }) // paid + shipped notices

	if got := s.Reply(42, "Sara", "sara", "/orders"); !strings.Contains(got, "tracking TX9") {
		t.Errorf("/orders = %q", got)
	}

	// Every domain change became an outbox event with a stable key.
	types := map[string]bool{}
	for _, e := range s.out.take() {
		types[e.Type] = true
		if !strings.HasPrefix(e.IdempotencyKey, "shop:"+testBotID+":") {
			t.Errorf("key = %q", e.IdempotencyKey)
		}
	}
	for _, want := range []string{"customer.joined", "order.placed", "order.paid", "order.shipped"} {
		if !types[want] {
			t.Errorf("missing event %s (got %v)", want, types)
		}
	}
}

func waitFor(t *testing.T, ok func() bool) {
	t.Helper()
	for i := 0; i < 100; i++ {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("condition not met")
}

func TestCatalogCreateUpdateRestock(t *testing.T) {
	s := testShop(t, nil)

	rec := call(t, s, http.MethodPost, "/shop/catalog", map[string]any{"title": "Mug", "category": "kitchen", "price_rial": 1})
	if rec.Code != http.StatusBadRequest {
		t.Errorf("unknown category = %d", rec.Code)
	}
	rec = call(t, s, http.MethodPost, "/shop/catalog", map[string]any{"title": "Mug", "category": "accessories", "price_rial": 3_000_000})
	p := decodeBody[Product](t, rec)
	if p.ID != "p7" || !p.Active || p.Stock != 0 {
		t.Fatalf("created = %+v", p)
	}
	rec = call(t, s, http.MethodGet, "/shop/catalog?stock=out", nil)
	cat := decodeBody[catalogResp](t, rec)
	if len(cat.Data.Products) != 1 || cat.Data.Products[0].ID != "p7" {
		t.Errorf("stock=out = %+v", cat.Data.Products)
	}

	rec = call(t, s, http.MethodPatch, "/shop/catalog/p7", map[string]any{"price_rial": 2_500_000})
	if p := decodeBody[Product](t, rec); p.PriceRial != 2_500_000 || p.Title != "Mug" {
		t.Errorf("patched = %+v", p)
	}
	rec = call(t, s, http.MethodPost, "/shop/catalog/p7/restock", map[string]any{"quantity": 12})
	if p := decodeBody[Product](t, rec); p.Stock != 12 {
		t.Errorf("restocked = %+v", p)
	}
	if rec := call(t, s, http.MethodPost, "/shop/catalog/p7/restock", map[string]any{"quantity": 0}); rec.Code != http.StatusBadRequest {
		t.Errorf("restock 0 = %d", rec.Code)
	}
}

func TestCatalogCursorPagination(t *testing.T) {
	s := testShop(t, nil)
	rec := call(t, s, http.MethodGet, "/shop/catalog?limit=4", nil)
	page := decodeBody[catalogResp](t, rec)
	if len(page.Data.Products) != 4 || page.NextCursor == nil {
		t.Fatalf("page 1 = %d items, cursor %v", len(page.Data.Products), page.NextCursor)
	}
	rec = call(t, s, http.MethodGet, "/shop/catalog?limit=4&cursor="+*page.NextCursor, nil)
	page = decodeBody[catalogResp](t, rec)
	if len(page.Data.Products) != 2 || page.NextCursor != nil {
		t.Errorf("page 2 = %d items, cursor %v", len(page.Data.Products), page.NextCursor)
	}
}

func TestCustomersAndMessaging(t *testing.T) {
	msg := &recorder{}
	s := testShop(t, msg)
	s.Reply(5, "Ali", "", "/start")

	if rec := call(t, s, http.MethodPost, "/shop/customers/5/block", nil); rec.Code != 200 {
		t.Fatalf("block = %d", rec.Code)
	}
	if got := s.Reply(5, "Ali", "", "/buy p2"); !strings.Contains(got, "can't place orders") {
		t.Errorf("blocked customer reply = %q", got)
	}
	rec := call(t, s, http.MethodGet, "/shop/customers?blocked=yes", nil)
	if list := decodeBody[customersResp](t, rec); len(list.Customers) != 1 || list.Total != 1 {
		t.Errorf("blocked filter = %+v", list)
	}
	rec = call(t, s, http.MethodGet, "/shop/customers?blocked=no", nil)
	if list := decodeBody[customersResp](t, rec); len(list.Customers) != 0 || list.Total != 1 {
		t.Errorf("total must ignore the filter: %+v", list)
	}

	if c := decodeBody[Customer](t, call(t, s, http.MethodGet, "/shop/customers/5", nil)); c.TgID != 5 || c.Name != "Ali" {
		t.Errorf("customer detail = %+v", c)
	}
	if rec := call(t, s, http.MethodGet, "/shop/customers/999", nil); rec.Code != 404 {
		t.Errorf("unknown customer detail = %d", rec.Code)
	}

	if rec := call(t, s, http.MethodPost, "/shop/customers/5/message", map[string]any{"text": "hi"}); rec.Code != 200 {
		t.Fatalf("message = %d %s", rec.Code, rec.Body.String())
	}
	if msg.count(5) != 1 {
		t.Errorf("sent = %d", msg.count(5))
	}
	if rec := call(t, s, http.MethodPost, "/shop/customers/999/message", map[string]any{"text": "hi"}); rec.Code != 404 {
		t.Errorf("unknown customer = %d", rec.Code)
	}
}

func TestMessagingWithoutTelegram(t *testing.T) {
	s := testShop(t, nil)
	s.Reply(5, "Ali", "", "/start")
	rec := call(t, s, http.MethodPost, "/shop/customers/5/message", map[string]any{"text": "hi"})
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "telegram_unavailable") {
		t.Errorf("no telegram = %d %s", rec.Code, rec.Body.String())
	}
	if rec := call(t, s, http.MethodPost, "/shop/broadcast", map[string]any{"text": "sale"}); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("broadcast without telegram = %d", rec.Code)
	}
}

func TestBroadcastSkipsBlocked(t *testing.T) {
	msg := &recorder{}
	s := testShop(t, msg)
	s.Reply(1, "A", "", "/start")
	s.Reply(2, "B", "", "/start")
	call(t, s, http.MethodPost, "/shop/customers/2/block", nil)
	s.out.take()

	rec := call(t, s, http.MethodPost, "/shop/broadcast", map[string]any{"text": "sale"})
	if rec.Code != http.StatusAccepted || decodeBody[map[string]int](t, rec)["queued"] != 1 {
		t.Fatalf("broadcast = %d %s", rec.Code, rec.Body.String())
	}
	waitFor(t, func() bool { return msg.count(1) == 1 })
	if msg.count(2) != 0 {
		t.Error("blocked customer got the broadcast")
	}
}

func TestCouponsEndpoints(t *testing.T) {
	s := testShop(t, nil)
	rec := call(t, s, http.MethodPost, "/shop/coupons", map[string]any{"code": "yalda30", "percent_off": 30})
	if c := decodeBody[Coupon](t, rec); c.Code != "YALDA30" || !c.Active {
		t.Fatalf("created = %d %+v", rec.Code, c)
	}
	if rec := call(t, s, http.MethodPost, "/shop/coupons", map[string]any{"code": "YALDA30", "percent_off": 30}); rec.Code != http.StatusConflict {
		t.Errorf("duplicate = %d", rec.Code)
	}
	rec = call(t, s, http.MethodPatch, "/shop/coupons/yalda30", map[string]any{"active": false})
	if c := decodeBody[Coupon](t, rec); c.Active {
		t.Errorf("patched = %+v", c)
	}
	rec = call(t, s, http.MethodGet, "/shop/coupons", nil)
	if list := decodeBody[map[string][]Coupon](t, rec); len(list["coupons"]) != 3 {
		t.Errorf("coupons = %+v", list)
	}
}

func TestSettingsOverlayDefaults(t *testing.T) {
	s := testShop(t, nil)
	if set := s.settings(); set != DefaultSettings() {
		t.Errorf("settings before pull = %+v", set)
	}
}

// TestShipNotifyIsOptIn: the form posts nothing for an off switch, so a ship
// without notify=true must stay silent while other moves still notify.
func TestShipNotifyIsOptIn(t *testing.T) {
	msg := &recorder{}
	s := testShop(t, msg)
	s.Reply(9, "Neda", "", "/buy p2 1")
	call(t, s, http.MethodPost, "/shop/orders/SO-1001/pay", nil)
	waitFor(t, func() bool { return msg.count(9) == 1 })

	if rec := call(t, s, http.MethodPost, "/shop/orders/SO-1001/ship", map[string]any{"carrier": "post", "tracking_code": "Q1"}); rec.Code != 200 {
		t.Fatalf("ship = %d", rec.Code)
	}
	call(t, s, http.MethodPost, "/shop/orders/SO-1001/deliver", nil)
	waitFor(t, func() bool { return msg.count(9) == 2 }) // paid + delivered
	time.Sleep(30 * time.Millisecond)
	if n := msg.count(9); n != 2 {
		t.Errorf("notices = %d, want 2 (ship without notify must be silent)", n)
	}
}
