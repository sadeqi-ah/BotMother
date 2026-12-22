package shop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
)

func (s *Server) routes() {
	b := s.bot
	b.HandleFunc("GET /shop/orders", s.listOrders)
	b.HandleFunc("GET /shop/orders/{id}", s.getOrder)
	b.HandleWriteFunc("POST /shop/orders/{id}/pay", s.moveOrder(StatusPaid))
	b.HandleWriteFunc("POST /shop/orders/{id}/ship", s.moveOrder(StatusShipped))
	b.HandleWriteFunc("POST /shop/orders/{id}/deliver", s.moveOrder(StatusDelivered))
	b.HandleWriteFunc("POST /shop/orders/{id}/cancel", s.moveOrder(StatusCancelled))
	b.HandleWriteFunc("POST /shop/orders/{id}/refund", s.moveOrder(StatusRefunded))

	b.HandleFunc("GET /shop/catalog", s.listCatalog)
	b.HandleFunc("GET /shop/catalog/{id}", s.getProduct)
	b.HandleWriteFunc("POST /shop/catalog", s.createProduct)
	b.HandleWriteFunc("PATCH /shop/catalog/{id}", s.updateProduct)
	b.HandleWriteFunc("POST /shop/catalog/{id}/restock", s.restock)

	b.HandleFunc("GET /shop/customers", s.listCustomers)
	b.HandleFunc("GET /shop/customers/{id}", s.getCustomer)
	b.HandleWriteFunc("POST /shop/customers/{id}/message", s.messageCustomer)
	b.HandleWriteFunc("POST /shop/customers/{id}/block", s.blockCustomer(true))
	b.HandleWriteFunc("POST /shop/customers/{id}/unblock", s.blockCustomer(false))

	b.HandleFunc("GET /shop/coupons", s.listCoupons)
	b.HandleWriteFunc("POST /shop/coupons", s.createCoupon)
	b.HandleWriteFunc("PATCH /shop/coupons/{id}", s.updateCoupon)

	b.HandleWriteFunc("POST /shop/broadcast", s.broadcast)
}

// fail maps a domain error onto the panel error envelope.
func fail(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrNotFound):
		botsdk.WriteError(w, http.StatusNotFound, "not_found", err.Error(), false)
	case errors.Is(err, ErrTransition):
		botsdk.WriteError(w, http.StatusConflict, "invalid_transition", err.Error(), false)
	case errors.Is(err, ErrExists):
		botsdk.WriteError(w, http.StatusConflict, "already_exists", err.Error(), false)
	case errors.Is(err, ErrOutOfStock), errors.Is(err, ErrStoreClosed), errors.Is(err, ErrBlocked):
		botsdk.WriteError(w, http.StatusConflict, "unavailable", err.Error(), false)
	case errors.Is(err, ErrInvalid), errors.Is(err, ErrCouponInvalid):
		botsdk.WriteError(w, http.StatusBadRequest, "invalid", err.Error(), false)
	case errors.Is(err, ErrNoTelegram):
		botsdk.WriteError(w, http.StatusServiceUnavailable, "telegram_unavailable", err.Error(), false)
	default:
		botsdk.WriteError(w, http.StatusInternalServerError, "internal", "internal error", true)
	}
}

// decode reads an optional JSON body: an empty body leaves v untouched
// (actions without an input_schema post nothing).
func decode(r *http.Request, v any) error {
	err := json.NewDecoder(r.Body).Decode(v)
	if err == nil || errors.Is(err, io.EOF) {
		return nil
	}
	return fmt.Errorf("%w: body is not valid JSON", ErrInvalid)
}

// --- orders ---

type ordersResp struct {
	Orders     []Order `json:"orders"`
	NextCursor *string `json:"next_cursor"`
	Summary    Summary `json:"summary"`
}

func (s *Server) listOrders(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	all := s.store.Orders(OrderFilter{Status: q.Get("status"), Query: q.Get("q")})
	offset, limit := botsdk.Page(r, 25, 200)
	resp := ordersResp{Summary: s.store.Summary()}
	resp.Orders, resp.NextCursor = botsdk.Slice(all, offset, limit)
	botsdk.WriteJSON(w, http.StatusOK, resp)
}

