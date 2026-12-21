// Package cache provides a bounded Redis cache client for read-through proxies.
// It implements fail-open semantics for reads (decision L3) while allowing callers
// to distinguish cache hits, misses, and Redis errors.
package cache

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

// Default I/O timeout to prevent slow or down Redis from blocking HTTP requests.
const IOTimeout = 250 * time.Millisecond

// Cacher defines the cache operations used by the admin API proxy.
type Cacher interface {
	Get(ctx context.Context, key string) ([]byte, bool, error)
	Set(ctx context.Context, key string, val []byte, ttl time.Duration) error
	// Generation and BumpGeneration version a bot's cached reads: the
	// generation is part of every resource/detail key, and a successful
	// write bumps it, so reads after a write miss and refetch from the bot.
	Generation(ctx context.Context, botID uuid.UUID) (int64, error)
	BumpGeneration(ctx context.Context, botID uuid.UUID) error
	Close() error
}

// Client wraps a go-redis client with bounded timeouts.
type Client struct {
	rdb    redis.UniversalClient
	logger *slog.Logger
}

// New parses a Redis URL and returns an initialized Client.
func New(redisURL string, logger *slog.Logger) (*Client, error) {
	if logger == nil {
		logger = slog.Default()
	}
	opts, err := redis.ParseURL(redisURL)
	if err != nil {
		return nil, fmt.Errorf("cache: parse redis url: %w", err)
	}
	opts.DialTimeout = IOTimeout
	opts.ReadTimeout = IOTimeout
	opts.WriteTimeout = IOTimeout

	rdb := redis.NewClient(opts)
	return &Client{
		rdb:    rdb,
		logger: logger,
	}, nil
}

// NewFromClient creates a Client wrapping an existing redis.UniversalClient (useful for testing).
func NewFromClient(rdb redis.UniversalClient, logger *slog.Logger) *Client {
	if logger == nil {
		logger = slog.Default()
	}
	return &Client{
		rdb:    rdb,
		logger: logger,
	}
}

// Get fetches the value for key.
// Returns:
//   - (val, true, nil) on cache HIT
//   - (nil, false, nil) on cache MISS (key not found)
//   - (nil, false, err) on Redis error or timeout
func (c *Client) Get(ctx context.Context, key string) ([]byte, bool, error) {
	ctx, cancel := context.WithTimeout(ctx, IOTimeout)
	defer cancel()

	val, err := c.rdb.Get(ctx, key).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, false, nil
		}
		return nil, false, err
	}
	return val, true, nil
}

// Set stores a value with an expiration. Returns error if Redis operation fails.
func (c *Client) Set(ctx context.Context, key string, val []byte, ttl time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, IOTimeout)
	defer cancel()

	return c.rdb.Set(ctx, key, val, ttl).Err()
}

// SetNX sets key (empty value) with ttl only if it does not already exist.
// Returns ok=true when the key was newly created, ok=false when it already
// existed. A non-nil error means Redis was unreachable — callers that need
// replay protection MUST fail closed (reject), never fall open (brief §8).
func (c *Client) SetNX(ctx context.Context, key string, ttl time.Duration) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, IOTimeout)
	defer cancel()

	return c.rdb.SetNX(ctx, key, "1", ttl).Result()
}

// IncrBy atomically adds n to the integer at key and, on first creation, sets
// its ttl. Used for the per-bot daily ingest counter (brief §8). Returns the
// value AFTER the increment. A non-nil error means Redis was unreachable.
func (c *Client) IncrBy(ctx context.Context, key string, n int64, ttl time.Duration) (int64, error) {
	ctx, cancel := context.WithTimeout(ctx, IOTimeout)
	defer cancel()

	v, err := c.rdb.IncrBy(ctx, key, n).Result()
	if err != nil {
		return 0, err
	}
	if v == n {
		// Best-effort TTL on first bump; a missed expire just keeps the key
		// one extra day, harmless for a counter.
		_ = c.rdb.Expire(ctx, key, ttl).Err()
	}
	return v, nil
}

// genTTL outlives every cached read (30 s), so an expired counter restarting
// at 0 can never collide with a still-live key from an earlier generation.
const genTTL = time.Hour

func genKey(botID uuid.UUID) string { return "bot:" + botID.String() + ":gen" }

// Generation returns the bot's current read generation (0 if never bumped).
func (c *Client) Generation(ctx context.Context, botID uuid.UUID) (int64, error) {
	ctx, cancel := context.WithTimeout(ctx, IOTimeout)
	defer cancel()

	n, err := c.rdb.Get(ctx, genKey(botID)).Int64()
	if errors.Is(err, redis.Nil) {
		return 0, nil
	}
	return n, err
}

// BumpGeneration invalidates every cached read of the bot in O(1): old keys
// are never looked up again and expire on their own TTL.
func (c *Client) BumpGeneration(ctx context.Context, botID uuid.UUID) error {
	ctx, cancel := context.WithTimeout(ctx, IOTimeout)
	defer cancel()

	pipe := c.rdb.TxPipeline()
	pipe.Incr(ctx, genKey(botID))
	pipe.Expire(ctx, genKey(botID), genTTL)
	_, err := pipe.Exec(ctx)
	return err
}

// Close closes the underlying Redis client.
func (c *Client) Close() error {
	return c.rdb.Close()
}

// ResourceKey builds the cache key for a resource listing per brief §8:
// bot:{bot_id}:res:{resource}:{hash}
// Material hashed includes schemaHash, the bot's write generation and pathWithQuery so schema reactivations
// or query param differences never cross-contaminate.
func ResourceKey(botID uuid.UUID, resourceID, schemaHash string, gen int64, pathWithQuery string) string {
	h := sha256.New()
	h.Write([]byte(schemaHash))
	fmt.Fprintf(h, ":g%d", gen)
	h.Write([]byte(":"))
	h.Write([]byte(pathWithQuery))
	hash := hex.EncodeToString(h.Sum(nil))[:16]
	return fmt.Sprintf("bot:%s:res:%s:%s", botID.String(), resourceID, hash)
}

// DetailKey builds the cache key for a resource detail per brief §8:
// bot:{bot_id}:res:{resource}:{hash}
// Material hashed includes schemaHash and rowID.
func DetailKey(botID uuid.UUID, resourceID, schemaHash string, gen int64, rowID string) string {
	h := sha256.New()
	h.Write([]byte(schemaHash))
	fmt.Fprintf(h, ":g%d", gen)
	h.Write([]byte(":detail:"))
	h.Write([]byte(rowID))
	hash := hex.EncodeToString(h.Sum(nil))[:16]
	return fmt.Sprintf("bot:%s:res:%s:%s", botID.String(), resourceID, hash)
}
