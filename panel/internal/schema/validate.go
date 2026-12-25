package schema

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

// Issue is a single validation finding at a JSON-pointer-ish path.
type Issue struct {
	Pointer string `json:"pointer"`
	Message string `json:"message"`
}

// Result carries structural errors (block activation) and warnings (allowed,
// surfaced in the onboarding report — e.g. unknown renderers, §9).
type Result struct {
	Errors   []Issue `json:"errors"`
	Warnings []Issue `json:"warnings"`
}

// OK reports whether the document is activatable (no errors).
func (r Result) OK() bool { return len(r.Errors) == 0 }

var (
	idRe         = regexp.MustCompile(`^[a-z0-9_-]+$`)
	knownRenders = map[string]bool{
		"text": true, "badge": true, "percent": true, "bytes": true,
		"duration_ms": true, "datetime": true, "relative_time": true,
		"money": true, "bool": true, "user_id": true, "link": true,
	}
	allowedSchemaSource = map[string]bool{
		"remote": true, "local": true, "remote_with_override": true,
	}
)

// Validate runs structural validation only (invariant I1). It never inspects
// row data or domain meaning.
func Validate(d *Document) Result {
	var r Result
	errf := func(ptr, format string, a ...any) {
		r.Errors = append(r.Errors, Issue{Pointer: ptr, Message: fmt.Sprintf(format, a...)})
	}
	warnf := func(ptr, format string, a ...any) {
		r.Warnings = append(r.Warnings, Issue{Pointer: ptr, Message: fmt.Sprintf(format, a...)})
	}

	if d.SchemaVersion != 2 {
		errf("schema_version", "must be 2, got %d", d.SchemaVersion)
	}
	if d.BotID == "" {
		errf("bot_id", "required")
	}
	if d.Name == "" {
		errf("name", "required")
	}
	if strings.TrimSpace(d.BaseURL) == "" {
		errf("base_url", "required")
	}

	// Dead-value rejection (decision L13): unsupported modes must not linger.
	if d.UpdateDelivery != "direct" {
		errf("update_delivery", "MVP supports only 'direct', got %q", d.UpdateDelivery)
	}
	if d.ConfigDelivery != "pull" {
		errf("config_delivery", "MVP supports only 'pull', got %q", d.ConfigDelivery)
	}

	seen := map[string]bool{}
	for i, res := range d.Resources {
		base := fmt.Sprintf("resources[%d]", i)
		if res.ID == "" || !idRe.MatchString(res.ID) {
			errf(base+".id", "must be non-empty and url-safe ([a-z0-9_-]+), got %q", res.ID)
		}
		if seen[res.ID] {
			errf(base+".id", "duplicate resource id %q", res.ID)
		}
		seen[res.ID] = true

		validatePath(errf, base+".request.path", res.Request.Path)
		if res.Request.Method != "GET" {
			errf(base+".request.method", "must be GET, got %q", res.Request.Method)
		}
		if res.Request.Pagination != "cursor" && res.Request.Pagination != "none" {
			errf(base+".request.pagination", "must be 'cursor' or 'none', got %q", res.Request.Pagination)
		}
		if res.RowsPath == "" {
			errf(base+".rows_path", "required")
		}

		for j, c := range res.Columns {
			cp := fmt.Sprintf("%s.columns[%d]", base, j)
			if c.Path == "" {
				errf(cp+".path", "required")
			}
			if !knownRenders[c.Render] {
				warnf(cp+".render", "unknown renderer %q; falling back to text", c.Render)
			}
		}

		for j, f := range res.Filters {
			fp := fmt.Sprintf("%s.filters[%d]", base, j)
			hasOptions := len(f.Options) > 0
			hasType := f.Type != ""
			if hasOptions == hasType { // both or neither
				errf(fp, "must have exactly one of 'options' or 'type'")
			}
			if (f.Type == "select") != (f.OptionsFrom != nil) {
				errf(fp, "'x-options-from' and type 'select' go together")
			}
		}

		if res.Detail != nil {
			validatePath(errf, base+".detail.path", res.Detail.Path)
		}
		validateWrite(errf, base+".create", res.Create)
		validateWrite(errf, base+".update", res.Update)
		for j, a := range res.RowActions {
			validateAction(errf, fmt.Sprintf("%s.row_actions[%d]", base, j), a)
		}
		for j, a := range res.BulkActions {
			ap := fmt.Sprintf("%s.bulk_actions[%d]", base, j)
			validateAction(errf, ap, a)
			if a.IDsParam == "" {
				errf(ap+".ids_param", "required")
			}
			if strings.Contains(a.Path, "{id}") {
				errf(ap+".path", "must not contain {id}")
			}
		}
	}

	for i, a := range d.GlobalActions {
		validateAction(errf, fmt.Sprintf("global_actions[%d]", i), a)
	}

	for i, card := range d.Dashboard {
		cp := fmt.Sprintf("dashboard[%d]", i)
		switch card.Source {
		case "events":
			if card.EventType == "" || card.WindowDays <= 0 {
				errf(cp, "events card needs event_type and window_days > 0")
			}
		case "resource":
			if card.ResourceID == "" || card.FieldPath == "" {
				errf(cp, "resource card needs resource_id and field_path")
			}
		default:
			errf(cp+".source", "must be 'events' or 'resource', got %q", card.Source)
		}
	}

	chartIDs := map[string]bool{}
	for i, c := range d.Charts {
		cp := fmt.Sprintf("charts[%d]", i)
		if !idRe.MatchString(c.ID) || chartIDs[c.ID] {
			errf(cp+".id", "must be unique and url-safe ([a-z0-9_-]+), got %q", c.ID)
		}
		chartIDs[c.ID] = true
		validatePath(errf, cp+".path", c.Path)
		if c.Kind != "daily" && c.Kind != "category" {
			errf(cp+".kind", "must be 'daily' or 'category', got %q", c.Kind)
		}
	}

	if d.Chat != nil {
		validatePath(errf, "chat.path", d.Chat.Path)
		if strings.ContainsAny(d.Chat.Path, "{}?#") || strings.HasSuffix(d.Chat.Path, "/") {
			errf("chat.path", "must be a plain path without placeholder, query or trailing slash")
		}
	}

	validateExtensions(d, errf, warnf)
	return r
}

