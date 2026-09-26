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

// WithTx runs fn inside a single transaction, giving it a *sqlc.Queries bound
// to the tx. The tx commits when fn returns nil and rolls back otherwise
// (brief §5: a batch is all-or-nothing).
func (s *Store) WithTx(ctx context.Context, fn func(q *sqlc.Queries) error) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("store: begin tx: %w", err)
	}
	defer tx.Rollback(ctx) // no-op after a successful commit
	if err := fn(s.Q.WithTx(tx)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
