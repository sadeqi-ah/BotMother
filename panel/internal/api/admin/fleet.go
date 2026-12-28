package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// healthTTL is how long a bot's /health probe result is cached (brief §8).
const healthTTL = 60 * time.Second

// nodeOut is one node row in the fleet view.
type nodeOut struct {
	NodeID     string    `json:"node_id"`
	Role       string    `json:"role"`
	Region     string    `json:"region"`
	ActiveJobs int32     `json:"active_jobs"`
	Capacity   int32     `json:"capacity"`
	Version    string    `json:"version"`
	LastSeenAt time.Time `json:"last_seen_at"`
	Stale      bool      `json:"stale"`
}

// fleetBot is one bot row in the fleet view.
type fleetBot struct {
	ID         uuid.UUID  `json:"id"`
	Name       string     `json:"name"`
	Status     string     `json:"status"`
	Health     string     `json:"health"` // ok|degraded|down|unknown
	Problems   []string   `json:"problems,omitempty"`
	LastSeenAt *time.Time `json:"last_seen_at,omitempty"`
	Nodes      []nodeOut  `json:"nodes"`
	StaleNodes int        `json:"stale_nodes"`
}

// Fleet handles GET /admin/fleet: all bots in the active tenant with their
// health snapshot (60s cached probe) and node list with computed staleness.
// All roles may read.
func (h *LifecycleHandler) Fleet(w http.ResponseWriter, r *http.Request) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return
	}

	bots, err := h.Store.ListBotsForFleet(r.Context(), id.TenantID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list bots", false)
		return
	}
	nodes, err := h.Store.ListHeartbeatsForTenant(r.Context(), id.TenantID)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "could not list nodes", false)
		return
	}

	// Group nodes by bot.
	byBot := make(map[uuid.UUID][]nodeOut, len(bots))
	for _, n := range nodes {
		byBot[n.BotID] = append(byBot[n.BotID], nodeOut{
			NodeID:     n.NodeID,
			Role:       n.Role,
			Region:     n.Region,
			ActiveJobs: n.ActiveJobs,
			Capacity:   n.Capacity,
			Version:    n.Version,
			LastSeenAt: n.LastSeenAt,
			Stale:      n.Stale,
		})
	}

	out := make([]fleetBot, 0, len(bots))
	for _, b := range bots {
		ns := byBot[b.ID]
		if ns == nil {
			ns = []nodeOut{} // JSON []; never null (TS contract expects an array)
		}
		stale := 0
		for _, n := range ns {
			if n.Stale {
				stale++
			}
		}
		health := h.healthOf(r.Context(), b)
		fb := fleetBot{
			ID:         b.ID,
			Name:       b.Name,
			Status:     b.Status,
			Health:     health.Status,
			Problems:   health.Problems,
			Nodes:      ns,
			StaleNodes: stale,
		}
		if b.LastSeenAt.Valid {
			t := b.LastSeenAt.Time
			fb.LastSeenAt = &t
		}
		out = append(out, fb)
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"bots": out})
}

// healthOf returns the bot's health, using a 60s Redis snapshot. On a
// cache miss it probes GET {base_url}/health (5s, signed) and caches the result.
// Only 'active' bots are probed; others report 'unknown'. Cache/redis failures
// fall open to a live probe or 'unknown' — never a fake ok.
func (h *LifecycleHandler) healthOf(ctx context.Context, b sqlc.ListBotsForFleetRow) botclient.Health {
	unknown := botclient.Health{Status: botclient.HealthUnknown}
	if b.Status != "active" {
		return unknown
	}
	key := "bot:" + b.ID.String() + ":health"
	if h.Cache != nil {
		if raw, hit, err := h.Cache.Get(ctx, key); err == nil && hit {
			var cached botclient.Health
			if json.Unmarshal(raw, &cached) == nil && cached.Status != "" {
				return cached
			}
		}
	}

	health := h.probeHealth(ctx, b)

	if h.Cache != nil {
		if raw, err := json.Marshal(health); err == nil {
			_ = h.Cache.Set(ctx, key, raw, healthTTL)
		}
	}
	return health
}

// probeHealth makes the live signed /health call (M3 lesson: a failed probe is a
// negative result, we never invent success).
func (h *LifecycleHandler) probeHealth(ctx context.Context, b sqlc.ListBotsForFleetRow) botclient.Health {
	unknown := botclient.Health{Status: botclient.HealthUnknown}
	full, err := h.Store.GetBotByID(ctx, b.ID)
	if err != nil {
		return unknown
	}
	secret, err := h.decryptSecret(full)
	if err != nil {
		return unknown
	}
	resp, err := h.NewClient(full.BaseUrl, full.ID.String(), secret).Health(ctx)
	if err != nil {
		return botclient.ClassifyHealth(0, nil, err)
	}
	return botclient.ClassifyHealth(resp.Status, resp.Body, nil)
}
