// Package botsdk is the helper library for bot authors (DECISIONS: "Helper
// library for bot authors"). It implements the bot side of the BotMother contract
// so a bot only writes its business handlers:
//
//   - serves GET /schema (with bot_id filled in) and GET /health
//   - verifies the panel's HMAC signature on every other route, and on /health
//     when the request carries one
//   - enforces X-Idempotency-Key on writes and replays duplicates
//   - signs and sends events and node heartbeats to the panel
//   - pulls settings from the panel with ETag/304, caches them on disk, and
//     falls back to a bundled default (docs/07-endpoints.md §7.2)
//
// The panel never imports this package (invariant I10); it shares only
// pkg/hmackit with it.
package botsdk

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

// Options configures a Bot.
type Options struct {
	// BotID is the id the panel assigned (X-Bot-Id). Required.
	BotID string
	// Secret is the shared HMAC secret. Required.
	Secret []byte
	// Schema is the schema document (docs/06-schema-document.md) as JSON.
	// Required. Its bot_id may be omitted; it is filled in from BotID. A
	// different non-empty bot_id is a configuration error.
	Schema []byte
	// Version is the bot's build version reported by /health. Defaults to the
	// schema's "version".
	Version string
	// PanelURL is the panel base URL, e.g. https://panel.example.com. Needed
	// only for Emit, Heartbeat and the config loop.
	PanelURL string
	// DefaultConfig is the bundled settings snapshot used until the first
	// successful pull (and when no cache file exists).
	DefaultConfig *ConfigSnapshot
	// ConfigCachePath, when set, persists the last pulled config so a restart
	// without panel access still has the latest values.
	ConfigCachePath string
	// ConfigPollEvery is the pull interval. Default 60s (the contract's TTL).
	ConfigPollEvery time.Duration
	// HTTPClient is used for calls to the panel. Default: 20s timeout.
	HTTPClient *http.Client
	// Logger defaults to slog.Default().
	Logger *slog.Logger
	// Now is a clock override for tests.
	Now func() time.Time
}

// Health is the body of GET /health.
type Health struct {
	Status        string `json:"status"`
	Version       string `json:"version"`
	UptimeS       int64  `json:"uptime_s"`
	ConfigVersion int64  `json:"config_version"`
	// Problems says, for operators, why the status is not ok.
	Problems []string `json:"problems,omitempty"`
}

// Health statuses accepted by the panel.
const (
	StatusOK       = "ok"
	StatusDegraded = "degraded"
	StatusDown     = "down"
)

// Bot is one bot's side of the contract. Create it with New, register
// handlers with Handle / HandleWrite, and serve Handler().
type Bot struct {
	opts      Options
	schema    []byte
	version   string
	startedAt time.Time
	mux       *http.ServeMux
	idem      *idemStore
	status    atomic.Pointer[reported]
	cfg       *configStore
}

// New validates opts and builds a Bot.
func New(opts Options) (*Bot, error) {
	if opts.BotID == "" {
		return nil, errors.New("botsdk: BotID is required")
	}
	if len(opts.Secret) == 0 {
		return nil, errors.New("botsdk: Secret is required")
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.HTTPClient == nil {
		opts.HTTPClient = &http.Client{Timeout: 20 * time.Second}
	}
	opts.PanelURL = strings.TrimRight(opts.PanelURL, "/")
	if opts.ConfigPollEvery <= 0 {
		opts.ConfigPollEvery = 60 * time.Second
	}
	schema, version, err := prepareSchema(opts.Schema, opts.BotID)
	if err != nil {
		return nil, err
	}
	if opts.Version != "" {
		version = opts.Version
	}

	b := &Bot{
		opts:      opts,
		schema:    schema,
		version:   version,
		startedAt: opts.Now(),
		mux:       http.NewServeMux(),
		idem:      newIdemStore(),
		cfg:       newConfigStore(opts.DefaultConfig, opts.ConfigCachePath, opts.Logger),
	}
	b.SetStatus(StatusOK)
	b.mux.HandleFunc("GET /schema", b.serveSchema)
	b.mux.HandleFunc("GET /health", b.serveHealth)
	return b, nil
}

// prepareSchema checks the document is a JSON object, fills in bot_id and
// returns the re-encoded document plus its "version".
func prepareSchema(raw []byte, botID string) ([]byte, string, error) {
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil, "", errors.New("botsdk: Schema is required")
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, "", fmt.Errorf("botsdk: schema is not a JSON object: %w", err)
	}
	var declared string
	if v, ok := doc["bot_id"]; ok {
		_ = json.Unmarshal(v, &declared)
	}
	if declared != "" && declared != botID {
		return nil, "", fmt.Errorf("botsdk: schema bot_id %q does not match BotID %q", declared, botID)
	}
	if declared == "" {
		id, _ := json.Marshal(botID)
		doc["bot_id"] = id
		var err error
		if raw, err = json.Marshal(doc); err != nil {
			return nil, "", err
		}
	}
	var version string
	if v, ok := doc["version"]; ok {
		_ = json.Unmarshal(v, &version)
	}
	return raw, version, nil
}

// Handle registers a read route (any method) behind signature verification.
// pattern uses net/http ServeMux syntax, e.g. "GET /panel/v1/jobs/{id}".
func (b *Bot) Handle(pattern string, h http.Handler) {
	b.mux.Handle(pattern, b.Verify(h))
}

// HandleFunc is Handle for a function.
func (b *Bot) HandleFunc(pattern string, h http.HandlerFunc) { b.Handle(pattern, h) }

// HandleWrite registers a write or action route: signature verification, then
// the idempotency guard (X-Idempotency-Key required, duplicates replayed).
func (b *Bot) HandleWrite(pattern string, h http.Handler) {
	b.mux.Handle(pattern, b.Verify(b.Idempotent(h)))
}

// HandleWriteFunc is HandleWrite for a function.
func (b *Bot) HandleWriteFunc(pattern string, h http.HandlerFunc) { b.HandleWrite(pattern, h) }

// Handler returns the bot's HTTP handler (schema, health and every route).
func (b *Bot) Handler() http.Handler { return b.mux }

type reported struct {
	status   string
	problems []string
}

// SetStatus changes what /health reports: StatusOK, StatusDegraded or
// StatusDown. The panel alerts operators when a status other than ok lasts, and
// quotes the problems, so write them for a human and keep secrets out.
func (b *Bot) SetStatus(status string, problems ...string) {
	b.status.Store(&reported{status, problems})
}

func (b *Bot) serveSchema(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(b.schema)
}

// serveHealth answers a plain request, so that a container health check needs no
// secret. The panel always signs, and a signature that is there must be right:
// this is how "Test connection" finds out that the bot holds the wrong secret.
func (b *Bot) serveHealth(w http.ResponseWriter, r *http.Request) {
	answer := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		WriteJSON(w, http.StatusOK, b.Health())
	})
	if r.Header.Get("X-Signature") == "" && r.Header.Get("X-Bot-Id") == "" {
		answer(w, r)
		return
	}
	b.Verify(answer).ServeHTTP(w, r)
}

// Health returns the current /health body.
func (b *Bot) Health() Health {
	r := b.status.Load()
	return Health{
		Status:        r.status,
		Problems:      r.problems,
		Version:       b.version,
		UptimeS:       int64(b.opts.Now().Sub(b.startedAt).Seconds()),
		ConfigVersion: b.cfg.get().Version,
	}
}