func validatePath(errf func(string, string, ...any), ptr, path string) {
	if path == "" {
		errf(ptr, "required")
		return
	}
	if !strings.HasPrefix(path, "/") {
		errf(ptr, "must start with '/', got %q", path)
	}
}

func validateAction(errf func(string, string, ...any), ptr string, a Action) {
	if a.ID == "" {
		errf(ptr+".id", "required")
	}
	if a.Method != "POST" {
		errf(ptr+".method", "must be POST, got %q", a.Method)
	}
	validatePath(errf, ptr+".path", a.Path)
	validateInputSchema(errf, ptr+".input_schema", a.InputSchema)
}

func validateWrite(errf func(string, string, ...any), ptr string, w *Write) {
	if w == nil {
		return
	}
	validatePath(errf, ptr+".path", w.Path)
	if w.Method == "" {
		errf(ptr+".method", "required")
	}
	if len(w.InputSchema) > 0 && w.InputSchemaPath != "" {
		errf(ptr, "must not have both 'input_schema' and 'input_schema_path'")
	}
	validateInputSchema(errf, ptr+".input_schema", w.InputSchema)
}

// validateInputSchema checks the input_schema is a JSON-Schema object of type
// "object". It does not fully validate JSON Schema — structural only.
func validateInputSchema(errf func(string, string, ...any), ptr string, raw json.RawMessage) {
	if len(raw) == 0 || string(raw) == "null" {
		return // optional
	}
	var obj map[string]any
	if err := json.Unmarshal(raw, &obj); err != nil {
		errf(ptr, "must be a JSON object")
		return
	}
	if t, _ := obj["type"].(string); t != "object" {
		errf(ptr+".type", "must be 'object', got %q", t)
	}
}
