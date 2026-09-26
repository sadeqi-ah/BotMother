package jobs

import (
	"testing"
	"time"
)

func TestParsePartitionUpper(t *testing.T) {
	cases := []struct {
		bound string
		want  string // "" => expect ok=false
	}{
		{"FOR VALUES FROM ('2026-08-01') TO ('2026-09-01')", "2026-09-01"},
		{"FOR VALUES FROM ('2026-08-01 00:00:00') TO ('2026-09-01 00:00:00')", "2026-09-01"},
		{"DEFAULT", ""},
		{"garbage", ""},
		{"FOR VALUES FROM ('2026-08-01') TO (", ""},
	}
	for _, c := range cases {
		got, ok := parsePartitionUpper(c.bound)
		if c.want == "" {
			if ok {
				t.Errorf("%q: expected ok=false, got %v", c.bound, got)
			}
			continue
		}
		if !ok {
			t.Errorf("%q: expected ok=true", c.bound)
			continue
		}
		want, _ := time.Parse("2006-01-02", c.want)
		if !got.Equal(want) {
			t.Errorf("%q: got %v, want %v", c.bound, got, want)
		}
	}
}

func TestQuoteIdent(t *testing.T) {
	if got := quoteIdent("events_2026_09"); got != `"events_2026_09"` {
		t.Errorf("quoteIdent = %q", got)
	}
	if got := quoteIdent(`a"b`); got != `"a""b"` {
		t.Errorf("quoteIdent escape = %q", got)
	}
}
