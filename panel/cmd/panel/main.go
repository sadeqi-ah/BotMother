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
	"github.com/sadeqi-ah/botmother/panel/internal/api/ingest"
	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/cache"
	"github.com/sadeqi-ah/botmother/panel/internal/config"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/jobs"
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

	// Daily partition maintenance (idempotent): provision next month, prune old.
	(&jobs.DailyMaintenance{Pool: st.Pool, Logger: logger}).Start(ctx)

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
	var redisClient *cache.Client // concrete: exposes SetNX/IncrBy for ingest
	if c, err := cache.New(cfg.RedisURL, logger); err != nil {
		logger.Warn("redis cache initialization failed, running without cache", "err", err)
	} else {
		redisCache = c
		redisClient = c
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

	// Ingest handlers (BOT -> PANEL). Verified by the inbound HMAC middleware.
	// The replay store and daily-cap counter require Redis; when Redis is down
	// the verifier fails closed (rejects), which is the safe choice for writes.
	// A nil *cache.Client must NOT be boxed into a non-nil interface, so wire
	// the ingest deps only when Redis is actually up.
	ingestVerify := &ingest.Verifier{Bots: st.Q, EncKeys: cfg.EncKeys}
	eventsH := &ingest.EventsHandler{Store: st}
	heartbeatH := &ingest.HeartbeatHandler{Store: st.Q}
	if redisClient != nil {
		ingestVerify.Replay = redisClient
		eventsH.Counter = redisClient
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
	mux.Handle("POST /admin/bots/{id}/resources/{resource_id}", authed(http.HandlerFunc(lifeH.CreateResource)))
	mux.Handle("GET /admin/bots/{id}/resources/{resource_id}/{row_id}", authed(http.HandlerFunc(lifeH.GetResourceDetail)))
	mux.Handle("PATCH /admin/bots/{id}/resources/{resource_id}/{row_id}", authed(http.HandlerFunc(lifeH.UpdateResource)))
	mux.Handle("POST /admin/bots/{id}/resources/{resource_id}/actions/{action_id}", authed(http.HandlerFunc(lifeH.RunRowAction)))
	mux.Handle("POST /admin/bots/{id}/actions/{action_id}", authed(http.HandlerFunc(lifeH.RunGlobalAction)))
	mux.Handle("POST /admin/bots", authed(http.HandlerFunc(lifeH.Register)))
	mux.Handle("POST /admin/bots/{id}/rotate-secret", authed(http.HandlerFunc(lifeH.RotateSecret)))
	mux.Handle("POST /admin/bots/{id}/test-connection", authed(http.HandlerFunc(lifeH.TestConnection)))
	mux.Handle("POST /admin/bots/{id}/schema", authed(http.HandlerFunc(lifeH.Stage)))
	mux.Handle("POST /admin/bots/{id}/schema/{schema_id}/dry-run", authed(http.HandlerFunc(lifeH.DryRun)))
	mux.Handle("POST /admin/bots/{id}/schema/{schema_id}/activate", authed(http.HandlerFunc(lifeH.Activate)))
	mux.Handle("POST /admin/bots/{id}/status", authed(http.HandlerFunc(lifeH.SetStatus)))
	mux.Handle("DELETE /admin/bots/{id}", authed(http.HandlerFunc(lifeH.Delete)))
	mux.Handle("GET /admin/bots/{id}/events", authed(http.HandlerFunc(lifeH.ListEvents)))
	mux.Handle("GET /admin/bots/{id}/events/rollups", authed(http.HandlerFunc(lifeH.ListRollups)))
	mux.Handle("GET /admin/fleet", authed(http.HandlerFunc(lifeH.Fleet)))

	// BOT -> PANEL ingest routes. No session/CSRF: authenticated by HMAC only.
	// bot_id is taken from the verified X-Bot-Id header (invariant I2).
	mux.Handle("POST /api/v1/ingest/events", ingestVerify.Verify(http.HandlerFunc(eventsH.Handle)))
	mux.Handle("POST /api/v1/ingest/nodes/heartbeat", ingestVerify.Verify(http.HandlerFunc(heartbeatH.Handle)))

	// BOT -> PANEL config pull (config_delivery=pull). Same HMAC gate; the
	// handler additionally checks the {id} path matches the verified bot.
	mux.Handle("GET /api/v1/bots/{id}/config", ingestVerify.Verify(http.HandlerFunc(lifeH.PullConfig)))

	// Central settings (panel UI). Session-authenticated like the other admin
	// routes.
	mux.Handle("GET /admin/bots/{id}/settings", authed(http.HandlerFunc(lifeH.GetSettings)))
	mux.Handle("PUT /admin/bots/{id}/settings", authed(http.HandlerFunc(lifeH.PutSettings)))
	mux.Handle("GET /admin/bots/{id}/audit", authed(http.HandlerFunc(lifeH.ListAuditLog)))

	// Everything else -> embedded SPA (client-side routing).
	mux.Handle("/", web.Handler())

	// Global middleware chain: recover -> request log -> csrf.
	var h http.Handler = mux
	h = httpx.CSRF(cfg.CookieDomain, cfg.CookieSecure)(h)
	h = httpx.RequestLog(logger)(h)
	h = httpx.Recover(logger)(h)
	return h
}
