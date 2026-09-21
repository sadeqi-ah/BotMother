// Package store wires the pgx connection pool to the sqlc-generated queries and
// hosts tenant-scoped repository helpers. No ad-hoc SQL lives outside this
// package (brief §5 isolation rule).
package store

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// Store owns the pool and the generated Queries.
type Store struct {
	Pool *pgxpool.Pool
	Q    *sqlc.Queries
}

// Open connects to Postgres and pings once.
func Open(ctx context.Context, databaseURL string) (*Store, error) {
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return nil, fmt.Errorf("pgxpool new: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("pgxpool ping: %w", err)
	}
	return &Store{Pool: pool, Q: sqlc.New(pool)}, nil
}

// Close releases the pool.
func (s *Store) Close() { s.Pool.Close() }
