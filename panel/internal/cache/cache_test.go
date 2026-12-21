package cache

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestKeys(t *testing.T) {
	botID := uuid.MustParse("00000000-0000-0000-0000-000000000001")
	k1 := ResourceKey(botID, "downloads", "hash1", 0, "/panel/v1/jobs?limit=50")
	k2 := ResourceKey(botID, "downloads", "hash1", 0, "/panel/v1/jobs?limit=50")
	k3 := ResourceKey(botID, "downloads", "hash2", 0, "/panel/v1/jobs?limit=50")
	k4 := ResourceKey(botID, "downloads", "hash1", 0, "/panel/v1/jobs?limit=50&status=done")

	if k1 != k2 {
		t.Fatalf("expected identical keys for identical inputs, got %s and %s", k1, k2)
	}
	if k1 == k3 {
		t.Fatalf("different schema hash must produce different key: %s vs %s", k1, k3)
	}
	if k1 == k4 {
		t.Fatalf("different query params must produce different key: %s vs %s", k1, k4)
	}

	d1 := DetailKey(botID, "downloads", "hash1", 0, "job_1001")
	d2 := DetailKey(botID, "downloads", "hash1", 0, "job_1002")
	if d1 == d2 {
		t.Fatalf("different row IDs must produce different keys: %s vs %s", d1, d2)
	}
}

func TestClient_DownRedis(t *testing.T) {
	// Point to an invalid port to simulate Redis down.
	c, err := New("redis://127.0.0.1:19999/0", nil)
	if err != nil {
		t.Fatalf("unexpected new error: %v", err)
	}
	defer c.Close()

	ctx := context.Background()
	val, hit, err := c.Get(ctx, "test-key")
	if err == nil {
		t.Fatalf("expected error on down redis, got hit=%v, val=%v", hit, val)
	}
	if hit {
		t.Fatalf("expected hit=false on down redis")
	}

	err = c.Set(ctx, "test-key", []byte("val"), time.Second)
	if err == nil {
		t.Fatalf("expected error on set to down redis")
	}
}

// verify Cacher interface is satisfied by *Client
var _ Cacher = (*Client)(nil)
