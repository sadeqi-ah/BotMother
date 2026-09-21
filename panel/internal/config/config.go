// Package config loads runtime configuration from the environment and
// validates it at start-up (fail fast). See docs/DECISIONS.md.
package config

import (
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Config is the fully-resolved runtime configuration.
type Config struct {
	HTTPAddr     string
	DatabaseURL  string
	RedisURL     string
	SessionTTL   time.Duration
	CookieDomain string
	CookieSecure bool

	// EncKeys maps enc_key_id -> raw key bytes. At least one is required so
	// outbound HMAC secrets can be encrypted at rest (brief §8).
	EncKeys      map[string][]byte
	ActiveEncKey string // id of the key used to encrypt new secrets

	// Bootstrap admin (gap A): first tenant+owner when the DB has no users.
	BootstrapAdminEmail    string
	BootstrapAdminPassword string

	// Telegram alerting (brief §14).
	TelegramAlertToken  string
	TelegramAlertChatID string
}

// Load reads the environment and validates it. A returned error means the
// process must not start.
func Load() (*Config, error) {
	c := &Config{
		HTTPAddr:               getenv("HTTP_ADDR", ":8080"),
		DatabaseURL:            os.Getenv("DATABASE_URL"),
		RedisURL:               os.Getenv("REDIS_URL"),
		CookieDomain:           os.Getenv("COOKIE_DOMAIN"),
		CookieSecure:           getenv("COOKIE_SECURE", "true") == "true",
		BootstrapAdminEmail:    os.Getenv("BOOTSTRAP_ADMIN_EMAIL"),
		BootstrapAdminPassword: os.Getenv("BOOTSTRAP_ADMIN_PASSWORD"),
		TelegramAlertToken:     os.Getenv("TELEGRAM_ALERT_TOKEN"),
		TelegramAlertChatID:    os.Getenv("TELEGRAM_ALERT_CHAT_ID"),
	}

	var missing []string
	if c.DatabaseURL == "" {
		missing = append(missing, "DATABASE_URL")
	}
	if c.RedisURL == "" {
		missing = append(missing, "REDIS_URL")
	}

	ttl := getenv("SESSION_TTL", "24h")
	d, err := time.ParseDuration(ttl)
	if err != nil {
		return nil, fmt.Errorf("SESSION_TTL: %w", err)
	}
	c.SessionTTL = d

	// ENC_KEY_1, ENC_KEY_2, ... — the highest-numbered one is active.
	c.EncKeys = map[string][]byte{}
	highest := 0
	for _, kv := range os.Environ() {
		name, val, ok := strings.Cut(kv, "=")
		if !ok || !strings.HasPrefix(name, "ENC_KEY_") {
			continue
		}
		if val == "" {
			continue
		}
		id := strings.TrimPrefix(name, "ENC_KEY_")
		c.EncKeys[id] = []byte(val)
		if n, err := strconv.Atoi(id); err == nil && n > highest {
			highest = n
			c.ActiveEncKey = id
		}
	}
	if len(c.EncKeys) == 0 {
		missing = append(missing, "ENC_KEY_1")
	}

	if len(missing) > 0 {
		sort.Strings(missing)
		return nil, fmt.Errorf("missing required env: %s", strings.Join(missing, ", "))
	}
	return c, nil
}

func getenv(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
