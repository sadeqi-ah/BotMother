package admin

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
)

func TestConnectionProblem(t *testing.T) {
	// A port that was just closed refuses connections.
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	closed := "http://" + l.Addr().String()
	l.Close()
	_, refused := botclient.New(closed, "id", []byte("secret")).Health(t.Context())

	silent, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer silent.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", "http://"+silent.Addr().String(), nil)
	_, late := http.DefaultClient.Do(req)

	const loopbackHint = "is the server the panel runs on"
	cases := []struct {
		name, url string
		err       error
		want      string
		hint      bool
	}{
		{"refused on loopback", closed, refused, "Nothing listens on 127.0.0.1:", true},
		{"refused elsewhere", "http://10.0.0.5:8000", refused, "Nothing listens on 10.0.0.5:8000.", false},
		{"timeout", "http://10.0.0.5:8000", late, "firewall", false},
		{"unknown host", "https://bot.invalid", &net.DNSError{IsNotFound: true}, "does not know the host bot.invalid", false},
		{"localhost", "http://localhost:1", errors.New("boom"), "boom.", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := connectionProblem(tc.url, tc.err)
			if !strings.Contains(got, tc.want) || strings.Contains(got, loopbackHint) != tc.hint {
				t.Errorf("connectionProblem = %q; want %q, loopback hint %v", got, tc.want, tc.hint)
			}
		})
	}
}
