package probe

import (
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestLocal(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/ok" {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	}))
	defer srv.Close()
	_, port, _ := net.SplitHostPort(srv.Listener.Addr().String())

	if err := Local(":"+port, "/ok"); err != nil {
		t.Fatalf("healthy: %v", err)
	}
	if err := Local(":"+port, "/down"); err == nil {
		t.Fatal("503 should fail")
	}
	if err := Local("nonsense", "/ok"); err == nil {
		t.Fatal("bad addr should fail")
	}
}
