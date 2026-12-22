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
		"profile unknown resource":  {func(d *Document) { d.UserProfile.ResourceID = "nope" }, "user_profile.resource_id"},
		"profile without detail":    {func(d *Document) { d.UserProfile.ResourceID = d.Resources[1].ID }, "user_profile.resource_id"},
		"audience filter missing":   {func(d *Document) { d.Audience.Param = "q" }, "audience.param"},
		"audience without fields":   {func(d *Document) { d.Audience.Fields = nil }, "audience.fields"},
		"enum without options":      {func(d *Document) { d.Audience.Fields[1].OptionsFrom = nil }, "audience.fields[1]"},
		"options unknown resource":  {func(d *Document) { d.Audience.Fields[1].OptionsFrom.ResourceID = "x" }, "x-options-from"},
		"preset undeclared field":   {func(d *Document) { d.Audience.Presets[0].Conditions.Rules[0].Field = "x" }, "audience.presets[0]"},
		"preset matching everyone":  {func(d *Document) { d.Audience.Presets[0].Conditions.Rules = nil }, "audience.presets[0]"},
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
