package botsdk_test

import (
	"context"
	"net/http"
	"os"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
)

type order struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

// A minimal bot: one paginated resource, one row action, events, heartbeats
// and settings. schema.json declares the same paths (docs/06).
func Example() {
	schema, _ := os.ReadFile("schema.json")
	bot, err := botsdk.New(botsdk.Options{
		BotID:           os.Getenv("BOTMOTHER_BOT_ID"),
		Secret:          []byte(os.Getenv("BOTMOTHER_SECRET")),
		Schema:          schema,
		PanelURL:        os.Getenv("BOTMOTHER_PANEL_URL"),
		ConfigCachePath: "/var/lib/mybot/config.json",
	})
	if err != nil {
		panic(err)
	}

	orders := []order{{ID: "o1", Status: "paid"}}

	// Reads: signature-verified.
	bot.HandleFunc("GET /orders", func(w http.ResponseWriter, r *http.Request) {
		offset, limit := botsdk.Page(r, 50, 200)
		items, next := botsdk.Slice(orders, offset, limit)
		botsdk.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": next})
	})
	// Writes and actions: verified, plus X-Idempotency-Key replay protection.
	bot.HandleWriteFunc("POST /orders/{id}/refund", func(w http.ResponseWriter, r *http.Request) {
		botsdk.WriteJSON(w, http.StatusOK, order{ID: r.PathValue("id"), Status: "refunded"})
	})

	ctx := context.Background()
	go bot.RunConfig(ctx) // pulls settings every 60 s; read bot.Config() per job
	go bot.RunHeartbeats(ctx, func() []botsdk.Node {
		return []botsdk.Node{{NodeID: "main", Role: "worker", Capacity: 4}}
	})
	_, _ = bot.Emit(ctx, botsdk.Event{
		Type:           "order.paid",
		IdempotencyKey: "telegram:update:5521",
		Payload:        botsdk.Payload{Title: "Order o1 paid", Fields: map[string]any{"amount": 120000}},
	})

	_ = http.ListenAndServe(":8080", bot.Handler())
}
