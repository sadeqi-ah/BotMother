// Package alerts delivers operator notifications (brief §14: Telegram) with a
// per-bot, per-condition rate limit so a flapping bot cannot spam the channel.
// Delivery is best-effort: a missing Sender or an unreachable rate-limit store
// silently skips the alert rather than failing the caller (a poll or an ingest
// request must never crash because Telegram is down).
package alerts

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"github.com/google/uuid"
)

// Condition is a distinct alertable state. The rate limit is keyed per bot AND
// condition, so a down bot and a stale node alert independently.
type Condition string

const (
	HealthDown      Condition = "health_down"
	HealthDegraded  Condition = "health_degraded"
	HealthRecovered Condition = "health_recovered"
	NodeStale       Condition = "node_stale"
	CapExceeded     Condition = "cap_exceeded"
)

// alertWindow is the minimum gap between two alerts for the same bot+condition
// (brief §14: 1 per bot per condition per 15m).
const alertWindow = 15 * time.Minute

// Limiter records an alert key with a TTL. SetNX returns ok=false when the key
// already exists (an alert already fired inside the window). A non-nil error
// means the store is unreachable — the caller SKIPS the alert (best-effort).
// Satisfied by *cache.Client.
type Limiter interface {
	SetNX(ctx context.Context, key string, ttl time.Duration) (bool, error)
}

// Sender delivers one alert message. A nil Sender makes the Notifier a no-op
// (Telegram not configured — dev-safe).
type Sender interface {
	Send(ctx context.Context, text string) error
}

// Notifier fans a condition out to the Sender at most once per window.
type Notifier struct {
	Limiter Limiter
	Sender  Sender
	Logger  *slog.Logger
}

// Notify sends text for (botID, cond) unless one already fired in the current
// window. All failures are logged, never returned: alerting must not break the
// hot path that raised it.
func (n *Notifier) Notify(ctx context.Context, botID uuid.UUID, cond Condition, text string) {
	if n == nil || n.Sender == nil {
		return // Telegram not configured.
	}
	if n.Limiter != nil {
		key := "bot:" + botID.String() + ":alert:" + string(cond)
		ok, err := n.Limiter.SetNX(ctx, key, alertWindow)
		if err != nil {
			if n.Logger != nil {
				n.Logger.Warn("alert rate-limit store unavailable; skipping", "cond", cond, "err", err)
			}
			return // best-effort: skip rather than risk a flood on a flaky store
		}
		if !ok {
			return // already alerted this window
		}
	}
	if err := n.Sender.Send(ctx, text); err != nil && n.Logger != nil {
		n.Logger.Error("alert send failed", "cond", cond, "err", err)
	}
}

// TelegramSender posts to the Bot API sendMessage. Token/chat are validated by
// config at start-up; an empty token means the caller wires a nil Sender.
type TelegramSender struct {
	Token  string
	ChatID string
	Client *http.Client
}

// NewTelegramSender returns a Sender with a bounded HTTP client.
func NewTelegramSender(token, chatID string) *TelegramSender {
	return &TelegramSender{Token: token, ChatID: chatID, Client: &http.Client{Timeout: 10 * time.Second}}
}

func (t *TelegramSender) Send(ctx context.Context, text string) error {
	endpoint := "https://api.telegram.org/bot" + url.PathEscape(t.Token) + "/sendMessage"
	body, _ := json.Marshal(map[string]string{"chat_id": t.ChatID, "text": text})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := t.Client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("telegram sendMessage: status %d", resp.StatusCode)
	}
	return nil
}
