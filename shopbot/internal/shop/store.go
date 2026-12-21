package shop

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Order statuses. The allowed moves are in transitions.
const (
	StatusPending   = "pending"
	StatusPaid      = "paid"
	StatusShipped   = "shipped"
	StatusDelivered = "delivered"
	StatusCancelled = "cancelled"
	StatusRefunded  = "refunded"
)

// transitions is the order state machine. Anything not listed is refused
// with ErrTransition, so the panel's buttons can never push an order into a
// state the business doesn't allow (the panel itself knows nothing of this).
var transitions = map[string][]string{
	StatusPending:   {StatusPaid, StatusCancelled},
	StatusPaid:      {StatusShipped, StatusCancelled, StatusRefunded},
	StatusShipped:   {StatusDelivered, StatusRefunded},
	StatusDelivered: {StatusRefunded},
}

// Domain errors. Handlers map them to HTTP codes.
var (
	ErrNotFound      = errors.New("not found")
	ErrTransition    = errors.New("invalid status transition")
	ErrOutOfStock    = errors.New("not enough stock")
	ErrStoreClosed   = errors.New("store is closed")
	ErrBlocked       = errors.New("customer is blocked")
	ErrInvalid       = errors.New("invalid input")
	ErrCouponInvalid = errors.New("coupon is not valid")
	ErrExists        = errors.New("already exists")
)

