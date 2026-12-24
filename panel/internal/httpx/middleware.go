// Package httpx holds the router and cross-cutting middleware: panic recovery,
// request logging, session auth, and CSRF. See docs/DECISIONS.md (L9, L10).
package httpx

import (
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"net/http"
	"time"
)

// Recover catches panics in downstream handlers, logs them, and returns a
// generic 500. The recover middleware is a last resort, not a strategy
// (brief §17).
func Recover(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if v := recover(); v != nil {
					if v == http.ErrAbortHandler {
						panic(v) // a deliberate abort of a response already under way
					}
					logger.Error("panic recovered",
						"err", v,
						"path", r.URL.Path,
						"correlation_id", CorrelationID(r.Context()),
					)
					WriteError(w, http.StatusInternalServerError, "internal", "internal error", false)
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

// RequestLog assigns a correlation id and logs one structured line per request.
// It never logs secrets, tokens, signatures, or full payloads (brief §17).
func RequestLog(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cid := r.Header.Get("X-Correlation-Id")
			if cid == "" {
				cid = randomToken(8)
			}
			ctx := withCorrelationID(r.Context(), cid)
			r = r.WithContext(ctx)

			sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
			start := time.Now()
			next.ServeHTTP(sw, r)

			logger.Info("request",
				"method", r.Method,
				"path", r.URL.Path,
				"status", sw.status,
				"dur_ms", time.Since(start).Milliseconds(),
				"correlation_id", cid,
				"bot_id", r.Header.Get("X-Bot-Id"),
			)
		})
	}
}

type statusWriter struct {
	http.ResponseWriter
	status int
	wrote  bool
}

func (s *statusWriter) WriteHeader(code int) {
	if !s.wrote {
		s.status = code
		s.wrote = true
	}
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusWriter) Write(b []byte) (int, error) {
	s.wrote = true
	return s.ResponseWriter.Write(b)
}

func randomToken(nbytes int) string {
	b := make([]byte, nbytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
