package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

// signedGet signs and sends a GET to the panel (used by the config-pull loop).
// It forwards If-None-Match when a prior ETag is known and returns the status,
// the response ETag, and the body (empty on 304).
func (s *Server) signedGet(ctx context.Context, path, etag string) (int, string, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.PanelURL+path, nil)
	if err != nil {
		return 0, "", nil, err
	}
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	req.Header.Set("X-Bot-Id", s.cfg.BotID)
	req.Header.Set("X-Timestamp", ts)
	req.Header.Set("X-Signature", hmackit.Sign(s.cfg.Secret, http.MethodGet, path, ts, nil))
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, "", nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, resp.Header.Get("ETag"), body, nil
}

// signedPost signs and sends a POST to the panel using the same canonical HMAC
// scheme as inbound verification. Returns the response status.
func (s *Server) signedPost(ctx context.Context, path string, payload any) (int, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.PanelURL+path, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	pwq := path // panel paths carry no query for these endpoints
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Bot-Id", s.cfg.BotID)
	req.Header.Set("X-Timestamp", ts)
	req.Header.Set("X-Signature", hmackit.Sign(s.cfg.Secret, http.MethodPost, pwq, ts, body))

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	return resp.StatusCode, nil
}

func (s *Server) emitEvents(ctx context.Context) {
	t := time.NewTicker(s.cfg.EmitEvery)
	defer t.Stop()
	seq := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			seq++
			batch := map[string]any{
				"events": []map[string]any{{
					"type":             "job.completed",
					"idempotency_key":  fmt.Sprintf("telegram:%s:%d", s.cfg.BotID, seq),
					"occurred_at":      time.Now().UTC().Format(time.RFC3339),
					"telegram_user_id": 12345678,
					"correlation_id":   fmt.Sprintf("upd_%d_%s", seq, s.cfg.BotID),
					"payload": map[string]any{
						"title":  fmt.Sprintf("Job %d finished", seq),
						"fields": map[string]any{"source": "youtube", "size_bytes": 91234567},
					},
				}},
			}
			if status, err := s.signedPost(ctx, "/api/v1/ingest/events", batch); err != nil {
				s.cfg.Logger.Warn("emit events failed", "err", err)
			} else {
				s.cfg.Logger.Info("emitted events", "status", status, "seq", seq)
			}
		}
	}
}

func (s *Server) emitHeartbeats(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	nodes := []map[string]any{
		{"node_id": "eu-1", "role": "worker", "region": "de-fra", "active_jobs": 2, "capacity": 8, "version": "0.1.0"},
		{"node_id": "eu-2", "role": "worker", "region": "de-fra", "active_jobs": 3, "capacity": 8, "version": "0.1.0"},
	}
	send := func() {
		for _, n := range nodes {
			if status, err := s.signedPost(ctx, "/api/v1/ingest/nodes/heartbeat", n); err != nil {
				s.cfg.Logger.Warn("heartbeat failed", "node", n["node_id"], "err", err)
			} else {
				s.cfg.Logger.Info("heartbeat", "node", n["node_id"], "status", status)
			}
		}
	}
	send() // immediate first beat
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			send()
		}
	}
}

// pullConfig polls the panel's config-pull endpoint (config_delivery=pull),
// honouring ETag/304 so an unchanged config is cheap. When the config changes
// it bumps the reported config_version so a subsequent /health reflects it —
// this is what proves the settings→bot delivery loop end to end.
func (s *Server) pullConfig(ctx context.Context) {
	path := "/api/v1/bots/" + s.cfg.BotID + "/config"
	t := time.NewTicker(20 * time.Second)
	defer t.Stop()
	var etag string
	poll := func() {
		status, newETag, body, err := s.signedGet(ctx, path, etag)
		if err != nil {
			s.cfg.Logger.Warn("config pull failed", "err", err)
			return
		}
		switch status {
		case http.StatusNotModified:
			s.cfg.Logger.Info("config unchanged", "etag", etag)
		case http.StatusOK:
			var cfg struct {
				ConfigVersion int64           `json:"config_version"`
				Values        json.RawMessage `json:"values"`
			}
			if err := json.Unmarshal(body, &cfg); err != nil {
				s.cfg.Logger.Warn("config decode failed", "err", err)
				return
			}
			etag = newETag
			s.configVer.Store(cfg.ConfigVersion)
			s.cfg.Logger.Info("config applied", "version", cfg.ConfigVersion, "etag", etag, "values", string(cfg.Values))
		default:
			s.cfg.Logger.Warn("config pull unexpected status", "status", status, "body", string(body))
		}
	}
	poll() // immediate first pull
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			poll()
		}
	}
}
