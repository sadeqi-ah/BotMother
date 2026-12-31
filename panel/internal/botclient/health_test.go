package botclient

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestProbe(t *testing.T) {
	for _, tc := range []struct {
		name, body string
		code       int
		want       string
		problems   int
	}{
		{"ok", `{"status":"ok"}`, 200, HealthOK, 0},
		{"reports itself degraded", `{"status":"degraded","problems":["no node\n online",""]}`, 200, HealthDegraded, 1},
		{"reports itself down", `{"status":"down"}`, 200, HealthDown, 0},
		{"ok ignores problems", `{"status":"ok","problems":["x"]}`, 200, HealthOK, 0},
		{"no contract body", `hello`, 200, HealthOK, 0},
		{"problems of the wrong type", `{"status":"degraded","problems":"x"}`, 200, HealthDegraded, 0},
		{"non-200", `{"status":"ok"}`, 503, HealthDegraded, 0},
		{"wrong secret", `{"error":{"message":"bad signature"}}`, 401, HealthDegraded, 1},
		{"flood", `{"status":"degraded","problems":[` + strings.Repeat(`"`+strings.Repeat("x", 999)+`",`, 50) + `"y"]}`, 200, HealthDegraded, maxProblems},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tc.code)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()
			h := New(srv.URL, "b", []byte("s")).Probe(context.Background())
			if h.Status != tc.want || len(h.Problems) != tc.problems {
				t.Fatalf("got %+v", h)
			}
			for _, p := range h.Problems {
				if len([]rune(p)) > maxProblemLen+1 || strings.Contains(p, "\n") {
					t.Errorf("unbounded problem %q", p)
				}
			}
		})
	}
	if h := New("http://127.0.0.1:1", "b", []byte("s")).Probe(context.Background()); h.Status != HealthDown {
		t.Errorf("unreachable: %+v", h)
	}
}
