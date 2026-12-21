package botsdk

import (
	"bytes"
	"io"
	"net/http"
	"strconv"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

// MaxSkew is the accepted distance between X-Timestamp and the bot's clock
// (docs/08-request-signing.md).
const MaxSkew = 300

// maxBody bounds what Verify reads to hash; panel requests are small.
const maxBody = 2 << 20

// Verify wraps h with inbound HMAC verification: bot id, then timestamp
// window, then a constant-time signature check. Replay protection is the
// panel's job; a bot only authenticates the caller. Handle and HandleWrite
// already apply it; use Verify directly to mount routes on another router.
func (b *Bot) Verify(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Bot-Id") != b.opts.BotID {
			WriteError(w, http.StatusUnauthorized, "unauthorized", "bad bot id", false)
			return
		}
		tsStr := r.Header.Get("X-Timestamp")
		ts, err := strconv.ParseInt(tsStr, 10, 64)
		if err != nil {
			WriteError(w, http.StatusUnauthorized, "unauthorized", "bad timestamp", false)
			return
		}
		if skew := b.opts.Now().Unix() - ts; skew > MaxSkew || skew < -MaxSkew {
			WriteError(w, http.StatusUnauthorized, "unauthorized", "timestamp out of window", false)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
		if err != nil {
			WriteError(w, http.StatusBadRequest, "bad_request", "unreadable body", false)
			return
		}
		if len(body) > maxBody {
			WriteError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "body over 2 MiB", false)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		if !hmackit.Verify(b.opts.Secret, r.Header.Get("X-Signature"), r.Method, PathWithQuery(r), tsStr, body) {
			WriteError(w, http.StatusUnauthorized, "unauthorized", "bad signature", false)
			return
		}
		h.ServeHTTP(w, r)
	})
}

// PathWithQuery is the request target exactly as it is signed: the path plus
// "?" and the raw query when present.
func PathWithQuery(r *http.Request) string {
	if r.URL.RawQuery == "" {
		return r.URL.Path
	}
	return r.URL.Path + "?" + r.URL.RawQuery
}
