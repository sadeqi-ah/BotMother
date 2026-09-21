package server

import (
	"bytes"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

const maxSkewSeconds = 300

// verify wraps a handler with inbound HMAC verification following the contract
// flow: bot-id match -> timestamp window -> signature (constant-time). Replay
// protection is the panel's job; a bot just authenticates the caller.
func (s *Server) verify(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Bot-Id") != s.cfg.BotID {
			unauthorized(w, "bad bot id")
			return
		}

		tsStr := r.Header.Get("X-Timestamp")
		ts, err := strconv.ParseInt(tsStr, 10, 64)
		if err != nil {
			unauthorized(w, "bad timestamp")
			return
		}
		if skew := time.Now().Unix() - ts; skew > maxSkewSeconds || skew < -maxSkewSeconds {
			unauthorized(w, "timestamp out of window")
			return
		}

		body, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
		if err != nil {
			unauthorized(w, "unreadable body")
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))

		if !hmackit.Verify(s.cfg.Secret, r.Header.Get("X-Signature"),
			r.Method, pathWithQuery(r), tsStr, body) {
			unauthorized(w, "bad signature")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func pathWithQuery(r *http.Request) string {
	if r.URL.RawQuery == "" {
		return r.URL.Path
	}
	return r.URL.Path + "?" + r.URL.RawQuery
}

func unauthorized(w http.ResponseWriter, msg string) {
	writeErr(w, http.StatusUnauthorized, "unauthorized", msg)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	type errBody struct {
		Error struct {
			Code      string `json:"code"`
			Message   string `json:"message"`
			Retryable bool   `json:"retryable"`
		} `json:"error"`
	}
	var b errBody
	b.Error.Code = code
	b.Error.Message = msg
	writeJSON(w, status, b)
}
