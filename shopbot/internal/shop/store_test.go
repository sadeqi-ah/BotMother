package shop

import (
	"errors"
	"path/filepath"
	"testing"
	"time"
)

func newStore(t *testing.T) *Store {
	t.Helper()
	s, err := OpenStore("", func() time.Time { return time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC) })
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Touch(1, "Sara", "sara"); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestPlaceOrderPricing(t *testing.T) {
	s := newStore(t)
	set := DefaultSettings()

	// p2 = Cotton tee 6,900,000; 2 units + 10% coupon -> 13,800,000 - 1,380,000
	// = 12,420,000, above free shipping (10,000,000).
	o, facts, err := s.PlaceOrder(1, []Item{{"p2", 2}}, "welcome10", set)
	if err != nil {
		t.Fatal(err)
	}
	if o.SubtotalRial != 13_800_000 || o.DiscountRial != 1_380_000 || o.ShippingRial != 0 || o.TotalRial != 12_420_000 {
		t.Errorf("pricing = %+v", o)
	}
	if o.Coupon != "WELCOME10" || o.Status != StatusPending || o.Number != "SO-1001" {
		t.Errorf("order = %+v", o)
	}
	if len(facts) != 1 || facts[0].Type != "order.placed" {
		t.Errorf("facts = %+v", facts)
	}

	// Small order pays shipping.
	o, _, err = s.PlaceOrder(1, []Item{{"p4", 1}}, "", set)
	if err != nil {
		t.Fatal(err)
	}
	if o.ShippingRial != set.ShippingFeeRial || o.TotalRial != 900_000+set.ShippingFeeRial {
		t.Errorf("small order = %+v", o)
	}
}

func TestPlaceOrderIsAllOrNothing(t *testing.T) {
	s := newStore(t)
	set := DefaultSettings()
	before, _ := s.Product("p3") // Canvas tote, stock 3

	_, _, err := s.PlaceOrder(1, []Item{{"p3", 2}, {"p3", 2}}, "", set)
	if !errors.Is(err, ErrOutOfStock) {
		t.Fatalf("err = %v, want out of stock", err)
	}
	if after, _ := s.Product("p3"); after.Stock != before.Stock {
		t.Errorf("stock changed on failed order: %d -> %d", before.Stock, after.Stock)
	}

	_, _, err = s.PlaceOrder(1, []Item{{"p2", 1}}, "NOPE", set)
	if !errors.Is(err, ErrCouponInvalid) {
		t.Errorf("err = %v, want invalid coupon", err)
	}

	set.StoreOpen = false
	if _, _, err = s.PlaceOrder(1, []Item{{"p2", 1}}, "", set); !errors.Is(err, ErrStoreClosed) {
		t.Errorf("err = %v, want store closed", err)
	}

	set = DefaultSettings()
	set.MaxItemsPerOrder = 2
	if _, _, err = s.PlaceOrder(1, []Item{{"p2", 3}}, "", set); !errors.Is(err, ErrInvalid) {
		t.Errorf("err = %v, want max items", err)
	}
}

func TestLowStockFiresOnceOnCrossing(t *testing.T) {
	s := newStore(t)
	set := DefaultSettings()                      // threshold 5
	if _, err := s.Restock("p3", 4); err != nil { // tote 3 -> 7
		t.Fatal(err)
	}
	_, facts, _ := s.PlaceOrder(1, []Item{{"p3", 1}}, "", set) // 7 -> 6
	if hasFact(facts, "stock.low") {
		t.Error("stock.low fired above threshold")
	}
	_, facts, _ = s.PlaceOrder(1, []Item{{"p3", 1}}, "", set) // 6 -> 5
	if !hasFact(facts, "stock.low") {
		t.Error("stock.low did not fire when crossing threshold")
	}
	_, facts, _ = s.PlaceOrder(1, []Item{{"p3", 1}}, "", set) // 5 -> 4
	if hasFact(facts, "stock.low") {
		t.Error("stock.low fired again below threshold")
	}
}

func hasFact(facts []Fact, typ string) bool {
	for _, f := range facts {
		if f.Type == typ {
			return true
		}
	}
	return false
}

