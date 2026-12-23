package schema

import (
	"encoding/json"
	"testing"
)

func extended(t *testing.T) *Document {
	t.Helper()
	d, err := Parse(loadFakebotSchema(t))
	if err != nil {
		t.Fatal(err)
	}
	d.Resources[0].Filters = append(d.Resources[0].Filters, Filter{Param: "who", Title: "Who", Type: "audience"})
	d.UserProfile = &UserProfile{ResourceID: d.Resources[0].ID, Name: "name"}
	d.Audience = &Audience{
		ResourceID: d.Resources[0].ID, Param: "who",
		Fields: []AudienceField{
			{Field: "age", Title: "Age", Type: "number"},
			{Field: "plan", Title: "Plan", Type: "enum", OptionsFrom: &OptionsFrom{ResourceID: d.Resources[1].ID, Value: "sku", Label: "title"}},
		},
		Presets: []AudiencePreset{{Title: "Adults", Conditions: Conditions{
			Match: "all", Rules: []ConditionRule{{Field: "age", Op: "gte", Value: json.RawMessage("18")}},
		}}},
	}
	opts := &OptionsFrom{ResourceID: d.Resources[1].ID, Value: "sku", Label: "title"}
	d.Resources[0].Filters = append(d.Resources[0].Filters,
		Filter{Param: "from", Title: "From", Type: "date"},
		Filter{Param: "plan", Title: "Plan", Type: "select", OptionsFrom: opts})
	d.Resources[0].BulkActions = []Action{{ID: "msg", Title: "Message", Method: "POST", Path: "/v1/msg", IDsParam: "ids"}}
	d.Resources[1].Related = []Related{{Title: "Jobs", ResourceID: d.Resources[0].ID, Param: "plan", ValuePath: "sku"}}
	d.Charts = []Chart{{ID: "sales", Title: "Sales", Path: "/v1/sales", Kind: "daily"}}
	d.GlobalActions[0].InputSchema = json.RawMessage(`{"type":"object","properties":{"to":{"type":"object","format":"audience"}}}`)
	return d
}

func TestExtensionsValid(t *testing.T) {
	r := Validate(extended(t))
	if !r.OK() || len(r.Warnings) > 0 {
		t.Fatalf("errors %+v warnings %+v", r.Errors, r.Warnings)
	}
}

func TestMissingUserProfileIsOnlyAWarning(t *testing.T) {
	d := extended(t)
	d.UserProfile = nil
	if r := Validate(d); !r.OK() || len(r.Warnings) != 1 || r.Warnings[0].Pointer != "user_profile" {
		t.Fatalf("errors %+v warnings %+v", r.Errors, r.Warnings)
	}
}

func TestExtensionErrors(t *testing.T) {
	for name, tc := range map[string]struct {
		mutate func(*Document)
		want   string
	}{
		"profile unknown resource":     {func(d *Document) { d.UserProfile.ResourceID = "nope" }, "user_profile.resource_id"},
		"profile without detail":       {func(d *Document) { d.UserProfile.ResourceID = d.Resources[1].ID }, "user_profile.resource_id"},
		"audience filter missing":      {func(d *Document) { d.Audience.Param = "q" }, "audience.param"},
		"audience without fields":      {func(d *Document) { d.Audience.Fields = nil }, "audience.fields"},
		"enum without options":         {func(d *Document) { d.Audience.Fields[1].OptionsFrom = nil }, "audience.fields[1]"},
		"options unknown resource":     {func(d *Document) { d.Audience.Fields[1].OptionsFrom.ResourceID = "x" }, "x-options-from"},
		"preset undeclared field":      {func(d *Document) { d.Audience.Presets[0].Conditions.Rules[0].Field = "x" }, "audience.presets[0]"},
		"preset matching everyone":     {func(d *Document) { d.Audience.Presets[0].Conditions.Rules = nil }, "audience.presets[0]"},
		"select without options":       {func(d *Document) { lastFilter(d).OptionsFrom = nil }, "filters"},
		"options without select":       {func(d *Document) { lastFilter(d).Type = "string" }, "filters"},
		"select from unknown resource": {func(d *Document) { lastFilter(d).OptionsFrom.ResourceID = "x" }, "x-options-from"},
		"bulk without ids_param":       {func(d *Document) { d.Resources[0].BulkActions[0].IDsParam = "" }, "bulk_actions[0].ids_param"},
		"bulk path with id":            {func(d *Document) { d.Resources[0].BulkActions[0].Path = "/v1/{id}" }, "bulk_actions[0].path"},
		"related unknown resource":     {func(d *Document) { d.Resources[1].Related[0].ResourceID = "x" }, "related[0].resource_id"},
		"related unknown filter":       {func(d *Document) { d.Resources[1].Related[0].Param = "x" }, "related[0].param"},
		"related without value":        {func(d *Document) { d.Resources[1].Related[0].ValuePath = "" }, "related[0]"},
		"two update forms": {func(d *Document) {
			d.Resources[1].Update.InputSchema = json.RawMessage(`{"type":"object"}`)
			d.Resources[1].Update.InputSchemaPath = "form"
		}, "resources[1].update"},
		"chart kind":                {func(d *Document) { d.Charts[0].Kind = "pie" }, "charts[0].kind"},
		"chart repeated id":         {func(d *Document) { d.Charts = append(d.Charts, d.Charts[0]) }, "charts[1].id"},
		"audience form, no section": {func(d *Document) { d.Audience = nil }, "properties.to.format"},
		"form options unknown resource": {func(d *Document) {
			d.GlobalActions[0].InputSchema = json.RawMessage(`{"type":"object","properties":{"a":{"type":"array","x-options-from":{"resource_id":"x","value":"id","label":"n"}}}}`)
		}, "properties.a.x-options-from"},
	} {
		t.Run(name, func(t *testing.T) {
			d := extended(t)
			tc.mutate(d)
			if r := Validate(d); !hasError(r, tc.want) {
				t.Errorf("want error at %q, got %+v", tc.want, r.Errors)
			}
		})
	}
}

func lastFilter(d *Document) *Filter {
	fs := d.Resources[0].Filters
	return &fs[len(fs)-1]
}
