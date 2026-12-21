package botclient

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/sadeqi-ah/botmother/pkg/hmackit"
)

// TestSignsOutbound stands up a server that verifies the panel's signature the
// same way a real bot would, proving the panel signs correctly end-to-end.
func TestSignsOutbound(t *testing.T) {
	secret := []byte("shared-secret")
	botID := "bot_test"

	var verified bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Bot-Id") != botID {
			w.WriteHeader(401)
			return
		}
		pwq := r.URL.Path
		if r.URL.RawQuery != "" {
			pwq += "?" + r.URL.RawQuery
		}
		// Body is empty for GET.
		if !hmackit.Verify(secret, r.Header.Get("X-Signature"),
			r.Method, pwq, r.Header.Get("X-Timestamp"), nil) {
			w.WriteHeader(401)
			return
		}
		verified = true
		w.WriteHeader(200)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	}))
	defer srv.Close()

	c := New(srv.URL, botID, secret)

	resp, err := c.Health(context.Background())
	if err != nil {
		t.Fatalf("health: %v", err)
	}
	if resp.Status != 200 {
		t.Fatalf("status = %d, want 200 (signature rejected?)", resp.Status)
	}
	if !verified {
		t.Error("server did not verify the signature")
	}
}

func TestFetchResourceCarriesQuery(t *testing.T) {
	secret := []byte("s")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		pwq := r.URL.Path + "?" + r.URL.RawQuery
		if !hmackit.Verify(secret, r.Header.Get("X-Signature"),
			r.Method, pwq, r.Header.Get("X-Timestamp"), nil) {
			w.WriteHeader(401)
			return
		}
		w.WriteHeader(200)
	}))
	defer srv.Close()

	c := New(srv.URL, "b", secret)
	resp, err := c.FetchResource(context.Background(), "/panel/v1/jobs?limit=10&status=done")
	if err != nil {
		t.Fatalf("fetch: %v", err)
	}
	if resp.Status != 200 {
		t.Errorf("status = %d, want 200", resp.Status)
	}
}

func TestTransportErrorOnDeadServer(t *testing.T) {
	c := New("http://127.0.0.1:1", "b", []byte("s")) // nothing listening
	_, err := c.Health(context.Background())
	if err == nil {
		t.Fatal("expected transport error")
	}
	if _, ok := err.(*TransportError); !ok {
		t.Errorf("err type = %T, want *TransportError", err)
	}
}

func TestCallWriteSendsIdempotencyKey(t *testing.T) {
	var gotKey string
	var verified bool
	secret := []byte("s3cret")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotKey = r.Header.Get("X-Idempotency-Key")
		// The key is outside the canonical string: the signature still verifies.
		verified = hmackit.Verify(secret, r.Header.Get("X-Signature"), r.Method, r.URL.Path, r.Header.Get("X-Timestamp"), []byte(`{"a":1}`))
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	c := New(srv.URL, "bot_7", secret)
	if _, err := c.CallWrite(context.Background(), http.MethodPost, "/x", []byte(`{"a":1}`), "key-12345678"); err != nil {
		t.Fatal(err)
	}
	if gotKey != "key-12345678" {
		t.Fatalf("X-Idempotency-Key = %q", gotKey)
	}
	if !verified {
		t.Fatal("signature did not verify with the idempotency header present")
	}
}
