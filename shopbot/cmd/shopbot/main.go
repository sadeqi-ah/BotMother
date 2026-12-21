// Command shopbot is the BotMother Shop bot: a Telegram storefront managed from
// the BotMother panel. With SHOPBOT_TELEGRAM_TOKEN it serves real customers;
// without one it runs demo shoppers so the panel has live data. It is
// standalone and NOT imported by the panel (I10).
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/probe"
	"github.com/sadeqi-ah/botmother/shopbot/internal/shop"
)

func main() {
	var (
		addr     = flag.String("addr", envOr("SHOPBOT_ADDR", ":8082"), "listen address")
		botID    = flag.String("bot-id", envOr("SHOPBOT_BOT_ID", ""), "bot id issued by the panel (required)")
		secret   = flag.String("secret", envOr("SHOPBOT_SECRET", ""), "HMAC secret issued by the panel (required)")
		panelURL = flag.String("panel-url", envOr("SHOPBOT_PANEL_URL", ""), "panel base URL for events, heartbeats and config (empty disables)")
		baseURL  = flag.String("base-url", envOr("SHOPBOT_BASE_URL", "http://localhost:8082"), "URL the panel uses to reach this bot")
		dataDir  = flag.String("data-dir", envOr("SHOPBOT_DATA_DIR", ""), "directory for state.json and the config cache (empty = memory only)")
		tgAPI    = flag.String("telegram-api", envOr("SHOPBOT_TELEGRAM_API", ""), "Bot API base URL (default https://api.telegram.org)")
		simEvery = flag.Duration("simulate-every", 15*time.Second, "demo shopper interval when no Telegram token is set (0 disables)")
		health   = flag.Bool("healthcheck", false, "probe this process's /health on -addr and exit 0/1 (container HEALTHCHECK)")
	)
	flag.Parse()
	if *health {
		if err := probe.Local(*addr, "/health"); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	// The token is read from the environment only, so it never shows up in
	// the process list.
	token := os.Getenv("SHOPBOT_TELEGRAM_TOKEN")

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	if *botID == "" || *secret == "" {
		logger.Error("bot id and secret are required: create the bot in the panel's Connect page, then set SHOPBOT_BOT_ID and SHOPBOT_SECRET")
		os.Exit(2)
	}

	var tg *shop.Telegram
	cfg := shop.Config{
		BotID: *botID, Secret: []byte(*secret), PanelURL: *panelURL,
		BaseURL: *baseURL, DataDir: *dataDir, Logger: logger,
	}
	if token != "" {
		tg = shop.NewTelegram(token, *tgAPI)
		cfg.Messenger = tg
	}
	srv, err := shop.New(cfg)
	if err != nil {
		logger.Error("shopbot config", "err", err)
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	srv.Run(ctx, *panelURL != "")
	switch {
	case tg != nil:
		go srv.ServeTelegram(ctx, tg)
	case *simEvery > 0:
		logger.Info("no Telegram token; running demo shoppers", "every", simEvery.String())
		go srv.Simulate(ctx, *simEvery)
	}

	httpSrv := &http.Server{Addr: *addr, Handler: srv.Handler(), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		logger.Info("shopbot listening", "addr", *addr, "bot_id", *botID)
		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server error", "err", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
