// Package botclient makes signed outbound HTTP calls from the panel to a bot,
// using the shared canonical HMAC scheme (pkg/hmackit). It carries the per-bot
// decrypted secret and the contract timeouts (brief §7.1). It performs no domain
// interpretation — it builds a request from declared method+path and returns the
// raw response.
package botclient

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

// Timeouts per brief §7.1.
const (
	HealthTimeout   = 5 * time.Second
	ResourceTimeout = 10 * time.Second
	WriteTimeout    = 20 * time.Second
	FileTimeout     = 2 * time.Minute
)

// Client signs and sends requests to one bot.
type Client struct {
	BaseURL string
	BotID   string
	Secret  []byte
	HTTP    *http.Client
}

// New builds a Client. baseURL should have no trailing slash.
func New(baseURL, botID string, secret []byte) *Client {
	return &Client{
		BaseURL: strings.TrimRight(baseURL, "/"),
		BotID:   botID,
		Secret:  secret,
		HTTP:    &http.Client{},
	}
}

// Response is the raw result of a bot call.
type Response struct {
	Status int
	Body   []byte
}

// Do signs and sends a request. pathWithQuery is appended to BaseURL and is the
// exact string that gets signed (no reordering). timeout bounds the call.
func (c *Client) Do(ctx context.Context, method, pathWithQuery string, body []byte, timeout time.Duration) (*Response, error) {
	return c.do(ctx, method, pathWithQuery, body, timeout, "")
}

// do is Do plus an optional X-Idempotency-Key. The key is not part of the
// canonical string (§8), so it does not change the signature.
func (c *Client) do(ctx context.Context, method, pathWithQuery string, body []byte, timeout time.Duration, idemKey string) (*Response, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	req, err := c.newRequest(ctx, method, pathWithQuery, body)
	if err != nil {
		return nil, err
	}
	if idemKey != "" {
		req.Header.Set("X-Idempotency-Key", idemKey)
	}

	resp, err := c.HTTP.Do(req)
	if err != nil {
		return nil, &TransportError{Err: err}
	}
	defer resp.Body.Close()

	data, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, &TransportError{Err: err}
	}
	return &Response{Status: resp.StatusCode, Body: data}, nil
}

// newRequest builds a signed request.
func (c *Client) newRequest(ctx context.Context, method, pathWithQuery string, body []byte) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, method, c.BaseURL+pathWithQuery, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("botclient: build request: %w", err)
	}
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("X-Bot-Id", c.BotID)
	req.Header.Set("X-Timestamp", ts)
	req.Header.Set("X-Signature", hmackit.Sign(c.Secret, method, pathWithQuery, ts, body))
	return req, nil
}

// Stream is an open response whose body has not been read. Close it.
type Stream struct {
	Status        int
	ContentType   string
	ContentLength int64 // -1 when unknown
	Body          io.ReadCloser
}

// OpenFile signs and sends a GET and returns the body unread, for files too
// large to buffer. FileTimeout covers the whole transfer.
func (c *Client) OpenFile(ctx context.Context, path string) (*Stream, error) {
	ctx, cancel := context.WithTimeout(ctx, FileTimeout)
	req, err := c.newRequest(ctx, http.MethodGet, path, nil)
	if err != nil {
		cancel()
		return nil, err
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		cancel()
		return nil, &TransportError{Err: err}
	}
	return &Stream{
		Status: resp.StatusCode, ContentType: resp.Header.Get("Content-Type"),
		ContentLength: resp.ContentLength, Body: cancelOnClose{resp.Body, cancel},
	}, nil
}

type cancelOnClose struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (c cancelOnClose) Close() error {
	defer c.cancel()
	return c.ReadCloser.Close()
}

// Health calls GET /health.
func (c *Client) Health(ctx context.Context) (*Response, error) {
	return c.Do(ctx, http.MethodGet, "/health", nil, HealthTimeout)
}

// FetchSchema calls GET /schema.
func (c *Client) FetchSchema(ctx context.Context) (*Response, error) {
	return c.Do(ctx, http.MethodGet, "/schema", nil, ResourceTimeout)
}

// FetchResource calls a declared resource request (GET). pathWithQuery already
// includes any forwarded filters + cursor.
func (c *Client) FetchResource(ctx context.Context, pathWithQuery string) (*Response, error) {
	return c.Do(ctx, http.MethodGet, pathWithQuery, nil, ResourceTimeout)
}

// CallWrite signs and sends a declared write (action/create/update): POST or
// PATCH with the 20s write timeout (brief §7.1). body may be nil for an action
// with no input_schema. idemKey is sent as X-Idempotency-Key, which §8 requires
// for writes and actions so a retried call is executed by the bot only once.
func (c *Client) CallWrite(ctx context.Context, method, pathWithQuery string, body []byte, idemKey string) (*Response, error) {
	return c.do(ctx, method, pathWithQuery, body, WriteTimeout, idemKey)
}

// TransportError marks a network/timeout failure (maps to a degraded bot).
type TransportError struct{ Err error }

func (e *TransportError) Error() string { return "botclient: transport: " + e.Err.Error() }
func (e *TransportError) Unwrap() error { return e.Err }
