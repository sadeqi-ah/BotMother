package shop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// Messenger delivers a text to a Telegram user. The real implementation
// calls the Bot API; tests and the token-less demo use a recorder.
type Messenger interface {
	Send(ctx context.Context, chatID int64, text string) error
}

// ErrNoTelegram means no bot token is configured, so nothing was delivered.
var ErrNoTelegram = errors.New("telegram is not configured")

type noTelegram struct{}

func (noTelegram) Send(context.Context, int64, string) error { return ErrNoTelegram }

// Telegram is a minimal Bot API client: long-poll getUpdates and
// sendMessage. Only what the shop needs, no third-party dependency.
type Telegram struct {
	token string
	api   string
	http  *http.Client
}

// NewTelegram returns a client for token. api is the Bot API base URL;
// empty means https://api.telegram.org.
func NewTelegram(token, api string) *Telegram {
	if api == "" {
		api = "https://api.telegram.org"
	}
	return &Telegram{token: token, api: strings.TrimRight(api, "/"), http: &http.Client{Timeout: 60 * time.Second}}
}

type tgResponse struct {
	OK          bool            `json:"ok"`
	Result      json.RawMessage `json:"result"`
	Description string          `json:"description"`
}

func (t *Telegram) call(ctx context.Context, method string, body any, out any) error {
	data, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, t.api+"/bot"+t.token+"/"+method, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := t.http.Do(req)
	if err != nil {
		// The URL carries the token; never let it reach a log line.
		var uerr interface{ Unwrap() error }
		if errors.As(err, &uerr) {
			return fmt.Errorf("telegram %s: %w", method, uerr.Unwrap())
		}
		return fmt.Errorf("telegram %s failed", method)
	}
	defer resp.Body.Close()
	var r tgResponse
	if err := json.NewDecoder(resp.Body).Decode(&r); err != nil {
		return fmt.Errorf("telegram %s: bad response (HTTP %d)", method, resp.StatusCode)
	}
	if !r.OK {
		return fmt.Errorf("telegram %s: %s", method, r.Description)
	}
	if out != nil {
		return json.Unmarshal(r.Result, out)
	}
	return nil
}

// Send implements Messenger.
func (t *Telegram) Send(ctx context.Context, chatID int64, text string) error {
	return t.call(ctx, "sendMessage", map[string]any{"chat_id": chatID, "text": text}, nil)
}

// Update is the subset of a Telegram update the shop reads.
type Update struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		Text string `json:"text"`
		From struct {
			ID        int64  `json:"id"`
			FirstName string `json:"first_name"`
			LastName  string `json:"last_name"`
			Username  string `json:"username"`
		} `json:"from"`
		Chat struct {
			ID   int64  `json:"id"`
			Type string `json:"type"`
		} `json:"chat"`
	} `json:"message"`
}

// Poll long-polls getUpdates and hands each update to handle until ctx ends.
func (t *Telegram) Poll(ctx context.Context, handle func(context.Context, Update), onErr func(error)) {
	var offset int64
	for ctx.Err() == nil {
		var ups []Update
		err := t.call(ctx, "getUpdates", map[string]any{
			"offset": offset, "timeout": 50, "allowed_updates": []string{"message"},
		}, &ups)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			onErr(err)
			select {
			case <-ctx.Done():
				return
			case <-time.After(3 * time.Second):
			}
			continue
		}
		for _, u := range ups {
			offset = u.UpdateID + 1
			handle(ctx, u)
		}
	}
}
