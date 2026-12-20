package admin

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// TestAuditActionsAllowedByMigration guards a silent-failure mode: audit
// helpers are best-effort and swallow insert errors, so an action missing from
// the audit_logs CHECK whitelist would simply never be recorded. Every action
// string passed to an audit helper in this package must appear in the latest
// migration that defines audit_logs_action_check.
func TestAuditActionsAllowedByMigration(t *testing.T) {
	allowed := latestAuditWhitelist(t)

	used := map[string]bool{}
	call := regexp.MustCompile(`\.audit\(.*?"([a-z_]+\.[a-z_]+|dry_run)"`)
	files, _ := filepath.Glob("*.go")
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range call.FindAllStringSubmatch(string(src), -1) {
			used[m[1]] = true
		}
	}
	if len(used) == 0 {
		t.Fatal("found no audit calls — regexp out of date?")
	}
	var missing []string
	for a := range used {
		if !allowed[a] {
			missing = append(missing, a)
		}
	}
	sort.Strings(missing)
	if len(missing) > 0 {
		t.Fatalf("audit actions not in audit_logs_action_check: %v — add a migration", missing)
	}
}

func latestAuditWhitelist(t *testing.T) map[string]bool {
	t.Helper()
	files, _ := filepath.Glob("../../../../migrations/*.sql")
	sort.Strings(files)
	var body string
	for _, f := range files {
		src, _ := os.ReadFile(f)
		up := strings.SplitN(string(src), "+goose Down", 2)[0]
		if i := strings.LastIndex(up, "audit_logs_action_check"); i >= 0 {
			body = up[i:]
		} else if strings.Contains(up, "action in (") || strings.Contains(up, "action IN (") {
			if j := strings.Index(up, "audit_logs"); j >= 0 && strings.Contains(up[j:], "CHECK") {
				body = up[j:]
			}
		}
	}
	if body == "" {
		t.Fatal("no audit_logs action CHECK found in migrations")
	}
	end := strings.Index(body, ";")
	allowed := map[string]bool{}
	for _, m := range regexp.MustCompile(`'([a-z_.]+)'`).FindAllStringSubmatch(body[:end], -1) {
		allowed[m[1]] = true
	}
	return allowed
}
