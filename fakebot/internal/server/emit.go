package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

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