func (s *Server) getOrder(w http.ResponseWriter, r *http.Request) {
	o, err := s.store.Order(r.PathValue("id"))
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, o)
}

type moveBody struct {
	Reason       string `json:"reason"`
	Carrier      string `json:"carrier"`
	TrackingCode string `json:"tracking_code"`
	Notify       *bool  `json:"notify"`
	AmountRial   int64  `json:"amount_rial"`
}

func (s *Server) moveOrder(to string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body moveBody
		if err := decode(r, &body); err != nil {
			fail(w, err)
			return
		}
		o, facts, err := s.store.Move(r.PathValue("id"), Transition{
			To: to, Note: body.Reason, Carrier: body.Carrier,
			TrackingCode: body.TrackingCode, RefundRial: body.AmountRial,
		})
		if err != nil {
			fail(w, err)
			return
		}
		s.out.add(facts...)
		if msg := customerNotice(o); msg != "" && wantsNotice(to, body.Notify) {
			s.notify(o.Customer.TgID, msg)
		}
		botsdk.WriteJSON(w, http.StatusOK, o)
	}
}

// wantsNotice: shipping declares an opt-in "notify" switch, and a form only
// sends a boolean when it is on (an off switch posts nothing), so shipping
// notifies on an explicit true only. Other moves have no switch and always
// notify.
func wantsNotice(to string, notify *bool) bool {
	if to == StatusShipped {
		return notify != nil && *notify
	}
	return true
}

func customerNotice(o Order) string {
	switch o.Status {
	case StatusPaid:
		return fmt.Sprintf("Payment for %s confirmed. We're packing it now.", o.Number)
	case StatusShipped:
		msg := fmt.Sprintf("%s is on its way with %s. Tracking code: %s", o.Number, o.Carrier, o.TrackingCode)
		if o.TrackingURL != "" {
			msg += "\n" + o.TrackingURL
		}
		return msg
	case StatusDelivered:
		return fmt.Sprintf("%s was delivered. Enjoy!", o.Number)
	case StatusCancelled:
		return fmt.Sprintf("%s was cancelled.", o.Number)
	case StatusRefunded:
		return fmt.Sprintf("We refunded %s rial for %s.", rial(o.RefundedRial), o.Number)
	}
	return ""
}

// --- catalog ---

type catalogResp struct {
	Data struct {
		Products []Product `json:"products"`
	} `json:"data"`
	NextCursor *string `json:"next_cursor"`
}

func (s *Server) listCatalog(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	all := s.store.Products(ProductFilter{
		Category: q.Get("category"), Stock: q.Get("stock"), Query: q.Get("q"),
		LowAt: s.settings().LowStockThreshold,
	})
	offset, limit := botsdk.Page(r, 25, 200)
	var resp catalogResp
	resp.Data.Products, resp.NextCursor = botsdk.Slice(all, offset, limit)
	botsdk.WriteJSON(w, http.StatusOK, resp)
}

func (s *Server) getProduct(w http.ResponseWriter, r *http.Request) {
	p, err := s.store.Product(r.PathValue("id"))
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, p)
}

func (s *Server) createProduct(w http.ResponseWriter, r *http.Request) {
	p := Product{Active: true}
	if err := decode(r, &p); err != nil {
		fail(w, err)
		return
	}
	switch p.Category {
	case "apparel", "accessories", "stationery", "digital":
	default:
		fail(w, fmt.Errorf("%w: unknown category %q", ErrInvalid, p.Category))
		return
	}
	p, err := s.store.CreateProduct(p)
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, p)
}

func (s *Server) updateProduct(w http.ResponseWriter, r *http.Request) {
	var patch ProductPatch
	if err := decode(r, &patch); err != nil {
		fail(w, err)
		return
	}
	p, err := s.store.UpdateProduct(r.PathValue("id"), patch)
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, p)
}

func (s *Server) restock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Quantity int `json:"quantity"`
	}
	if err := decode(r, &body); err != nil {
		fail(w, err)
		return
	}
	p, err := s.store.Restock(r.PathValue("id"), body.Quantity)
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, p)
}

// --- customers ---

// customersResp carries the total over every customer, ignoring filters, for the
// dashboard headline.
type customersResp struct {
	Customers []Customer `json:"customers"`
	Total     int        `json:"total"`
}

