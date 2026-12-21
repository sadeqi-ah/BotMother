// Package server implements the fakebot HTTP surface: the documented schema and
// health endpoints, the downloads/products resources, inbound HMAC verification,
// and outbound signed event/heartbeat emitters.
package server

import (
	_ "embed"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync/atomic"
	"time"
)

//go:embed schema.json
var schemaJSON []byte

// Config configures a fakebot server.
type Config struct {
	BotID     string
	Secret    []byte
	PanelURL  string
	EmitEvery time.Duration
	Logger    *slog.Logger
}

// Server holds fakebot state.
type Server struct {
	cfg       Config
	startedAt time.Time
	configVer atomic.Int64
	jobs      *jobStore
	products  *productStore
	idem      *idemStore
}

// New builds a Server with seeded in-memory data.
func New(cfg Config) *Server {
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	s := &Server{
		cfg:       cfg,
		startedAt: time.Now(),
		jobs:      newJobStore(),
		products:  newProductStore(),
		idem:      newIdemStore(),
	}
	s.configVer.Store(7) // matches the documented /health example
	return s
}

// Handler wires the routes.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// Contract endpoints (unauthenticated reads of self-description).
	mux.HandleFunc("GET /schema", s.handleSchema)
	mux.HandleFunc("GET /health", s.handleHealth)

	// Resource endpoints — every inbound request is HMAC-verified.
	mux.Handle("GET /panel/v1/jobs", s.verify(http.HandlerFunc(s.listJobs)))
	mux.Handle("GET /panel/v1/jobs/{id}", s.verify(http.HandlerFunc(s.getJob)))
	mux.Handle("POST /panel/v1/jobs/{id}/retry", s.verify(s.idempotent(http.HandlerFunc(s.retryJob))))
	mux.Handle("POST /panel/v1/jobs/{id}/cancel", s.verify(s.idempotent(http.HandlerFunc(s.cancelJob))))

	mux.Handle("GET /shop/products", s.verify(http.HandlerFunc(s.listProducts)))
	mux.Handle("POST /shop/products", s.verify(s.idempotent(http.HandlerFunc(s.createProduct))))
	mux.Handle("PATCH /shop/products/{id}", s.verify(s.idempotent(http.HandlerFunc(s.updateProduct))))

	mux.Handle("POST /panel/v1/purge-cache", s.verify(s.idempotent(http.HandlerFunc(s.purgeCache))))

	return mux
}

func (s *Server) handleSchema(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(schemaJSON)
}

type healthResp struct {
	Status        string `json:"status"`
	Version       string `json:"version"`
	UptimeS       int64  `json:"uptime_s"`
	ConfigVersion int64  `json:"config_version"`
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, healthResp{
		Status:        "ok",
		Version:       "0.1.0",
		UptimeS:       int64(time.Since(s.startedAt).Seconds()),
		ConfigVersion: s.configVer.Load(),
	})
}

func (s *Server) purgeCache(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"purged": true})
}

// StartEmitters launches the event + heartbeat timers and the config-pull loop
// when a panel URL is set.
func (s *Server) StartEmitters(ctx context.Context) {
	if s.cfg.PanelURL == "" {
		s.cfg.Logger.Info("no panel URL; emitters disabled")
		return
	}
	go s.emitEvents(ctx)
	go s.emitHeartbeats(ctx)
	go s.pullConfig(ctx)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
