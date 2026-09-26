package jobs

import (
	"strings"
	"time"
)

// parsePartitionUpper extracts the exclusive upper bound date from a range
// partition's bound expression, e.g.
//
//	FOR VALUES FROM ('2026-08-01') TO ('2026-09-01')
//
// returns the parsed 2026-09-01. ok=false for DEFAULT or unparseable bounds.
func parsePartitionUpper(bound string) (time.Time, bool) {
	i := strings.LastIndex(bound, " TO ")
	if i < 0 {
		return time.Time{}, false
	}
	rest := bound[i+len(" TO "):]
	// rest is like: ('2026-09-01')  — pull the first quoted token.
	start := strings.IndexByte(rest, '\'')
	if start < 0 {
		return time.Time{}, false
	}
	end := strings.IndexByte(rest[start+1:], '\'')
	if end < 0 {
		return time.Time{}, false
	}
	lit := rest[start+1 : start+1+end]
	// Partition bounds are stored as full timestamps; accept both forms.
	for _, layout := range []string{"2006-01-02", "2006-01-02 15:04:05"} {
		if t, err := time.Parse(layout, lit); err == nil {
			return t.UTC(), true
		}
	}
	return time.Time{}, false
}

// quoteIdent double-quotes a Postgres identifier for safe interpolation. Our
// partition names are machine-generated (events_YYYY_MM), so this is defence in
// depth rather than untrusted input.
func quoteIdent(name string) string {
	return `"` + strings.ReplaceAll(name, `"`, `""`) + `"`
}
