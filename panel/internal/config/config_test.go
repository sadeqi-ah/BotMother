package config

import (
	"testing"
	"time"
)

func TestLoad(t *testing.T) {
	tests := []struct {
		name    string
		env     map[string]string
		wantErr bool
		check   func(*testing.T, *Config)
	}{
		{
			name:    "missing all required",
			env:     map[string]string{},
			wantErr: true,
		},
		{
			name: "missing enc key",
			env: map[string]string{
				"DATABASE_URL": "postgres://x",
				"REDIS_URL":    "redis://x",
			},
			wantErr: true,
		},
		{
			name: "full valid",
			env: map[string]string{
				"DATABASE_URL": "postgres://x",
				"REDIS_URL":    "redis://x",
				"ENC_KEY_1":    "key-one",
				"ENC_KEY_2":    "key-two",
				"SESSION_TTL":  "48h",
			},
			wantErr: false,
			check: func(t *testing.T, c *Config) {
				if c.ActiveEncKey != "2" {
					t.Errorf("ActiveEncKey = %q, want 2 (highest)", c.ActiveEncKey)
				}
				if len(c.EncKeys) != 2 {
					t.Errorf("EncKeys len = %d, want 2", len(c.EncKeys))
				}
				if c.SessionTTL != 48*time.Hour {
					t.Errorf("SessionTTL = %v, want 48h", c.SessionTTL)
				}
				if c.HTTPAddr != ":8080" {
					t.Errorf("HTTPAddr = %q, want default :8080", c.HTTPAddr)
				}
			},
		},
		{
			name: "bad session ttl",
			env: map[string]string{
				"DATABASE_URL": "postgres://x",
				"REDIS_URL":    "redis://x",
				"ENC_KEY_1":    "k",
				"SESSION_TTL":  "not-a-duration",
			},
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			// Clear all ENC_KEY_* and relevant vars, then set the case's env.
			for _, k := range []string{
				"DATABASE_URL", "REDIS_URL", "HTTP_ADDR", "SESSION_TTL",
				"ENC_KEY_1", "ENC_KEY_2", "ENC_KEY_3", "COOKIE_SECURE",
			} {
				t.Setenv(k, "")
			}
			for k, v := range tt.env {
				t.Setenv(k, v)
			}

			c, err := Load()
			if (err != nil) != tt.wantErr {
				t.Fatalf("Load() err = %v, wantErr %v", err, tt.wantErr)
			}
			if err == nil && tt.check != nil {
				tt.check(t, c)
			}
		})
	}
}
