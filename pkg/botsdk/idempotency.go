package botsdk

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"sync"
	"time"
)

// idemTTL is how long a write's response is remembered. The panel keeps a key
// alive only while one form/confirm dialog is open, so a day is generous.
const idemTTL = 24 * time.Hour

// maxIdemKey bounds the header; the panel sends UUIDs (36 chars).
const maxIdemKey = 128

// idemEntry is one remembered write. done is closed once the first request
// finished, so a concurrent duplicate waits and then replays instead of
// running the write a second time.
type idemEntry struct {
	fingerprint string
	done        chan struct{}
	status      int
	header      http.Header
	body        []byte
	at          time.Time
}

type idemStore struct {
	mu      sync.Mutex
	entries map[string]*idemEntry
}

func newIdemStore() *idemStore { return &idemStore{entries: map[string]*idemEntry{}} }

// Idempotent wraps a write handler (brief §8: X-Idempotency-Key is required
// for writes and actions). It must sit inside Verify so only authenticated
// callers can occupy a key; HandleWrite composes both. Entries live in memory,
// so a bot running several replicas should route a key to one replica or
// accept that a duplicate hitting another replica runs again.
//
//   - missing/oversized key        -> 400 idempotency_key_required
//   - new key                      -> run the handler, remember the response
//   - same key, same request       -> replay the remembered response
//     (Idempotent-Replayed: true), the handler does not run again
//   - same key, different request  -> 422 idempotency_key_reused
//   - a 5xx is not remembered, so a retry runs again
func (b *Bot) Idempotent(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get("X-Idempotency-Key")
		if key == "" || len(key) > maxIdemKey {
			WriteError(w, http.StatusBadRequest, "idempotency_key_required", "X-Idempotency-Key header required for writes", false)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			WriteError(w, http.StatusBadRequest, "bad_request", "unreadable body", false)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		sum := sha256.Sum256(body)
		fp := r.Method + " " + PathWithQuery(r) + " " + hex.EncodeToString(sum[:])

		st := b.idem
		st.mu.Lock()
		now := b.opts.Now()
		for k, e := range st.entries { // tiny in-memory store: sweep inline
			if now.Sub(e.at) > idemTTL {
				delete(st.entries, k)
			}
		}
		if e, ok := st.entries[key]; ok {
			st.mu.Unlock()
			if e.fingerprint != fp {
				WriteError(w, http.StatusUnprocessableEntity, "idempotency_key_reused", "key already used for a different request", false)
				return
			}
			<-e.done
			for k, v := range e.header {
				w.Header()[k] = v
			}
			w.Header().Set("Idempotent-Replayed", "true")
			w.WriteHeader(e.status)
			_, _ = w.Write(e.body)
			return
		}
		e := &idemEntry{fingerprint: fp, done: make(chan struct{}), at: now}
		st.entries[key] = e
		st.mu.Unlock()

		rec := &recorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		e.status, e.header, e.body = rec.status, w.Header().Clone(), rec.buf.Bytes()
		if e.status >= 500 {
			// A server-side failure is not an outcome worth pinning: free the
			// key so the caller's retry runs the write again.
			st.mu.Lock()
			delete(st.entries, key)
			st.mu.Unlock()
		}
		close(e.done)
	})
}

// recorder tees the response so it can be replayed later.
type recorder struct {
	http.ResponseWriter
	status int
	buf    bytes.Buffer
}

func (r *recorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *recorder) Write(p []byte) (int, error) {
	r.buf.Write(p)
	return r.ResponseWriter.Write(p)
}
