// Package probe implements the `-healthcheck` mode of BotMother's binaries.
// The runtime images are distroless (no shell, no curl), so a container
// HEALTHCHECK runs the binary itself against its own health endpoint.
package probe

import (
	"fmt"
	"net"
	"net/http"
	"time"
)

// Local GETs path on this process's listen address (":8080" → 127.0.0.1:8080)
// and returns nil only for a 200.
func Local(addr, path string) error {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("probe: bad listen address %q: %w", addr, err)
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	c := &http.Client{Timeout: 3 * time.Second}
	resp, err := c.Get("http://" + net.JoinHostPort(host, port) + path)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("probe: %s returned %d", path, resp.StatusCode)
	}
	return nil
}
