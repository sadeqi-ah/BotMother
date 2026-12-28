package botsdk

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

// Ingest limits (docs/07-endpoints.md §7.2).
const (
	MaxBatchEvents  = 500
	MaxBatchBytes   = 1 << 20
	MaxPayloadBytes = 8 << 10
)

// ErrDailyCap is returned by Emit when the panel answers 429: the bot hit its
// daily event cap. Back off; retrying immediately will not help.
var ErrDailyCap = errors.New("botsdk: daily event cap reached (429)")

// ErrNoPanel is returned by panel calls when Options.PanelURL is empty.
var ErrNoPanel = errors.New("botsdk: PanelURL is not set")

// Event is one entry of POST /api/v1/ingest/events.
type Event struct {
	// Type is a declared event type, e.g. "job.completed". Required.
	Type string `json:"type"`
	// IdempotencyKey makes retries safe: a repeated key is stored once.
	// Required; derive it from the source (e.g. "telegram:bot_7:<update_id>").
	IdempotencyKey string `json:"idempotency_key"`
	// OccurredAt defaults to now.
	OccurredAt     time.Time `json:"occurred_at"`
	TelegramUserID int64     `json:"telegram_user_id,omitempty"`
	CorrelationID  string    `json:"correlation_id,omitempty"`
	// Payload is free-form JSON (at most 8 KB). The conventional keys "title"
	// (string) and "fields" (flat object) render nicely in the timeline; see
	// Payload.
	Payload any `json:"payload,omitempty"`
}

// Payload is the conventional event payload shape.
type Payload struct {
	Title  string         `json:"title,omitempty"`
	Fields map[string]any `json:"fields,omitempty"`
}

// IngestResult is the panel's answer to an event batch, summed over every
// request Emit made.
type IngestResult struct {
	Accepted   int           `json:"accepted"`
	Duplicates int           `json:"duplicates"`
	Rejected   int           `json:"rejected"`
	Errors     []IngestError `json:"errors"`
}

// IngestError names a rejected event by its index in the slice given to Emit.
type IngestError struct {
	Index int    `json:"index"`
	Code  string `json:"code"`
}

// Emit sends events to the panel, split into batches that respect the 500
// event / 1 MB limits. Events the panel rejects are reported in the result,
// not as an error. An oversized payload is rejected locally with code
// "payload_too_large" without being sent.
func (b *Bot) Emit(ctx context.Context, events ...Event) (IngestResult, error) {
	var res IngestResult
	var batch []json.RawMessage
	var index []int // position in events of each batch entry
	size := 0

	flush := func() error {
		if len(batch) == 0 {
			return nil
		}
		var got IngestResult
		if err := b.post(ctx, "/api/v1/ingest/events", map[string]any{"events": batch}, &got); err != nil {
			return err
		}
		res.Accepted += got.Accepted
		res.Duplicates += got.Duplicates
		res.Rejected += got.Rejected
		for _, e := range got.Errors {
			if e.Index >= 0 && e.Index < len(index) {
				e.Index = index[e.Index]
			}
			res.Errors = append(res.Errors, e)
		}
		batch, index, size = nil, nil, 0
		return nil
	}

	for i, ev := range events {
		if ev.OccurredAt.IsZero() {
			ev.OccurredAt = b.opts.Now()
		}
		ev.OccurredAt = ev.OccurredAt.UTC()
		if ev.Payload != nil {
			p, err := json.Marshal(ev.Payload)
			if err != nil {
				return res, fmt.Errorf("botsdk: event %d payload: %w", i, err)
			}
			if len(p) > MaxPayloadBytes {
				res.Rejected++
				res.Errors = append(res.Errors, IngestError{Index: i, Code: "payload_too_large"})
				continue
			}
		}
		raw, err := json.Marshal(ev)
		if err != nil {
			return res, fmt.Errorf("botsdk: event %d: %w", i, err)
		}
		// +64 leaves room for the envelope and separators.
		if len(batch) == MaxBatchEvents || size+len(raw)+64 > MaxBatchBytes {
			if err := flush(); err != nil {
				return res, err
			}
		}
		batch = append(batch, raw)
		index = append(index, i)
		size += len(raw) + 1
	}
	return res, flush()
}

