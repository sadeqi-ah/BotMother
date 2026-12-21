// Command fakebot is the reference bot implementation and conformance kit for
// the BotMother contract. It serves the documented schema + health, implements the
// downloads and products resources, verifies inbound HMAC, and emits signed
// events + heartbeats. It is standalone and NOT imported by the panel (I10).
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/sadeqi-ah/botmother/fakebot/internal/server"
)

func main() {
	var (
		addr      = flag.String("addr", envOr("FAKEBOT_ADDR", ":8081"), "listen address")
		botID     = flag.String("bot-id", envOr("FAKEBOT_BOT_ID", "bot_7"), "X-Bot-Id this bot signs with")
		secret    = flag.String("secret", envOr("FAKEBOT_SECRET", "test-secret-key"), "shared HMAC secret")
		panelURL  = flag.String("panel-url", envOr("FAKEBOT_PANEL_URL", ""), "panel base URL for outbound events/heartbeats (empty disables)")
		emitEvery = flag.Duration("emit-every", 10*time.Second, "event batch interval")
	)
	flag.Parse()

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	srv, err := server.New(server.Config{
		BotID:     *botID,
		Secret:    []byte(*secret),
		PanelURL:  *panelURL,
		EmitEvery: *emitEvery,
		Logger:    logger,
	})
	if err != nil {
		logger.Error("fakebot config", "err", err)
		os.Exit(1)
	}

	httpSrv := &http.Server{
		Addr:              *addr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	srv.StartEmitters(ctx)

	go func() {
		logger.Info("fakebot listening", "addr", *addr, "bot_id", *botID)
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