// Product is a catalog entry.
type Product struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Category    string    `json:"category"`
	PriceRial   int64     `json:"price_rial"`
	Stock       int       `json:"stock"`
	Sold        int       `json:"sold"`
	Description string    `json:"description,omitempty"`
	Active      bool      `json:"active"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// Customer is a Telegram user who talked to the bot.
type Customer struct {
	TgID      int64     `json:"tg_id"`
	Name      string    `json:"name"`
	Username  string    `json:"username,omitempty"`
	Orders    int       `json:"orders"`
	SpentRial int64     `json:"spent_rial"`
	Blocked   bool      `json:"blocked"`
	JoinedAt  time.Time `json:"joined_at"`
}

// Coupon is a percentage discount code.
type Coupon struct {
	Code       string    `json:"code"`
	PercentOff int       `json:"percent_off"`
	MaxUses    int       `json:"max_uses"`
	Uses       int       `json:"uses"`
	Active     bool      `json:"active"`
	CreatedAt  time.Time `json:"created_at"`
}

// Line is one product in an order, priced at checkout time.
type Line struct {
	ProductID string `json:"product_id"`
	Title     string `json:"title"`
	Quantity  int    `json:"quantity"`
	PriceRial int64  `json:"price_rial"`
}

// Change is one entry of an order's history.
type Change struct {
	Status string    `json:"status"`
	At     time.Time `json:"at"`
	Note   string    `json:"note,omitempty"`
}

// CustomerRef is the customer as embedded in an order row.
type CustomerRef struct {
	TgID int64  `json:"tg_id"`
	Name string `json:"name"`
}

// Order is a checkout.
type Order struct {
	Number       string      `json:"number"`
	Status       string      `json:"status"`
	Customer     CustomerRef `json:"customer"`
	Lines        []Line      `json:"lines"`
	ItemCount    int         `json:"item_count"`
	SubtotalRial int64       `json:"subtotal_rial"`
	DiscountRial int64       `json:"discount_rial"`
	ShippingRial int64       `json:"shipping_rial"`
	TotalRial    int64       `json:"total_rial"`
	RefundedRial int64       `json:"refunded_rial,omitempty"`
	Coupon       string      `json:"coupon,omitempty"`
	Carrier      string      `json:"carrier,omitempty"`
	TrackingCode string      `json:"tracking_code,omitempty"`
	TrackingURL  string      `json:"tracking_url,omitempty"`
	PlacedAt     time.Time   `json:"placed_at"`
	History      []Change    `json:"history"`
}

// Settings are the operator-tunable values pulled from the panel.
type Settings struct {
	StoreOpen            bool   `json:"store_open"`
	WelcomeText          string `json:"welcome_text"`
	ShippingFeeRial      int64  `json:"shipping_fee_rial"`
	FreeShippingOverRial int64  `json:"free_shipping_over_rial"`
	LowStockThreshold    int    `json:"low_stock_threshold"`
	MaxItemsPerOrder     int    `json:"max_items_per_order"`
	PaymentProvider      string `json:"payment_provider"`
}

// DefaultSettings mirror the defaults declared in schema.json, so the bot
// behaves the same before its first config pull.
func DefaultSettings() Settings {
	return Settings{
		StoreOpen:            true,
		WelcomeText:          "Welcome to the shop! Send /catalog to browse.",
		ShippingFeeRial:      500_000,
		FreeShippingOverRial: 10_000_000,
		LowStockThreshold:    5,
		MaxItemsPerOrder:     10,
		PaymentProvider:      "manual",
	}
}

// Store is the shop state: an in-memory model, optionally snapshotted to a
// JSON file after every change. Every mutation returns the domain events it
// caused; the caller hands them to the outbox.
type Store struct {
	mu        sync.Mutex
	path      string
	now       func() time.Time
	products  []*Product
	customers map[int64]*Customer
	coupons   map[string]*Coupon
	orders    []*Order // newest last
	nextOrder int
	nextProd  int
}

type snapshot struct {
	Products  []*Product  `json:"products"`
	Customers []*Customer `json:"customers"`
	Coupons   []*Coupon   `json:"coupons"`
	Orders    []*Order    `json:"orders"`
	NextOrder int         `json:"next_order"`
	NextProd  int         `json:"next_product"`
}

// OpenStore loads the snapshot at path, or seeds a demo catalog when path is
// empty or the file doesn't exist yet.
func OpenStore(path string, now func() time.Time) (*Store, error) {
	if now == nil {
		now = time.Now
	}
	s := &Store{path: path, now: now, customers: map[int64]*Customer{}, coupons: map[string]*Coupon{}}
	if path != "" {
		data, err := os.ReadFile(path)
		switch {
		case err == nil:
			var snap snapshot
			if err := json.Unmarshal(data, &snap); err != nil {
				return nil, fmt.Errorf("shop: read %s: %w", path, err)
			}
			s.products, s.orders = snap.Products, snap.Orders
			s.nextOrder, s.nextProd = snap.NextOrder, snap.NextProd
			for _, c := range snap.Customers {
				s.customers[c.TgID] = c
			}
			for _, c := range snap.Coupons {
				s.coupons[c.Code] = c
			}
			return s, nil
		case !errors.Is(err, os.ErrNotExist):
			return nil, err
		}
	}
	s.seed()
	return s, s.save()
}

func (s *Store) seed() {
	t := s.now()
	for _, p := range []Product{
		{Title: "Logo hoodie", Category: "apparel", PriceRial: 18_500_000, Stock: 24},
		{Title: "Cotton tee", Category: "apparel", PriceRial: 6_900_000, Stock: 60},
		{Title: "Canvas tote", Category: "accessories", PriceRial: 4_200_000, Stock: 3},
		{Title: "Sticker pack", Category: "stationery", PriceRial: 900_000, Stock: 150},
		{Title: "Dotted notebook", Category: "stationery", PriceRial: 2_400_000, Stock: 40},
		{Title: "Wallpaper bundle", Category: "digital", PriceRial: 1_500_000, Stock: 9999},
	} {
		s.nextProd++
		p.ID = fmt.Sprintf("p%d", s.nextProd)
		p.Active, p.UpdatedAt = true, t
		s.products = append(s.products, &p)
	}
	s.coupons["WELCOME10"] = &Coupon{Code: "WELCOME10", PercentOff: 10, Active: true, CreatedAt: t}
	s.coupons["VIP25"] = &Coupon{Code: "VIP25", PercentOff: 25, MaxUses: 20, Active: true, CreatedAt: t}
}

// save writes the snapshot atomically. Caller holds mu (or is the
// constructor).
func (s *Store) save() error {
	if s.path == "" {
		return nil
	}
	snap := snapshot{Products: s.products, Orders: s.orders, NextOrder: s.nextOrder, NextProd: s.nextProd}
	for _, c := range s.customers {
		snap.Customers = append(snap.Customers, c)
	}
	for _, c := range s.coupons {
		snap.Coupons = append(snap.Coupons, c)
	}
	data, err := json.Marshal(snap)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// Fact is a domain event produced by a mutation. The outbox turns it into a
// signed panel event.
type Fact struct {
	Type   string
	Key    string // stable per real-world occurrence -> idempotency key
	UserID int64
	Title  string
	Fields map[string]any
}

// --- products ---

// ProductFilter selects catalog rows.
type ProductFilter struct {
	Category string
	Stock    string // "low" | "out" | ""
	Query    string
	LowAt    int
}

// Products returns a copy of the catalog in insertion order.
func (s *Store) Products(f ProductFilter) []Product {
	s.mu.Lock()
	defer s.mu.Unlock()
	q := strings.ToLower(f.Query)
	out := []Product{}
	for _, p := range s.products {
		if f.Category != "" && p.Category != f.Category {
			continue
		}
		if f.Stock == "out" && p.Stock > 0 {
			continue
		}
		if f.Stock == "low" && (p.Stock == 0 || p.Stock > f.LowAt) {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(p.Title), q) {
			continue
		}
		out = append(out, *p)
	}
	return out
}

// Product returns one product by id.
func (s *Store) Product(id string) (Product, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.product(id)
	if p == nil {
		return Product{}, ErrNotFound
	}
	return *p, nil
}

func (s *Store) product(id string) *Product {
	for _, p := range s.products {
		if p.ID == id {
			return p
		}
	}
	return nil
}

// CreateProduct adds a product and assigns its id.
func (s *Store) CreateProduct(p Product) (Product, error) {
	if strings.TrimSpace(p.Title) == "" {
		return Product{}, fmt.Errorf("%w: title is required", ErrInvalid)
	}
	if p.PriceRial < 0 || p.Stock < 0 {
		return Product{}, fmt.Errorf("%w: price and stock must not be negative", ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextProd++
	p.ID = fmt.Sprintf("p%d", s.nextProd)
	p.Sold = 0
	p.UpdatedAt = s.now()
	s.products = append(s.products, &p)
	return p, s.save()
}

// ProductPatch carries only the fields the operator changed.
type ProductPatch struct {
	Title       *string `json:"title"`
	PriceRial   *int64  `json:"price_rial"`
	Description *string `json:"description"`
	Active      *bool   `json:"active"`
}

// UpdateProduct applies a partial update.
func (s *Store) UpdateProduct(id string, patch ProductPatch) (Product, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.product(id)
	if p == nil {
		return Product{}, ErrNotFound
	}
	if patch.Title != nil {
		if strings.TrimSpace(*patch.Title) == "" {
			return Product{}, fmt.Errorf("%w: title must not be empty", ErrInvalid)
		}
		p.Title = *patch.Title
	}
	if patch.PriceRial != nil {
		if *patch.PriceRial < 0 {
			return Product{}, fmt.Errorf("%w: price must not be negative", ErrInvalid)
		}
		p.PriceRial = *patch.PriceRial
	}
	if patch.Description != nil {
		p.Description = *patch.Description
	}
	if patch.Active != nil {
		p.Active = *patch.Active
	}
	p.UpdatedAt = s.now()
	return *p, s.save()
}

// Restock adds units to a product.
func (s *Store) Restock(id string, qty int) (Product, error) {
	if qty < 1 {
		return Product{}, fmt.Errorf("%w: quantity must be at least 1", ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.product(id)
	if p == nil {
		return Product{}, ErrNotFound
	}
	p.Stock += qty
	p.UpdatedAt = s.now()
	return *p, s.save()
}

// --- customers ---

// Customers returns all customers, newest first. blocked is "yes", "no" or "".
func (s *Store) Customers(blocked string) []Customer {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []Customer{}
	for _, c := range s.customers {
		if (blocked == "yes" && !c.Blocked) || (blocked == "no" && c.Blocked) {
			continue
		}
		out = append(out, *c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].JoinedAt.After(out[j].JoinedAt) })
	return out
}

// Customer returns one customer.
func (s *Store) Customer(id int64) (Customer, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.customers[id]
	if !ok {
		return Customer{}, ErrNotFound
	}
	return *c, nil
}

// Touch registers a customer the first time they talk to the bot, and keeps
// their display name current afterwards.
func (s *Store) Touch(id int64, name, username string) (Customer, []Fact, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c, ok := s.customers[id]; ok {
		if name != "" && (c.Name != name || c.Username != username) {
			c.Name, c.Username = name, username
			return *c, nil, s.save()
		}
		return *c, nil, nil
	}
	c := &Customer{TgID: id, Name: name, Username: username, JoinedAt: s.now()}
	s.customers[id] = c
	facts := []Fact{{
		Type: "customer.joined", Key: fmt.Sprintf("customer:%d:joined", id), UserID: id,
		Title: fmt.Sprintf("%s started the bot", name),
	}}
	return *c, facts, s.save()
}

// SetBlocked blocks or unblocks a customer.
func (s *Store) SetBlocked(id int64, blocked bool) (Customer, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.customers[id]
	if !ok {
		return Customer{}, ErrNotFound
	}
	c.Blocked = blocked
	return *c, s.save()
}

// --- coupons ---

// Coupons returns all coupons, newest first.
func (s *Store) Coupons() []Coupon {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := []Coupon{}
	for _, c := range s.coupons {
		out = append(out, *c)
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].Code < out[j].Code
	})
	return out
}

func normCode(code string) string { return strings.ToUpper(strings.TrimSpace(code)) }

func validCode(code string) bool {
	if len(code) < 3 || len(code) > 32 {
		return false
	}
	for _, r := range code {
		if !(r >= 'A' && r <= 'Z' || r >= '0' && r <= '9') {
			return false
		}
	}
	return true
}

// CreateCoupon adds a coupon. Codes are case-insensitive and unique.
func (s *Store) CreateCoupon(c Coupon) (Coupon, error) {
	c.Code = normCode(c.Code)
	switch {
	case !validCode(c.Code):
		return Coupon{}, fmt.Errorf("%w: code must be 3-32 letters or digits", ErrInvalid)
	case c.PercentOff < 1 || c.PercentOff > 90:
		return Coupon{}, fmt.Errorf("%w: percent_off must be 1-90", ErrInvalid)
	case c.MaxUses < 0:
		return Coupon{}, fmt.Errorf("%w: max_uses must not be negative", ErrInvalid)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.coupons[c.Code]; ok {
		return Coupon{}, ErrExists
	}
	c.Uses, c.CreatedAt = 0, s.now()
	s.coupons[c.Code] = &c
	return c, s.save()
}

// CouponPatch carries only the fields the operator changed.
type CouponPatch struct {
	PercentOff *int  `json:"percent_off"`
	MaxUses    *int  `json:"max_uses"`
	Active     *bool `json:"active"`
}

// UpdateCoupon applies a partial update.
func (s *Store) UpdateCoupon(code string, patch CouponPatch) (Coupon, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.coupons[normCode(code)]
	if !ok {
		return Coupon{}, ErrNotFound
	}
	if patch.PercentOff != nil {
		if *patch.PercentOff < 1 || *patch.PercentOff > 90 {
			return Coupon{}, fmt.Errorf("%w: percent_off must be 1-90", ErrInvalid)
		}
		c.PercentOff = *patch.PercentOff
	}
	if patch.MaxUses != nil {
		if *patch.MaxUses < 0 {
			return Coupon{}, fmt.Errorf("%w: max_uses must not be negative", ErrInvalid)
		}
		c.MaxUses = *patch.MaxUses
	}
	if patch.Active != nil {
		c.Active = *patch.Active
	}
	return *c, s.save()
}

// --- orders ---

// OrderFilter selects order rows.
type OrderFilter struct {
	Status string
	Query  string
	TgID   int64
}

// Orders returns matching orders, newest first.
func (s *Store) Orders(f OrderFilter) []Order {
	s.mu.Lock()
	defer s.mu.Unlock()
	q := strings.ToLower(f.Query)
	out := []Order{}
	for i := len(s.orders) - 1; i >= 0; i-- {
		o := s.orders[i]
		if f.Status != "" && o.Status != f.Status {
			continue
		}
		if f.TgID != 0 && o.Customer.TgID != f.TgID {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(o.Number), q) &&
			!strings.Contains(strings.ToLower(o.Customer.Name), q) {
			continue
		}
		out = append(out, *o)
	}
	return out
}

// Summary is shown on the dashboard through the orders list response.
type Summary struct {
	RevenueRial int64 `json:"revenue_rial"`
	ToShip      int   `json:"to_ship"`
	Pending     int   `json:"pending"`
}

// Summary computes revenue (paid and later, minus refunds) and queue sizes.
func (s *Store) Summary() Summary {
	s.mu.Lock()
	defer s.mu.Unlock()
	var sum Summary
	for _, o := range s.orders {
		switch o.Status {
		case StatusPending:
			sum.Pending++
		case StatusPaid:
			sum.ToShip++
			sum.RevenueRial += o.TotalRial
		case StatusShipped, StatusDelivered:
			sum.RevenueRial += o.TotalRial
		case StatusRefunded:
			sum.RevenueRial += o.TotalRial - o.RefundedRial
		}
	}
	return sum
}

// Order returns one order by number.
func (s *Store) Order(number string) (Order, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	o := s.order(number)
	if o == nil {
		return Order{}, ErrNotFound
	}
	return *o, nil
}

func (s *Store) order(number string) *Order {
	for _, o := range s.orders {
		if o.Number == number {
			return o
		}
	}
	return nil
}

// Item is one requested product in a checkout.
type Item struct {
	ProductID string
	Quantity  int
}

// PlaceOrder checks out items for a customer: validates stock and the
// coupon, reserves stock and prices the order with the current settings.
// It is all-or-nothing: on any error nothing changes.
func (s *Store) PlaceOrder(tgID int64, items []Item, coupon string, set Settings) (Order, []Fact, error) {
	if !set.StoreOpen {
		return Order{}, nil, ErrStoreClosed
	}
	if len(items) == 0 {
		return Order{}, nil, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	cust, ok := s.customers[tgID]
	if !ok {
		return Order{}, nil, ErrNotFound
	}
	if cust.Blocked {
		return Order{}, nil, ErrBlocked
	}

	var (
		lines []Line
		units int
		sub   int64
		want  = map[string]int{}
	)
	for _, it := range items {
		p := s.product(it.ProductID)
		if p == nil || !p.Active || it.Quantity < 1 {
			return Order{}, nil, fmt.Errorf("%w: product %q", ErrInvalid, it.ProductID)
		}
		want[p.ID] += it.Quantity
		if want[p.ID] > p.Stock {
			return Order{}, nil, fmt.Errorf("%w: %s", ErrOutOfStock, p.Title)
		}
		units += it.Quantity
		sub += p.PriceRial * int64(it.Quantity)
		lines = append(lines, Line{ProductID: p.ID, Title: p.Title, Quantity: it.Quantity, PriceRial: p.PriceRial})
	}
	if set.MaxItemsPerOrder > 0 && units > set.MaxItemsPerOrder {
		return Order{}, nil, fmt.Errorf("%w: at most %d units per order", ErrInvalid, set.MaxItemsPerOrder)
	}

	var discount int64
	var cp *Coupon
	if code := normCode(coupon); code != "" {
		cp = s.coupons[code]
		if cp == nil || !cp.Active || (cp.MaxUses > 0 && cp.Uses >= cp.MaxUses) {
			return Order{}, nil, ErrCouponInvalid
		}
		discount = sub * int64(cp.PercentOff) / 100
	}
	shipping := set.ShippingFeeRial
	if set.FreeShippingOverRial > 0 && sub-discount >= set.FreeShippingOverRial {
		shipping = 0
	}

	// Validation passed: commit.
	now := s.now()
	var facts []Fact
	for _, l := range lines {
		p := s.product(l.ProductID)
		before := p.Stock
		p.Stock -= l.Quantity
		p.Sold += l.Quantity
		p.UpdatedAt = now
		if before > set.LowStockThreshold && p.Stock <= set.LowStockThreshold {
			facts = append(facts, Fact{
				Type: "stock.low", Key: fmt.Sprintf("stock:%s:low:%d", p.ID, p.Sold),
				Title:  fmt.Sprintf("%s is down to %d", p.Title, p.Stock),
				Fields: map[string]any{"product_id": p.ID, "stock": p.Stock},
			})
		}
	}
	if cp != nil {
		cp.Uses++
	}
	s.nextOrder++
	o := &Order{
		Number:       fmt.Sprintf("SO-%04d", 1000+s.nextOrder),
		Status:       StatusPending,
		Customer:     CustomerRef{TgID: cust.TgID, Name: cust.Name},
		Lines:        lines,
		ItemCount:    units,
		SubtotalRial: sub,
		DiscountRial: discount,
		ShippingRial: shipping,
		TotalRial:    sub - discount + shipping,
		PlacedAt:     now,
		History:      []Change{{Status: StatusPending, At: now}},
	}
	if cp != nil {
		o.Coupon = cp.Code
	}
	cust.Orders++
	s.orders = append(s.orders, o)
	facts = append([]Fact{orderFact(o, "order.placed", fmt.Sprintf("%s placed %s", cust.Name, o.Number))}, facts...)
	return *o, facts, s.save()
}

func orderFact(o *Order, typ, title string) Fact {
	return Fact{
		Type: typ, Key: fmt.Sprintf("order:%s:%s", o.Number, typ), UserID: o.Customer.TgID, Title: title,
		Fields: map[string]any{"order": o.Number, "total_rial": o.TotalRial, "items": o.ItemCount},
	}
}

// Transition is a status change request with its optional data.
type Transition struct {
	To           string
	Note         string
	Carrier      string
	TrackingCode string
	RefundRial   int64
}

var trackingURLs = map[string]string{
	"post":    "https://tracking.post.ir/?id=%s",
	"tipax":   "https://tipaxco.com/tracking?code=%s",
	"courier": "",
}

// Move changes an order's status if the state machine allows it.
// Cancelling restores reserved stock; payment credits the customer's spend.
func (s *Store) Move(number string, t Transition) (Order, []Fact, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	o := s.order(number)
	if o == nil {
		return Order{}, nil, ErrNotFound
	}
	allowed := false
	for _, to := range transitions[o.Status] {
		allowed = allowed || to == t.To
	}
	if !allowed {
		return Order{}, nil, fmt.Errorf("%w: %s -> %s", ErrTransition, o.Status, t.To)
	}

	from := o.Status
	switch t.To {
	case StatusShipped:
		if _, ok := trackingURLs[t.Carrier]; !ok || strings.TrimSpace(t.TrackingCode) == "" {
			return Order{}, nil, fmt.Errorf("%w: carrier and tracking_code required", ErrInvalid)
		}
		o.Carrier, o.TrackingCode = t.Carrier, strings.TrimSpace(t.TrackingCode)
		if f := trackingURLs[t.Carrier]; f != "" {
			o.TrackingURL = fmt.Sprintf(f, o.TrackingCode)
		}
	case StatusRefunded:
		if t.RefundRial < 1 || t.RefundRial > o.TotalRial {
			return Order{}, nil, fmt.Errorf("%w: refund must be between 1 and %d", ErrInvalid, o.TotalRial)
		}
		o.RefundedRial = t.RefundRial
	}

	c := s.customers[o.Customer.TgID]
	switch {
	case t.To == StatusPaid && c != nil:
		c.SpentRial += o.TotalRial
	case t.To == StatusCancelled:
		for _, l := range o.Lines {
			if p := s.product(l.ProductID); p != nil {
				p.Stock += l.Quantity
				p.Sold -= l.Quantity
			}
		}
		if cp := s.coupons[o.Coupon]; cp != nil && cp.Uses > 0 {
			cp.Uses--
		}
		if from == StatusPaid && c != nil {
			c.SpentRial -= o.TotalRial
		}
	case t.To == StatusRefunded && c != nil:
		c.SpentRial -= t.RefundRial
	}

	o.Status = t.To
	o.History = append(o.History, Change{Status: t.To, At: s.now(), Note: t.Note})
	f := orderFact(o, "order."+t.To, fmt.Sprintf("%s %s", o.Number, t.To))
	switch t.To {
	case StatusShipped:
		f.Fields["carrier"], f.Fields["tracking_code"] = o.Carrier, o.TrackingCode
	case StatusRefunded:
		f.Fields["refunded_rial"] = o.RefundedRial
	case StatusCancelled:
		if t.Note != "" {
			f.Fields["reason"] = t.Note
		}
	}
	return *o, []Fact{f}, s.save()
}
