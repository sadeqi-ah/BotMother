package botclient

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
)

// Health classifications. Unknown means the panel could not even ask.
const (
	HealthOK       = "ok"
	HealthDegraded = "degraded"
	HealthDown     = "down"
	HealthUnknown  = "unknown"
)

// Bounds on what a bot can put into an alert or the fleet page.
const (
	maxProblems   = 10
	maxProblemLen = 300
)

// Health is one classified /health probe.
type Health struct {
	Status   string   `json:"status"`
	Problems []string `json:"problems,omitempty"` // for operators, mostly the bot's own words
}

// Probe calls GET /health and classifies the answer.
func (c *Client) Probe(ctx context.Context) Health {
	resp, err := c.Health(ctx)
	if err != nil {
		return ClassifyHealth(0, nil, err)
	}
	return ClassifyHealth(resp.Status, resp.Body, nil)
}

// refused is the problem of a bot that answers 401 to the panel's signature.
const refused = "The bot refuses the panel's signature. Check its id, its secret and its clock."

// ClassifyHealth takes the result of Client.Health. No answer is "down" and a
// non-200 is "degraded"; a 200 is whatever the bot reports about itself, or ok if
// its body carries no known status.
func ClassifyHealth(status int, body []byte, err error) Health {
	if err != nil {
		return Health{Status: HealthDown}
	}
	if status == http.StatusUnauthorized {
		return Health{Status: HealthDegraded, Problems: []string{refused}}
	}
	if status != http.StatusOK {
		return Health{Status: HealthDegraded}
	}
	var said Health
	_ = json.Unmarshal(body, &said)
	switch said.Status {
	case HealthDegraded, HealthDown:
	default:
		return Health{Status: HealthOK}
	}
	h := Health{Status: said.Status}
	for _, p := range said.Problems {
		p = strings.Join(strings.Fields(strings.ToValidUTF8(p, "")), " ")
		if r := []rune(p); len(r) > maxProblemLen {
			p = string(r[:maxProblemLen]) + "…"
		}
		if p != "" && len(h.Problems) < maxProblems {
			h.Problems = append(h.Problems, p)
		}
	}
	return h
}
