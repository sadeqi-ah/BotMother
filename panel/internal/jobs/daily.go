// Package jobs holds background maintenance run inside the panel process.
package jobs

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// pruneAfterDays drops event partitions strictly older than this many days
// (brief §5: events are retained ~90 days). event_keys is never purged.
const pruneAfterDays = 90

// DailyMaintenance provisions the upcoming month's events partition and prunes
// partitions older than the retention window. It is idempotent: every step uses
// IF EXISTS / IF NOT EXISTS so running twice is a no-op. Partition names follow
// the events_YYYY_MM convention (LOCKED gap #4).
type DailyMaintenance struct {
	Pool   *pgxpool.Pool
	Logger *slog.Logger
}

// RunOnce executes one maintenance pass. Safe to call repeatedly.
func (d *DailyMaintenance) RunOnce(ctx context.Context) error {
	if err := d.ensureNextMonthPartition(ctx); err != nil {
		return fmt.Errorf("ensure next partition: %w", err)
	}
	if err := d.pruneOldPartitions(ctx); err != nil {
		return fmt.Errorf("prune old partitions: %w", err)
	}
	return nil
}

// ensureNextMonthPartition creates the partition for next month if absent. The
// migration seeds the current + next month; this keeps the horizon one month
// ahead so first-of-month ingest never hits a missing partition.
func (d *DailyMaintenance) ensureNextMonthPartition(ctx context.Context) error {
	const q = `
DO $$
DECLARE
    nxt_start date := (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month')::date;
    nxt_end   date := (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '2 month')::date;
BEGIN
    EXECUTE format(
        'CREATE TABLE IF NOT EXISTS events_%s PARTITION OF events FOR VALUES FROM (%L) TO (%L)',
        to_char(nxt_start, 'YYYY_MM'), nxt_start, nxt_end);
END $$;`
	_, err := d.Pool.Exec(ctx, q)
	return err
}

// pruneOldPartitions detaches and drops any events partition whose whole range
// is older than the retention cutoff. It reads pg_class/pg_inherits to find
// child partitions and their bounds so it never drops the current or future
// month.
func (d *DailyMaintenance) pruneOldPartitions(ctx context.Context) error {
	cutoff := time.Now().UTC().AddDate(0, 0, -pruneAfterDays)
	// Each child partition of events; pg_get_expr gives its FOR VALUES clause.
	const listQ = `
SELECT c.relname, pg_get_expr(c.relpartbound, c.oid)
FROM pg_inherits i
JOIN pg_class c ON c.oid = i.inhrelid
JOIN pg_class p ON p.oid = i.inhparent
WHERE p.relname = 'events'`
	rows, err := d.Pool.Query(ctx, listQ)
	if err != nil {
		return err
	}
	type part struct{ name, bound string }
	var parts []part
	for rows.Next() {
		var p part
		if err := rows.Scan(&p.name, &p.bound); err != nil {
			rows.Close()
			return err
		}
		parts = append(parts, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	for _, p := range parts {
		// Bound looks like: FOR VALUES FROM ('2026-08-01') TO ('2026-09-01').
		// The upper bound (TO) is exclusive; a partition is safe to drop only
		// when its upper bound is at or before the cutoff.
		upper, ok := parsePartitionUpper(p.bound)
		if !ok {
			continue // unparseable / DEFAULT partition: leave it alone
		}
		if !upper.After(cutoff) {
			if _, err := d.Pool.Exec(ctx, fmt.Sprintf("DROP TABLE IF EXISTS %s", quoteIdent(p.name))); err != nil {
				return err
			}
			if d.Logger != nil {
				d.Logger.Info("pruned old events partition", "partition", p.name, "upper", upper.Format("2006-01-02"))
			}
		}
	}
	return nil
}

// Start launches a daily ticker that runs RunOnce immediately and then every
// 24h until ctx is cancelled. Errors are logged, not fatal (maintenance retries
// next tick). ponytail: fixed 24h wall-clock ticker, not cron-aligned to a
// specific UTC hour; upgrade to a scheduled time or an external cron if exact
// run-time matters (M6 alerting will need scheduling anyway).
func (d *DailyMaintenance) Start(ctx context.Context) {
	go func() {
		run := func() {
			if err := d.RunOnce(ctx); err != nil && d.Logger != nil {
				d.Logger.Error("daily maintenance failed", "err", err)
			}
		}
		run()
		t := time.NewTicker(24 * time.Hour)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				run()
			}
		}
	}()
}
