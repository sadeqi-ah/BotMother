// Command panel is the BotMother control-plane server: one binary that serves
// the admin API, the bot-facing contract endpoints, and the embedded frontend.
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

	"github.com/sadeqi-ah/botmother/panel/internal/api/admin"
	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/cache"
	"github.com/sadeqi-ah/botmother/panel/internal/config"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store"
	"github.com/sadeqi-ah/botmother/panel/internal/web"
)

func main() {
	seedOnly := flag.Bool("seed-only", false, "run migrations + bootstrap admin, then exit")
	flag.Parse()

	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cfg, err := config.Load()
	if err != nil {
		logger.Error("config load failed", "err", err)
		os.Exit(1)
	}

	// Migrations run embedded at start (idempotent).
	if err := store.Migrate(cfg.DatabaseURL); err != nil {
		logger.Error("migrate failed", "err", err)
		os.Exit(1)
	}

	ctx := context.Background()
	st, err := store.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		logger.Error("store open failed", "err", err)
		os.Exit(1)
	}
	defer st.Close()

	// Bootstrap the first admin when the DB has no users (gap A).
	if created, err := st.BootstrapAdmin(ctx, cfg.BootstrapAdminEmail, cfg.BootstrapAdminPassword); err != nil {
		logger.Error("bootstrap admin failed", "err", err)
		os.Exit(1)
	} else if created {
		logger.Info("bootstrap admin created", "email", cfg.BootstrapAdminEmail)
	}

	if *seedOnly {
		logger.Info("seed-only complete")
		return
	}

	handler := buildRouter(cfg, st, logger)
	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		logger.Info("panel listening", "addr", cfg.HTTPAddr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server error", "err", err)
			os.Exit(1)
		}
	}()

	sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	<-sigCtx.Done()

	logger.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("shutdown error", "err", err)
	}
}

func buildRouter(cfg *config.Config, st *store.Store, logger *slog.Logger) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})

	authH := &admin.AuthHandler{
		Store:        st.Q,
		SessionTTL:   cfg.SessionTTL,
		CookieDomain: cfg.CookieDomain,
		CookieSecure: cfg.CookieSecure,
	}
	botH := &admin.BotHandler{Store: st.Q}

	var redisCache cache.Cacher
	if c, err := cache.New(cfg.RedisURL, logger); err != nil {
		logger.Warn("redis cache initialization failed, running without cache", "err", err)
	} else {
		redisCache = c
	}

	lifeH := &admin.LifecycleHandler{
		Store:        st.Q,
		EncKeys:      cfg.EncKeys,
		ActiveEncKey: cfg.ActiveEncKey,
		NewClient: func(baseURL, botID string, secret []byte) admin.BotCaller {
			return admin.WrapClient(botclient.New(baseURL, botID, secret))
		},
		Cache: redisCache,
	}

	// Public admin routes (no session required).
	mux.HandleFunc("POST /admin/login", authH.Login)
	mux.HandleFunc("POST /admin/logout", authH.Logout)

	// Authenticated admin routes, guarded by the session middleware.
	authed := httpx.RequireSession(st.Q)
	mux.Handle("GET /admin/me", authed(http.HandlerFunc(authH.Me)))
	mux.Handle("GET /admin/bots", authed(http.HandlerFunc(botH.List)))
	mux.Handle("GET /admin/bots/{id}", authed(http.HandlerFunc(lifeH.Get)))
	mux.Handle("GET /admin/bots/{id}/resources/{resource_id}", authed(http.HandlerFunc(lifeH.ListResource)))
	mux.Handle("GET /admin/bots/{id}/resources/{resource_id}/{row_id}", authed(http.HandlerFunc(lifeH.GetResourceDetail)))
	mux.Handle("POST /admin/bots", authed(http.HandlerFunc(lifeH.Register)))
	mux.Handle("POST /admin/bots/{id}/rotate-secret", authed(http.HandlerFunc(lifeH.RotateSecret)))
	mux.Handle("POST /admin/bots/{id}/test-connection", authed(http.HandlerFunc(lifeH.TestConnection)))
	mux.Handle("POST /admin/bots/{id}/schema", authed(http.HandlerFunc(lifeH.Stage)))
	mux.Handle("POST /admin/bots/{id}/schema/{schema_id}/dry-run", authed(http.HandlerFunc(lifeH.DryRun)))
	mux.Handle("POST /admin/bots/{id}/schema/{schema_id}/activate", authed(http.HandlerFunc(lifeH.Activate)))
	mux.Handle("POST /admin/bots/{id}/status", authed(http.HandlerFunc(lifeH.SetStatus)))
	mux.Handle("DELETE /admin/bots/{id}", authed(http.HandlerFunc(lifeH.Delete)))

	// Everything else -> embedded SPA (client-side routing).
	mux.Handle("/", web.Handler())

	// Global middleware chain: recover -> request log -> csrf.
	var h http.Handler = mux
	h = httpx.CSRF(cfg.CookieDomain, cfg.CookieSecure)(h)
	h = httpx.RequestLog(logger)(h)
	h = httpx.Recover(logger)(h)
	return h
}
