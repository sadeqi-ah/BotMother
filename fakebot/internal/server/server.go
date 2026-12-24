// Package server implements the fakebot: the downloads and products resources
// behind the BotMother contract. The contract itself (schema and health
// endpoints, inbound HMAC, idempotency, signed events, heartbeats, config
// pull) comes from pkg/botsdk, so this package is also the SDK's reference
// user.
package server

import (
	"context"
	_ "embed"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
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
	cfg      Config
	bot      *botsdk.Bot
	jobs     *jobStore
	products *productStore
	chat     *chatStore
}

// New builds a Server with seeded in-memory data.
func New(cfg Config) (*Server, error) {
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	bot, err := botsdk.New(botsdk.Options{
		BotID:    cfg.BotID,
		Secret:   cfg.Secret,
		Schema:   schemaJSON,
		PanelURL: cfg.PanelURL,
		// Matches the documented /health example until the first pull.
		DefaultConfig:   &botsdk.ConfigSnapshot{Version: 7, Values: json.RawMessage("{}")},
		ConfigPollEvery: 20 * time.Second,
		Logger:          cfg.Logger,
	})
	if err != nil {
		return nil, err
	}
	s := &Server{
		cfg:      cfg,
		bot:      bot,
		jobs:     newJobStore(),
		products: newProductStore(),
		chat:     newChatStore(),
	}
	s.routes()
	return s, nil
}

func (s *Server) routes() {
	b := s.bot
	b.HandleFunc("GET /panel/v1/jobs", s.listJobs)
	b.HandleFunc("GET /panel/v1/jobs/{id}", s.getJob)
	b.HandleWriteFunc("POST /panel/v1/jobs/{id}/retry", s.retryJob)
	b.HandleWriteFunc("POST /panel/v1/jobs/{id}/cancel", s.cancelJob)

	b.HandleFunc("GET /shop/products", s.listProducts)
	b.HandleWriteFunc("POST /shop/products", s.createProduct)
	b.HandleWriteFunc("PATCH /shop/products/{id}", s.updateProduct)

	b.HandleChat("/panel/v1/chat", s.chat)

	b.HandleWriteFunc("POST /panel/v1/purge-cache", func(w http.ResponseWriter, _ *http.Request) {
		botsdk.WriteJSON(w, http.StatusOK, map[string]bool{"purged": true})
	})
}

// Handler serves /schema, /health and the resource routes.
func (s *Server) Handler() http.Handler { return s.bot.Handler() }

// StartEmitters launches the event and heartbeat loops and the config pull
// when a panel URL is set.
func (s *Server) StartEmitters(ctx context.Context) {
	if s.cfg.PanelURL == "" {
		s.cfg.Logger.Info("no panel URL; emitters disabled")
		return
	}
	go s.emitEvents(ctx)
	go s.bot.RunHeartbeats(ctx, fakeNodes)
	go s.bot.RunConfig(ctx)
}