// Node is one worker's heartbeat (POST /api/v1/ingest/nodes/heartbeat). Send
// it every 30 s; the panel marks a node stale after 90 s of silence.
type Node struct {
	NodeID     string `json:"node_id"`
	Role       string `json:"role"`
	Region     string `json:"region,omitempty"`
	ActiveJobs int    `json:"active_jobs"`
	Capacity   int    `json:"capacity"`
	Version    string `json:"version,omitempty"`
}

// Heartbeat reports one node. Version defaults to the bot's version.
func (b *Bot) Heartbeat(ctx context.Context, n Node) error {
	if n.Version == "" {
		n.Version = b.version
	}
	return b.post(ctx, "/api/v1/ingest/nodes/heartbeat", n, nil)
}

// RetireNode tells the panel that a node is gone on purpose, so it disappears
// from the fleet instead of raising a stale-node alert. A later Heartbeat brings
// it back.
func (b *Bot) RetireNode(ctx context.Context, nodeID string) error {
	return b.post(ctx, "/api/v1/ingest/nodes/heartbeat", map[string]any{"node_id": nodeID, "retired": true}, nil)
}

// RunHeartbeats sends nodes() every 30 s until ctx ends, starting immediately.
// nodes is called each tick so it can report live load.
func (b *Bot) RunHeartbeats(ctx context.Context, nodes func() []Node) {
	tick := func() {
		for _, n := range nodes() {
			if err := b.Heartbeat(ctx, n); err != nil && ctx.Err() == nil {
				b.opts.Logger.Warn("botsdk: heartbeat failed", "node", n.NodeID, "err", err)
			}
		}
	}
	tick()
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			tick()
		}
	}
}

// post sends a signed JSON POST to the panel and decodes a 2xx body into out.
func (b *Bot) post(ctx context.Context, path string, payload, out any) error {
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	status, _, resp, err := b.do(ctx, http.MethodPost, path, body, nil)
	if err != nil {
		return err
	}
	switch {
	case status == http.StatusTooManyRequests:
		return ErrDailyCap
	case status < 200 || status > 299:
		return panelError(status, resp)
	}
	if out != nil && len(resp) > 0 {
		if err := json.Unmarshal(resp, out); err != nil {
			return fmt.Errorf("botsdk: decode %s: %w", path, err)
		}
	}
	return nil
}

// do signs and sends one request to the panel.
func (b *Bot) do(ctx context.Context, method, path string, body []byte, header http.Header) (int, http.Header, []byte, error) {
	if b.opts.PanelURL == "" {
		return 0, nil, nil, ErrNoPanel
	}
	req, err := http.NewRequestWithContext(ctx, method, b.opts.PanelURL+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, nil, err
	}
	for k, v := range header {
		req.Header[k] = v
	}
	ts := strconv.FormatInt(b.opts.Now().Unix(), 10)
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("X-Bot-Id", b.opts.BotID)
	req.Header.Set("X-Timestamp", ts)
	// The panel verifies the path it received; sign it as sent (no query here).
	req.Header.Set("X-Signature", hmackit.Sign(b.opts.Secret, method, req.URL.Path, ts, body))

	resp, err := b.opts.HTTPClient.Do(req)
	if err != nil {
		return 0, nil, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	return resp.StatusCode, resp.Header, data, err
}

// PanelError is a non-2xx answer from the panel.
type PanelError struct {
	Status  int
	Code    string
	Message string
}

func (e *PanelError) Error() string {
	if e.Code == "" {
		return fmt.Sprintf("botsdk: panel answered %d", e.Status)
	}
	return fmt.Sprintf("botsdk: panel answered %d %s: %s", e.Status, e.Code, e.Message)
}

func panelError(status int, body []byte) error {
	e := &PanelError{Status: status}
	var env ErrorBody
	if json.Unmarshal(body, &env) == nil {
		e.Code, e.Message = env.Error.Code, env.Error.Message
	}
	return e
}
