package ingest

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/crypto"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

// --- test doubles ---------------------------------------------------------

var testKeys = map[string][]byte{"1": []byte("0123456789abcdef0123456789abcdef")}

type fakeBots struct {
	bot sqlc.Bot
	err error
}

func (f fakeBots) GetBotByID(_ context.Context, id uuid.UUID) (sqlc.Bot, error) {
	if f.err != nil {
		return sqlc.Bot{}, f.err
	}
	if id != f.bot.ID {
		return sqlc.Bot{}, errors.New("not found")
	}
	return f.bot, nil
}

// memReplay is an in-memory ReplayStore. down=true simulates Redis unreachable.
type memReplay struct {
	mu   sync.Mutex
	seen map[string]bool
	down bool
}

func newMemReplay() *memReplay { return &memReplay{seen: map[string]bool{}} }

func (m *memReplay) SetNX(_ context.Context, key string, _ time.Duration) (bool, error) {
	if m.down {
		return false, errors.New("redis down")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.seen[key] {
		return false, nil
	}
	m.seen[key] = true
	return true, nil
}

// makeBot builds a bot whose secret encrypts to a known plaintext.
func makeBot(t *testing.T, status string) (sqlc.Bot, []byte) {
	t.Helper()
	secret := []byte("shared-hmac-secret-value")
	enc, keyID, err := crypto.Encrypt(testKeys, "1", secret)
	if err != nil {
		t.Fatalf("encrypt secret: %v", err)
	}
	return sqlc.Bot{
		ID:            uuid.New(),
		Status:        status,
		EncKeyID:      keyID,
		HmacSecretEnc: enc,
	}, secret
}

// signedReq builds a signed ingest request for the given bot/secret.
func signedReq(botID uuid.UUID, secret []byte, method, path, body string) *http.Request {
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("X-Bot-Id", botID.String())
	req.Header.Set("X-Timestamp", ts)
	req.Header.Set("X-Signature", hmackit.Sign(secret, method, path, ts, []byte(body)))
	return req
}

// --- verify tests ---------------------------------------------------------

func TestVerify(t *testing.T) {
	bot, secret := makeBot(t, "active")
	okHandler := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	newVerifier := func(replay ReplayStore) *Verifier {
		return &Verifier{Bots: fakeBots{bot: bot}, Replay: replay, EncKeys: testKeys}
	}

	t.Run("valid passes", func(t *testing.T) {
		v := newVerifier(newMemReplay())
		rec := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec, signedReq(bot.ID, secret, "POST", "/api/v1/ingest/events", `{}`))
		if rec.Code != http.StatusOK {
			t.Fatalf("code = %d, want 200", rec.Code)
		}
	})

	t.Run("tampered body fails", func(t *testing.T) {
		v := newVerifier(newMemReplay())
		req := signedReq(bot.ID, secret, "POST", "/api/v1/ingest/events", `{}`)
		req.Body = http.NoBody
		req = httptest.NewRequest("POST", "/api/v1/ingest/events", strings.NewReader(`{"tampered":true}`))
		// keep original headers by re-signing the OLD body then swapping:
		ts := strconv.FormatInt(time.Now().Unix(), 10)
		req.Header.Set("X-Bot-Id", bot.ID.String())
		req.Header.Set("X-Timestamp", ts)
		req.Header.Set("X-Signature", hmackit.Sign(secret, "POST", "/api/v1/ingest/events", ts, []byte(`{}`)))
		rec := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("code = %d, want 401", rec.Code)
		}
	})

	t.Run("expired timestamp fails", func(t *testing.T) {
		v := newVerifier(newMemReplay())
		old := strconv.FormatInt(time.Now().Add(-10*time.Minute).Unix(), 10)
		req := httptest.NewRequest("POST", "/api/v1/ingest/events", strings.NewReader(`{}`))
		req.Header.Set("X-Bot-Id", bot.ID.String())
		req.Header.Set("X-Timestamp", old)
		req.Header.Set("X-Signature", hmackit.Sign(secret, "POST", "/api/v1/ingest/events", old, []byte(`{}`)))
		rec := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("code = %d, want 401", rec.Code)
		}
	})

	t.Run("replayed signature rejected", func(t *testing.T) {
		replay := newMemReplay()
		v := newVerifier(replay)
		req1 := signedReq(bot.ID, secret, "POST", "/api/v1/ingest/events", `{}`)
		// Reuse the exact same signature by copying headers.
		sig := req1.Header.Get("X-Signature")
		ts := req1.Header.Get("X-Timestamp")
		build := func() *http.Request {
			r := httptest.NewRequest("POST", "/api/v1/ingest/events", strings.NewReader(`{}`))
			r.Header.Set("X-Bot-Id", bot.ID.String())
			r.Header.Set("X-Timestamp", ts)
			r.Header.Set("X-Signature", sig)
			return r
		}
		rec1 := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec1, build())
		if rec1.Code != http.StatusOK {
			t.Fatalf("first code = %d, want 200", rec1.Code)
		}
		rec2 := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec2, build())
		if rec2.Code != http.StatusConflict {
			t.Fatalf("replay code = %d, want 409", rec2.Code)
		}
	})

	t.Run("redis down fails closed", func(t *testing.T) {
		replay := newMemReplay()
		replay.down = true
		v := newVerifier(replay)
		rec := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec, signedReq(bot.ID, secret, "POST", "/api/v1/ingest/events", `{}`))
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("code = %d, want 503 (fail closed)", rec.Code)
		}
	})

	t.Run("nil replay store fails closed", func(t *testing.T) {
		v := newVerifier(nil)
		rec := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec, signedReq(bot.ID, secret, "POST", "/api/v1/ingest/events", `{}`))
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("code = %d, want 503 (fail closed)", rec.Code)
		}
	})

	t.Run("unknown bot 401 no leak", func(t *testing.T) {
		v := &Verifier{Bots: fakeBots{bot: bot}, Replay: newMemReplay(), EncKeys: testKeys}
		other := uuid.New()
		rec := httptest.NewRecorder()
		v.Verify(okHandler).ServeHTTP(rec, signedReq(other, secret, "POST", "/api/v1/ingest/events", `{}`))
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("code = %d, want 401", rec.Code)
		}
	})
}
