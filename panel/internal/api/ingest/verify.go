// Package ingest hosts the BOT→PANEL ingest endpoints (events, node
// heartbeats). Every request is HMAC-verified BEFORE any DB write; the bot_id
// is taken ONLY from the verified X-Bot-Id header (invariant I2), never from the
// body. Unlike the M3 read cache (fail-open), the replay-store step here is
// FAIL-CLOSED (docs/08 §8): if Redis is unreachable we reject, because accepting
// a possibly-replayed signed write is worse than dropping a legit one.
package ingest

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/crypto"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

// maxSkewSeconds is the ±window the request timestamp must fall within (§8).
const maxSkewSeconds = 300

// replayTTL is how long a signature is remembered to reject replays (§8).
const replayTTL = 5 * time.Minute

// prevSecretWindow is how long after a rotation the previous HMAC secret keeps
// working, so a bot that hasn't pulled its new secret yet is not locked out
// (brief §14).
const prevSecretWindow = 24 * time.Hour

// maxVerifyBody bounds the body we buffer for signing. The per-endpoint handler
// enforces its own tighter contract limit (≤1 MB events) after verification.
const maxVerifyBody = 2 << 20 // 2 MiB

// BotLookup resolves a bot by id (NOT tenant-scoped: bot_id is HMAC-verified).
type BotLookup interface {
	GetBotByID(ctx context.Context, id uuid.UUID) (sqlc.Bot, error)
}

// ReplayStore records seen signatures with a TTL. SetNX returns ok=false when
// the key already existed (a replay). A non-nil error means the store is
// unreachable and the caller must FAIL CLOSED.
type ReplayStore interface {
	SetNX(ctx context.Context, key string, ttl time.Duration) (ok bool, err error)
}

// Verifier holds the dependencies the ingest verify middleware needs.
type Verifier struct {
	Bots    BotLookup
	Replay  ReplayStore // nil => replay protection unavailable => fail closed
	EncKeys map[string][]byte
}

// botCtxKey carries the verified bot through the request context.
type botCtxKey struct{}

// BotFrom returns the HMAC-verified bot attached by Verify.
func BotFrom(ctx context.Context) (sqlc.Bot, bool) {
	b, ok := ctx.Value(botCtxKey{}).(sqlc.Bot)
	return b, ok
}

// ContextWithBot attaches a verified bot the way Verify does. Exported so other
// packages (and their tests) can construct a request context that PullConfig-
// style handlers, which read BotFrom, will accept.
func ContextWithBot(ctx context.Context, bot sqlc.Bot) context.Context {
	return context.WithValue(ctx, botCtxKey{}, bot)
}

// Verify wraps an ingest handler with the full inbound HMAC flow, in the exact
// order mandated by §8: timestamp window → signature (constant-time) →
// replay-store (fail-closed). On success the verified bot and the already-read
// body are attached to the context and the request body is refilled so the
// handler can re-read it.
func (v *Verifier) Verify(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// bot_id comes ONLY from the header (I2). Unknown bot => 401 without
		// leaking existence (same shape as a bad signature).
		botID, err := uuid.Parse(r.Header.Get("X-Bot-Id"))
		if err != nil {
			reject(w)
			return
		}

		tsStr := r.Header.Get("X-Timestamp")
		ts, err := strconv.ParseInt(tsStr, 10, 64)
		if err != nil {
			reject(w)
			return
		}
		if skew := time.Now().Unix() - ts; skew > maxSkewSeconds || skew < -maxSkewSeconds {
			reject(w)
			return
		}

		body, err := io.ReadAll(io.LimitReader(r.Body, maxVerifyBody))
		if err != nil {
			reject(w)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))

		bot, err := v.Bots.GetBotByID(r.Context(), botID)
		if err != nil {
			reject(w) // unknown bot: do not distinguish from bad signature
			return
		}

		secret, err := crypto.Decrypt(v.EncKeys, bot.EncKeyID, bot.HmacSecretEnc)
		if err != nil {
			reject(w)
			return
		}

		if !hmackit.Verify(secret, r.Header.Get("X-Signature"),
			r.Method, pathWithQuery(r), tsStr, body) {
			// Rotation grace: a bot may still be signing with the PREVIOUS
			// secret for up to 24h after a rotation (brief §14). Accept it only
			// inside that window; otherwise fall through to the uniform reject.
			if !verifyPrevSecret(v.EncKeys, bot, r, tsStr, body) {
				reject(w)
				return
			}
		}

		// Replay-store LAST, fail-closed. Key includes the raw signature.
		if v.Replay == nil {
			httpx.WriteError(w, http.StatusServiceUnavailable, "replay_store_unavailable",
				"replay protection unavailable", true)
			return
		}
		key := "bot:" + botID.String() + ":sig:" + r.Header.Get("X-Signature")
		ok, err := v.Replay.SetNX(r.Context(), key, replayTTL)
		if err != nil {
			httpx.WriteError(w, http.StatusServiceUnavailable, "replay_store_unavailable",
				"replay protection unavailable", true)
			return
		}
		if !ok {
			httpx.WriteError(w, http.StatusConflict, "replayed", "signature already used", false)
			return
		}

		ctx := context.WithValue(r.Context(), botCtxKey{}, bot)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// reject writes the uniform 401 used for every authentication failure so a
// caller cannot distinguish unknown-bot from bad-signature (no existence leak).
func reject(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid signature", false)
}

// pathWithQuery returns the exact string that was signed (§8 canonical string).
func pathWithQuery(r *http.Request) string {
	if r.URL.RawQuery == "" {
		return r.URL.Path
	}
	return r.URL.Path + "?" + r.URL.RawQuery
}

// verifyPrevSecret reports whether the request is validly signed with the bot's
// PREVIOUS secret, and only within prevSecretWindow of the last rotation. It is
// the rotation grace path: outside the window, or with no previous secret, it
// returns false so the caller issues the uniform reject (no secret/timing leak).
func verifyPrevSecret(encKeys map[string][]byte, bot sqlc.Bot, r *http.Request, tsStr string, body []byte) bool {
	if len(bot.HmacSecretPrevEnc) == 0 || !bot.SecretRotatedAt.Valid {
		return false
	}
	if time.Since(bot.SecretRotatedAt.Time) > prevSecretWindow {
		return false
	}
	prev, err := crypto.Decrypt(encKeys, bot.EncKeyID, bot.HmacSecretPrevEnc)
	if err != nil {
		return false
	}
	return hmackit.Verify(prev, r.Header.Get("X-Signature"),
		r.Method, pathWithQuery(r), tsStr, body)
}
