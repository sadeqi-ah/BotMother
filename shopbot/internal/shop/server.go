// Package shop is the BotMother Shop bot: a Telegram storefront (catalog,
// checkout with coupons, order tracking) whose back office is the BotMother
// panel. It is the second real bot for M7 and, like the fakebot, gets the
// whole panel contract from pkg/botsdk. The panel knows nothing about shops;
// everything it shows comes from schema.json.
package shop

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
)

//go:embed schema.json
var schemaJSON []byte

// Config configures a shop bot.
type Config struct {
	BotID    string
	Secret   []byte
	PanelURL string
	// BaseURL is where the panel reaches this bot; it replaces base_url in
	// the served schema.
	BaseURL string
	// DataDir holds state.json and the config cache. Empty keeps everything
	// in memory.
	DataDir string
	// Messenger delivers Telegram messages. Nil means Telegram is off.
	Messenger Messenger
	Logger    *slog.Logger
	Now       func() time.Time
}

// Server is a running shop.
type Server struct {
	bot   *botsdk.Bot
	store *Store
	out   *outbox
	msg   Messenger
	log   *slog.Logger
}

// New loads (or seeds) the shop state and wires the panel contract.
func New(cfg Config) (*Server, error) {
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Messenger == nil {
		cfg.Messenger = noTelegram{}
	}
	schema, err := withBaseURL(schemaJSON, cfg.BaseURL)
	if err != nil {
		return nil, err
	}
	statePath, cachePath := "", ""
	if cfg.DataDir != "" {
		statePath = cfg.DataDir + "/state.json"
		cachePath = cfg.DataDir + "/config.json"
	}
	store, err := OpenStore(statePath, cfg.Now)
	if err != nil {
		return nil, err
	}
	def, _ := json.Marshal(DefaultSettings())
	bot, err := botsdk.New(botsdk.Options{
		BotID:           cfg.BotID,
		Secret:          cfg.Secret,
		Schema:          schema,
		PanelURL:        cfg.PanelURL,
		DefaultConfig:   &botsdk.ConfigSnapshot{Version: 0, Values: def},
		ConfigCachePath: cachePath,
		Logger:          cfg.Logger,
		Now:             cfg.Now,
	})
	if err != nil {
		return nil, err
	}
	s := &Server{
		bot:   bot,
		store: store,
		out:   &outbox{botID: cfg.BotID, now: cfg.Now, log: cfg.Logger},
		msg:   cfg.Messenger,
		log:   cfg.Logger,
	}
	s.routes()
	return s, nil
}

// withBaseURL rewrites the schema's base_url so one binary can run anywhere.
func withBaseURL(raw []byte, base string) ([]byte, error) {
	if base == "" {
		return raw, nil
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, fmt.Errorf("shop: schema: %w", err)
	}
	doc["base_url"], _ = json.Marshal(base)
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(doc); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// Handler serves /schema, /health and every declared route.
func (s *Server) Handler() http.Handler { return s.bot.Handler() }

// Store exposes the shop state (the simulator and tests use it).
func (s *Server) Store() *Store { return s.store }

// settings decodes the current panel config over the defaults, so a field
// the operator never set keeps its declared default.
func (s *Server) settings() Settings {
	set := DefaultSettings()
	if err := s.bot.Config().Decode(&set); err != nil {
		s.log.Warn("bad config values; using defaults", "err", err)
		return DefaultSettings()
	}
	return set
}

// Run starts the background loops: the event outbox, heartbeats and config
// pull (only with a panel URL). It returns immediately.
func (s *Server) Run(ctx context.Context, panel bool) {
	if !panel {
		s.log.Info("no panel URL; events, heartbeats and config pull are off")
		return
	}
	go s.out.run(ctx, s.bot, 2*time.Second)
	go s.bot.RunHeartbeats(ctx, s.nodes)
	go s.bot.RunConfig(ctx)
}

func (s *Server) nodes() []botsdk.Node {
	sum := s.store.Summary()
	return []botsdk.Node{{NodeID: "storefront-1", Role: "storefront", ActiveJobs: sum.Pending + sum.ToShip, Capacity: 100}}
}

// ServeTelegram long-polls the Bot API and answers customers until ctx ends.
func (s *Server) ServeTelegram(ctx context.Context, tg *Telegram) {
	s.log.Info("telegram polling started")
	tg.Poll(ctx, func(ctx context.Context, u Update) {
		m := u.Message
		if m == nil || m.Chat.Type != "private" || m.Text == "" {
			return
		}
		name := m.From.FirstName
		if m.From.LastName != "" {
			name += " " + m.From.LastName
		}
		reply := s.Reply(m.From.ID, name, m.From.Username, m.Text)
		if err := tg.Send(ctx, m.Chat.ID, reply); err != nil {
			s.log.Warn("telegram reply failed", "err", err)
		}
	}, func(err error) { s.log.Warn("telegram poll failed", "err", err) })
}

// notify messages a customer in the background; failures are only logged
// because the operator's action already succeeded.
func (s *Server) notify(tgID int64, text string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := s.msg.Send(ctx, tgID, text); err != nil && err != ErrNoTelegram {
			s.log.Warn("notify customer failed", "tg_id", tgID, "err", err)
		}
	}()
}
