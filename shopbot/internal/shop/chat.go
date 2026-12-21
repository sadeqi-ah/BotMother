package shop

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

const helpText = `Commands:
/catalog - see what's on sale
/buy <product> [qty] [coupon] - order, e.g. /buy p2 2 WELCOME10
/orders - your recent orders
/help - this message`

// Reply answers one chat message from a customer. It is the whole bot
// conversation, kept free of Telegram types so it can be tested directly.
func (s *Server) Reply(tgID int64, name, username, text string) string {
	cust, facts, err := s.store.Touch(tgID, name, username)
	s.out.add(facts...)
	if err != nil {
		s.log.Error("touch customer", "err", err)
	}
	if cust.Blocked {
		return "Sorry, your account can't place orders. Contact support."
	}

	fields := strings.Fields(text)
	if len(fields) == 0 {
		return helpText
	}
	// "/buy@MyShopBot" in groups -> "/buy"
	cmd, _, _ := strings.Cut(strings.ToLower(fields[0]), "@")
	args := fields[1:]
	set := s.settings()

	switch cmd {
	case "/start":
		return set.WelcomeText + "\n\n" + helpText
	case "/catalog":
		return s.catalogText(set)
	case "/buy":
		return s.buy(tgID, args, set)
	case "/orders":
		return s.ordersText(tgID)
	default:
		return helpText
	}
}

func (s *Server) catalogText(set Settings) string {
	if !set.StoreOpen {
		return "The store is closed right now. Please check back later."
	}
	var b strings.Builder
	b.WriteString("On sale now:\n")
	n := 0
	for _, p := range s.store.Products(ProductFilter{}) {
		if !p.Active {
			continue
		}
		n++
		stock := "in stock"
		switch {
		case p.Stock == 0:
			stock = "sold out"
		case p.Stock <= set.LowStockThreshold:
			stock = fmt.Sprintf("only %d left", p.Stock)
		}
		fmt.Fprintf(&b, "\n%s  %s - %s rial (%s)", p.ID, p.Title, rial(p.PriceRial), stock)
	}
	if n == 0 {
		return "Nothing is on sale right now."
	}
	b.WriteString("\n\nOrder with /buy <product> [qty], e.g. /buy p2 1")
	return b.String()
}

func (s *Server) buy(tgID int64, args []string, set Settings) string {
	if len(args) == 0 {
		return "Which product? e.g. /buy p2 1. Send /catalog to see ids."
	}
	qty := 1
	coupon := ""
	if len(args) > 1 {
		n, err := strconv.Atoi(args[1])
		if err != nil || n < 1 {
			return "Quantity must be a positive number, e.g. /buy p2 2"
		}
		qty = n
	}
	if len(args) > 2 {
		coupon = args[2]
	}
	o, facts, err := s.store.PlaceOrder(tgID, []Item{{ProductID: strings.ToLower(args[0]), Quantity: qty}}, coupon, set)
	s.out.add(facts...)
	switch {
	case errors.Is(err, ErrStoreClosed):
		return "The store is closed right now. Please check back later."
	case errors.Is(err, ErrOutOfStock):
		return "Sorry, there isn't enough stock for that."
	case errors.Is(err, ErrCouponInvalid):
		return "That coupon isn't valid."
	case errors.Is(err, ErrInvalid):
		return "I couldn't place that order: " + strings.TrimPrefix(err.Error(), ErrInvalid.Error()+": ")
	case err != nil:
		s.log.Error("place order", "err", err)
		return "Something went wrong. Please try again."
	}

	var b strings.Builder
	fmt.Fprintf(&b, "Order %s received.\n", o.Number)
	for _, l := range o.Lines {
		fmt.Fprintf(&b, "%d x %s - %s rial\n", l.Quantity, l.Title, rial(l.PriceRial*int64(l.Quantity)))
	}
	if o.DiscountRial > 0 {
		fmt.Fprintf(&b, "Discount (%s): -%s rial\n", o.Coupon, rial(o.DiscountRial))
	}
	if o.ShippingRial > 0 {
		fmt.Fprintf(&b, "Shipping: %s rial\n", rial(o.ShippingRial))
	} else {
		b.WriteString("Shipping: free\n")
	}
	fmt.Fprintf(&b, "Total: %s rial\n\n", rial(o.TotalRial))
	if set.PaymentProvider == "manual" {
		b.WriteString("We'll confirm once your payment arrives.")
	} else {
		b.WriteString("A payment link will follow shortly.")
	}
	return b.String()
}

func (s *Server) ordersText(tgID int64) string {
	orders := s.store.Orders(OrderFilter{TgID: tgID})
	if len(orders) == 0 {
		return "You have no orders yet. Send /catalog to start."
	}
	var b strings.Builder
	b.WriteString("Your recent orders:\n")
	for i, o := range orders {
		if i == 5 {
			break
		}
		fmt.Fprintf(&b, "\n%s - %s - %s rial", o.Number, o.Status, rial(o.TotalRial))
		if o.TrackingCode != "" {
			fmt.Fprintf(&b, " (tracking %s)", o.TrackingCode)
		}
	}
	return b.String()
}

// rial formats an amount with thousands separators: 18500000 -> 18,500,000.
func rial(n int64) string {
	s := strconv.FormatInt(n, 10)
	neg := strings.HasPrefix(s, "-")
	s = strings.TrimPrefix(s, "-")
	var b strings.Builder
	for i, r := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(r)
	}
	if neg {
		return "-" + b.String()
	}
	return b.String()
}