func (s *Server) listCustomers(w http.ResponseWriter, r *http.Request) {
	botsdk.WriteJSON(w, http.StatusOK, customersResp{
		Customers: s.store.Customers(r.URL.Query().Get("blocked")),
		Total:     len(s.store.Customers("")),
	})
}

func (s *Server) getCustomer(w http.ResponseWriter, r *http.Request) {
	id, err := pathTgID(r)
	if err != nil {
		fail(w, err)
		return
	}
	c, err := s.store.Customer(id)
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, c)
}

func pathTgID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0, ErrNotFound
	}
	return id, nil
}

func (s *Server) messageCustomer(w http.ResponseWriter, r *http.Request) {
	id, err := pathTgID(r)
	if err != nil {
		fail(w, err)
		return
	}
	var body struct {
		Text string `json:"text"`
	}
	if err := decode(r, &body); err != nil {
		fail(w, err)
		return
	}
	if body.Text == "" {
		fail(w, fmt.Errorf("%w: text is required", ErrInvalid))
		return
	}
	if _, err := s.store.Customer(id); err != nil {
		fail(w, err)
		return
	}
	// Synchronous on purpose: the operator should see whether it arrived.
	if err := s.msg.Send(r.Context(), id, body.Text); err != nil {
		if errors.Is(err, ErrNoTelegram) {
			fail(w, err)
			return
		}
		botsdk.WriteError(w, http.StatusBadGateway, "telegram_error", err.Error(), true)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, map[string]bool{"delivered": true})
}

func (s *Server) blockCustomer(blocked bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := pathTgID(r)
		if err != nil {
			fail(w, err)
			return
		}
		c, err := s.store.SetBlocked(id, blocked)
		if err != nil {
			fail(w, err)
			return
		}
		botsdk.WriteJSON(w, http.StatusOK, c)
	}
}

// --- coupons ---

func (s *Server) listCoupons(w http.ResponseWriter, _ *http.Request) {
	botsdk.WriteJSON(w, http.StatusOK, map[string]any{"coupons": s.store.Coupons()})
}

func (s *Server) createCoupon(w http.ResponseWriter, r *http.Request) {
	c := Coupon{Active: true}
	if err := decode(r, &c); err != nil {
		fail(w, err)
		return
	}
	c, err := s.store.CreateCoupon(c)
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, c)
}

func (s *Server) updateCoupon(w http.ResponseWriter, r *http.Request) {
	var patch CouponPatch
	if err := decode(r, &patch); err != nil {
		fail(w, err)
		return
	}
	c, err := s.store.UpdateCoupon(r.PathValue("id"), patch)
	if err != nil {
		fail(w, err)
		return
	}
	botsdk.WriteJSON(w, http.StatusOK, c)
}

// --- broadcast ---

// broadcast queues a message to every unblocked customer and answers at
// once: Telegram allows ~30 messages a second, so a large audience would
// outlast the panel's 20 s write timeout. The result arrives later as a
// broadcast.sent event.
func (s *Server) broadcast(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Text string `json:"text"`
	}
	if err := decode(r, &body); err != nil {
		fail(w, err)
		return
	}
	if body.Text == "" {
		fail(w, fmt.Errorf("%w: text is required", ErrInvalid))
		return
	}
	if _, ok := s.msg.(noTelegram); ok {
		fail(w, ErrNoTelegram)
		return
	}
	audience := s.store.Customers("no")
	// The idempotency key names this broadcast, so its event is stored once
	// even if the panel retries the request.
	key := "broadcast:" + r.Header.Get("X-Idempotency-Key")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		defer cancel()
		sent, failed := 0, 0
		tick := time.NewTicker(40 * time.Millisecond)
		defer tick.Stop()
		for _, c := range audience {
			<-tick.C
			if err := s.msg.Send(ctx, c.TgID, body.Text); err != nil {
				failed++
				continue
			}
			sent++
		}
		s.out.add(Fact{
			Type: "broadcast.sent", Key: key,
			Title:  fmt.Sprintf("Broadcast reached %d of %d customers", sent, len(audience)),
			Fields: map[string]any{"sent": sent, "failed": failed},
		})
	}()
	botsdk.WriteJSON(w, http.StatusAccepted, map[string]int{"queued": len(audience)})
}