func TestOrderStateMachine(t *testing.T) {
	s := newStore(t)
	o, _, _ := s.PlaceOrder(1, []Item{{"p1", 1}}, "VIP25", DefaultSettings())

	if _, _, err := s.Move(o.Number, Transition{To: StatusShipped, Carrier: "post", TrackingCode: "X"}); !errors.Is(err, ErrTransition) {
		t.Fatalf("pending -> shipped allowed: %v", err)
	}
	if _, _, err := s.Move(o.Number, Transition{To: StatusPaid}); err != nil {
		t.Fatal(err)
	}
	if c, _ := s.Customer(1); c.SpentRial != o.TotalRial {
		t.Errorf("spent = %d, want %d", c.SpentRial, o.TotalRial)
	}
	if _, _, err := s.Move(o.Number, Transition{To: StatusShipped, Carrier: "post"}); !errors.Is(err, ErrInvalid) {
		t.Errorf("ship without tracking code: %v", err)
	}
	shipped, facts, err := s.Move(o.Number, Transition{To: StatusShipped, Carrier: "post", TrackingCode: " 123 "})
	if err != nil {
		t.Fatal(err)
	}
	if shipped.TrackingCode != "123" || shipped.TrackingURL == "" || facts[0].Type != "order.shipped" {
		t.Errorf("shipped = %+v facts = %+v", shipped, facts)
	}
	if _, _, err := s.Move(o.Number, Transition{To: StatusRefunded, RefundRial: o.TotalRial + 1}); !errors.Is(err, ErrInvalid) {
		t.Errorf("over-refund allowed: %v", err)
	}
	if _, _, err := s.Move(o.Number, Transition{To: StatusRefunded, RefundRial: 1000}); err != nil {
		t.Fatal(err)
	}
	if sum := s.Summary(); sum.RevenueRial != o.TotalRial-1000 {
		t.Errorf("revenue = %d, want %d", sum.RevenueRial, o.TotalRial-1000)
	}
	if got, _ := s.Order(o.Number); len(got.History) != 4 {
		t.Errorf("history = %+v", got.History)
	}
}

func TestCancelRestoresStockAndCoupon(t *testing.T) {
	s := newStore(t)
	before, _ := s.Product("p1")
	o, _, _ := s.PlaceOrder(1, []Item{{"p1", 2}}, "VIP25", DefaultSettings())
	if _, _, err := s.Move(o.Number, Transition{To: StatusCancelled, Note: "changed mind"}); err != nil {
		t.Fatal(err)
	}
	after, _ := s.Product("p1")
	if after.Stock != before.Stock || after.Sold != 0 {
		t.Errorf("stock %d -> %d, sold %d", before.Stock, after.Stock, after.Sold)
	}
	for _, c := range s.Coupons() {
		if c.Code == "VIP25" && c.Uses != 0 {
			t.Errorf("coupon uses = %d after cancel", c.Uses)
		}
	}
}

func TestCouponRules(t *testing.T) {
	s := newStore(t)
	if _, err := s.CreateCoupon(Coupon{Code: "vip25", PercentOff: 10}); !errors.Is(err, ErrExists) {
		t.Errorf("duplicate (case-insensitive) allowed: %v", err)
	}
	for _, c := range []Coupon{{Code: "AB", PercentOff: 10}, {Code: "HAS SPACE", PercentOff: 10}, {Code: "OK1", PercentOff: 95}} {
		if _, err := s.CreateCoupon(c); !errors.Is(err, ErrInvalid) {
			t.Errorf("%+v allowed: %v", c, err)
		}
	}
	if _, err := s.CreateCoupon(Coupon{Code: "once", PercentOff: 50, MaxUses: 1, Active: true}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.PlaceOrder(1, []Item{{"p4", 1}}, "ONCE", DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.PlaceOrder(1, []Item{{"p4", 1}}, "ONCE", DefaultSettings()); !errors.Is(err, ErrCouponInvalid) {
		t.Errorf("used-up coupon accepted: %v", err)
	}
}

func TestSnapshotRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	s, err := OpenStore(path, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Touch(7, "Kian", ""); err != nil {
		t.Fatal(err)
	}
	o, _, err := s.PlaceOrder(7, []Item{{"p2", 1}}, "", DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}

	re, err := OpenStore(path, nil)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := re.Order(o.Number); err != nil || got.TotalRial != o.TotalRial {
		t.Errorf("order after reload = %+v, %v", got, err)
	}
	if _, err := re.Customer(7); err != nil {
		t.Error("customer lost on reload")
	}
	// Numbering continues instead of colliding.
	o2, _, _ := re.PlaceOrder(7, []Item{{"p2", 1}}, "", DefaultSettings())
	if o2.Number == o.Number {
		t.Errorf("order number reused: %s", o2.Number)
	}
}

func TestRial(t *testing.T) {
	for in, want := range map[int64]string{0: "0", 999: "999", 1000: "1,000", 18500000: "18,500,000", -1500: "-1,500"} {
		if got := rial(in); got != want {
			t.Errorf("rial(%d) = %q, want %q", in, got, want)
		}
	}
}
