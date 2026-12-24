package schema

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// loadFakebotSchema reads the committed fakebot schema — the canonical valid
// document (also the brief's full example).
func loadFakebotSchema(t *testing.T) []byte {
	t.Helper()
	p := filepath.Join("..", "..", "..", "fakebot", "internal", "server", "schema.json")
	data, err := os.ReadFile(p)
	if err != nil {
		t.Fatalf("read fakebot schema: %v", err)
	}
	return data
}

func TestValidFakebotSchema(t *testing.T) {
	d, err := Parse(loadFakebotSchema(t))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	r := Validate(d)
	if !r.OK() {
		t.Fatalf("expected valid, got errors: %+v", r.Errors)
	}
}

// hasError reports whether any error pointer contains the substring.
func hasError(r Result, ptrSubstr string) bool {
	for _, e := range r.Errors {
		if strings.Contains(e.Pointer, ptrSubstr) {
			return true
		}
	}
	return false
}

func TestValidationRules(t *testing.T) {
	base := func() *Document {
		d, _ := Parse(loadFakebotSchema(t))
		return d
	}

	tests := []struct {
		name    string
		mutate  func(*Document)
		wantPtr string
	}{
		{"wrong schema_version", func(d *Document) { d.SchemaVersion = 1 }, "schema_version"},
		{"missing bot_id", func(d *Document) { d.BotID = "" }, "bot_id"},
		{"missing name", func(d *Document) { d.Name = "" }, "name"},
		{"dead update_delivery", func(d *Document) { d.UpdateDelivery = "hybrid" }, "update_delivery"},
		{"dead config_delivery", func(d *Document) { d.ConfigDelivery = "push" }, "config_delivery"},
		{"non-urlsafe resource id", func(d *Document) { d.Resources[0].ID = "Bad ID!" }, "resources[0].id"},
		{"duplicate resource id", func(d *Document) { d.Resources[1].ID = d.Resources[0].ID }, "resources[1].id"},
		{"path without slash", func(d *Document) { d.Resources[0].Request.Path = "no-slash" }, "resources[0].request.path"},
		{"non-GET method", func(d *Document) { d.Resources[0].Request.Method = "POST" }, "resources[0].request.method"},
		{"bad pagination", func(d *Document) { d.Resources[0].Request.Pagination = "offset" }, "resources[0].request.pagination"},
		{"empty rows_path", func(d *Document) { d.Resources[0].RowsPath = "" }, "resources[0].rows_path"},
		{"filter both options+type", func(d *Document) { d.Resources[0].Filters[0].Type = "string" }, "resources[0].filters[0]"},
		{"action non-POST", func(d *Document) { d.Resources[0].RowActions[0].Method = "GET" }, "row_actions[0].method"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			d := base()
			tt.mutate(d)
			r := Validate(d)
			if !hasError(r, tt.wantPtr) {
				t.Errorf("expected error at %q, got errors: %+v", tt.wantPtr, r.Errors)
			}
		})
	}
}

func TestUnknownRenderIsWarning(t *testing.T) {
	d, _ := Parse(loadFakebotSchema(t))
	d.Resources[0].Columns[0].Render = "sparkline"
	r := Validate(d)
	if !r.OK() {
		t.Errorf("unknown render must NOT be an error, got: %+v", r.Errors)
	}
	var found bool
	for _, w := range r.Warnings {
		if strings.Contains(w.Pointer, "columns[0].render") {
			found = true
		}
	}
	if !found {
		t.Error("expected a warning for the unknown renderer")
	}
}

func TestDashboardCardShapes(t *testing.T) {
	d, _ := Parse(loadFakebotSchema(t))
	d.Dashboard = append(d.Dashboard, DashboardCard{Title: "Bad", Source: "mystery"})
	r := Validate(d)
	if !hasError(r, "dashboard[") {
		t.Errorf("expected dashboard shape error, got: %+v", r.Errors)
	}
}

// TestValidShopbotSchema checks the M7 shop bot's schema — a second, unrelated
// domain — against the same structural validator, with no warnings either:
// the panel must accept it without knowing anything about shops (I10).
func TestValidShopbotSchema(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "shopbot", "internal", "shop", "schema.json"))
	if err != nil {
		t.Fatalf("read shopbot schema: %v", err)
	}
	// The committed file leaves bot_id out; botsdk fills in the id the panel
	// issued when it serves /schema.
	data = bytes.Replace(data, []byte(`"schema_version": 2,`), []byte(`"schema_version": 2, "bot_id": "bot_shop",`), 1)
	d, err := Parse(data)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	r := Validate(d)
	if !r.OK() || len(r.Warnings) > 0 {
		t.Fatalf("errors: %+v warnings: %+v", r.Errors, r.Warnings)
	}
}

func TestChatPath(t *testing.T) {
	for path, ok := range map[string]bool{
		"/v1/chat": true, "": false, "v1/chat": false, "/v1/chat/": false, "/v1/{id}/chat": false, "/v1/chat?x=1": false,
	} {
		found := false
		for _, e := range Validate(&Document{Chat: &Chat{Path: path}}).Errors {
			found = found || e.Pointer == "chat.path"
		}
		if found == ok {
			t.Errorf("%q: error=%v", path, found)
		}
	}
}
