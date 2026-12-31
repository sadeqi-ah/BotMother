package admin

import (
	"errors"
	"net"
	"net/url"
	"strings"
	"syscall"
)

// connectionProblem says in words why no answer came from a bot's base URL.
// Loopback gets its own hint: people enter the address that works on the bot's
// server, but the panel opens it from the server it runs on itself.
func connectionProblem(baseURL string, err error) string {
	host, name := baseURL, ""
	if u, parseErr := url.Parse(baseURL); parseErr == nil {
		host, name = u.Host, u.Hostname()
	}

	var dns *net.DNSError
	var timeout net.Error
	var msg string
	switch {
	case errors.As(err, &dns) && dns.IsNotFound:
		return "The panel's server does not know the host " + name + "."
	case errors.Is(err, syscall.ECONNREFUSED):
		msg = "Nothing listens on " + host + "."
	case errors.As(err, &timeout) && timeout.Timeout():
		msg = "No answer from " + host + " in time. A firewall may block it."
	default:
		msg = strings.TrimSuffix(err.Error(), ".") + "."
	}

	if ip := net.ParseIP(name); name == "localhost" || (ip != nil && ip.IsLoopback()) {
		msg += " " + name + " is the server the panel runs on. If the bot is on another one, use its public address."
	}
	return msg
}
