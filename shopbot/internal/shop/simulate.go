package shop

import (
	"context"
	"math/rand/v2"
	"time"
)

var shoppers = []struct {
	id   int64
	name string
}{
	{900000001, "Sara Ahmadi"}, {900000002, "Reza Karimi"}, {900000003, "Maryam Hosseini"},
	{900000004, "Ali Rezaei"}, {900000005, "Neda Moradi"}, {900000006, "Omid Jafari"},
	{900000007, "Leila Sadeghi"}, {900000008, "Kian Rahimi"},
}

// Simulate plays demo shoppers through the real chat flow every interval,
// for running the shop without a Telegram token. Each tick either places
// an order (through Reply, exactly like a Telegram message would) or
// confirms payment for the oldest pending order, like a gateway callback.
// Shipping and everything after stay with the operator in the panel.
func (s *Server) Simulate(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if pending := s.store.Orders(OrderFilter{Status: StatusPending}); len(pending) > 0 && rand.IntN(3) == 0 {
			oldest := pending[len(pending)-1]
			o, facts, err := s.store.Move(oldest.Number, Transition{To: StatusPaid, Note: "gateway callback (simulated)"})
			if err == nil {
				s.out.add(facts...)
				s.log.Info("simulated payment", "order", o.Number)
			}
			continue
		}
		var onSale []Product
		for _, p := range s.store.Products(ProductFilter{}) {
			if p.Active && p.Stock > 0 {
				onSale = append(onSale, p)
			}
		}
		if len(onSale) == 0 {
			continue
		}
		who := shoppers[rand.IntN(len(shoppers))]
		p := onSale[rand.IntN(len(onSale))]
		cmd := "/buy " + p.ID + " " + []string{"1", "1", "2"}[rand.IntN(3)]
		if rand.IntN(4) == 0 {
			cmd += " WELCOME10"
		}
		s.Reply(who.id, who.name, "", cmd)
		s.log.Info("simulated message", "from", who.name, "text", cmd)
	}
}
