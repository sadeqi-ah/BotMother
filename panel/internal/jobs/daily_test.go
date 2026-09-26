package jobs

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// testDSN returns the DB connection string for the integration test, or skips
// when TEST_DATABASE_URL is unset (so `go test ./...` stays hermetic on CI
// machines without the dev DB).
func testDSN(t *testing.T) string {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping live-DB maintenance test")
	}
	return dsn
}

// TestDailyMaintenanceIdempotent runs the maintenance pass twice against the
// live dev DB (skipped when TEST_DATABASE_URL is unset) and asserts next
// month's partition exists and running twice is a no-op.
func TestDailyMaintenanceIdempotent(t *testing.T) {
	dsn := testDSN(t)
	pool, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer pool.Close()

	d := &DailyMaintenance{Pool: pool}
	ctx := context.Background()

	if err := d.RunOnce(ctx); err != nil {
		t.Fatalf("first run: %v", err)
	}
	before := partitionNames(t, pool)

	if err := d.RunOnce(ctx); err != nil {
		t.Fatalf("second run: %v", err)
	}
	after := partitionNames(t, pool)

	if len(before) != len(after) {
		t.Fatalf("partition count changed across idempotent runs: %v -> %v", before, after)
	}
	// Next month's partition must be present after maintenance.
	var count int
	err = pool.QueryRow(ctx, `
SELECT count(*) FROM pg_inherits i
JOIN pg_class c ON c.oid=i.inhrelid
JOIN pg_class p ON p.oid=i.inhparent
WHERE p.relname='events'
  AND c.relname = 'events_' || to_char((date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month'), 'YYYY_MM')`).
		Scan(&count)
	if err != nil {
		t.Fatalf("count next partition: %v", err)
	}
	if count != 1 {
		t.Fatalf("next month partition missing (count=%d)", count)
	}
}

func partitionNames(t *testing.T, pool *pgxpool.Pool) []string {
	t.Helper()
	rows, err := pool.Query(context.Background(), `
SELECT c.relname FROM pg_inherits i
JOIN pg_class c ON c.oid=i.inhrelid
JOIN pg_class p ON p.oid=i.inhparent
WHERE p.relname='events' ORDER BY c.relname`)
	if err != nil {
		t.Fatalf("list partitions: %v", err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			t.Fatal(err)
		}
		out = append(out, n)
	}
	return out
}
