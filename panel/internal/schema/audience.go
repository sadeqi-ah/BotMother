package schema

import (
	"encoding/json"
	"strconv"
)

// UserProfile tells the panel where a bot keeps its Telegram users, so hovering
// any user id can show who it is. Paths are read from the resource's declared
// detail response; the row id is the Telegram user id.
type UserProfile struct {
	ResourceID string   `json:"resource_id"`
	Name       string   `json:"name"`
	Username   string   `json:"username"`
	Photo      string   `json:"photo"` // data:image/... string; a Telegram file URL would leak the bot token
	Bio        string   `json:"bio"`
	Fields     []Column `json:"fields"`
}

// OptionsFrom fills a form field's choices from the rows of a declared resource.
type OptionsFrom struct {
	ResourceID string `json:"resource_id"`
	Value      string `json:"value"` // path in the row: what is submitted
	Label      string `json:"label"` // path in the row: what is shown
}

// Audience declares what a bot can filter its users by. The panel builds and
// stores conditions; only the bot evaluates them (I1).
type Audience struct {
	ResourceID string           `json:"resource_id"`
	Param      string           `json:"param"`      // filter (type "audience") that takes the conditions
	CountPath  string           `json:"count_path"` // optional: number of matching users in the list response
	Fields     []AudienceField  `json:"fields"`
	Presets    []AudiencePreset `json:"presets"`
}

type AudienceField struct {
	Field       string       `json:"field"`
	Title       string       `json:"title"`
	Type        string       `json:"type"` // "number" | "enum"
	Options     []string     `json:"options"`
	OptionsFrom *OptionsFrom `json:"x-options-from"`
}

type AudiencePreset struct {
	Title      string     `json:"title"`
	Conditions Conditions `json:"conditions"`
}

// Conditions is the value sent to the bot: every (match "all") or any (match
// "any") rule must hold.
type Conditions struct {
	Match string          `json:"match"`
	Rules []ConditionRule `json:"rules"`
}

type ConditionRule struct {
	Field string          `json:"field"`
	Op    string          `json:"op"`
	Value json.RawMessage `json:"value"`
}

const maxConditionRules = 20

// Problem describes the first structural fault, or "" when the conditions are
// well formed. An empty rule list is a fault: it would mean "everyone".
func (c Conditions) Problem() string {
	if c.Match != "all" && c.Match != "any" {
		return "match must be 'all' or 'any'"
	}
	if len(c.Rules) == 0 || len(c.Rules) > maxConditionRules {
		return "rules must hold 1 to 20 conditions"
	}
	for _, r := range c.Rules {
		if r.Field == "" {
			return "every rule needs a field"
		}
		switch r.Op {
		case "gte", "lte", "eq", "neq":
		default:
			return "op must be one of gte, lte, eq, neq"
		}
		var v any
		if json.Unmarshal(r.Value, &v) != nil {
			return "every rule needs a value"
		}
		switch v.(type) {
		case string, float64:
		default:
			return "value must be a string or a number"
		}
	}
	return ""
}

type issueFunc func(ptr, format string, a ...any)

func validateExtensions(d *Document, errf, warnf issueFunc) {
	byID := make(map[string]*Resource, len(d.Resources))
	hasUserID := false
	for i := range d.Resources {
		byID[d.Resources[i].ID] = &d.Resources[i]
		for _, c := range d.Resources[i].Columns {
			hasUserID = hasUserID || c.Render == "user_id"
		}
	}

	if p := d.UserProfile; p == nil {
		if hasUserID {
			warnf("user_profile", "not declared; Telegram ids will show no profile card")
		}
	} else {
		if res := byID[p.ResourceID]; res == nil {
			errf("user_profile.resource_id", "resource %q is not declared", p.ResourceID)
		} else if res.Detail == nil {
			errf("user_profile.resource_id", "resource %q must declare detail", p.ResourceID)
		}
		for i, f := range p.Fields {
			if f.Path == "" {
				errf("user_profile.fields", "fields[%d].path is required", i)
			}
		}
	}

	checkOptions := func(ptr string, o *OptionsFrom) {
		if byID[o.ResourceID] == nil {
			errf(ptr+".resource_id", "resource %q is not declared", o.ResourceID)
		}
		if o.Value == "" || o.Label == "" {
			errf(ptr, "needs value and label paths")
		}
	}
	checkForm := func(ptr string, raw json.RawMessage) {
		var s struct {
			Properties map[string]struct {
				Format      string       `json:"format"`
				OptionsFrom *OptionsFrom `json:"x-options-from"`
			} `json:"properties"`
		}
		if len(raw) == 0 || json.Unmarshal(raw, &s) != nil {
			return
		}
		for name, p := range s.Properties {
			at := ptr + ".input_schema.properties." + name
			if p.OptionsFrom != nil {
				checkOptions(at+".x-options-from", p.OptionsFrom)
			}
			if p.Format == "audience" && d.Audience == nil {
				errf(at+".format", "'audience' needs a top-level audience declaration")
			}
		}
	}
	for _, res := range d.Resources {
		at := "resources." + res.ID
		if res.Create != nil {
			checkForm(at+".create", res.Create.InputSchema)
		}
		if res.Update != nil {
			checkForm(at+".update", res.Update.InputSchema)
		}
		for _, a := range res.RowActions {
			checkForm(at+".row_actions."+a.ID, a.InputSchema)
		}
		for _, a := range res.BulkActions {
			checkForm(at+".bulk_actions."+a.ID, a.InputSchema)
		}
		for _, f := range res.Filters {
			if f.OptionsFrom != nil {
				checkOptions(at+".filters."+f.Param+".x-options-from", f.OptionsFrom)
			}
		}
		for i, l := range res.Related {
			lp := at + ".related[" + strconv.Itoa(i) + "]"
			if l.Title == "" || l.ValuePath == "" {
				errf(lp, "needs title and value_path")
			}
			target := byID[l.ResourceID]
			if target == nil {
				errf(lp+".resource_id", "resource %q is not declared", l.ResourceID)
				continue
			}
			found := false
			for _, f := range target.Filters {
				found = found || f.Param == l.Param
			}
			if !found {
				errf(lp+".param", "resource %q has no filter %q", l.ResourceID, l.Param)
			}
		}
	}
	for _, a := range d.GlobalActions {
		checkForm("global_actions."+a.ID, a.InputSchema)
	}

	a := d.Audience
	if a == nil {
		return
	}
	if res := byID[a.ResourceID]; res == nil {
		errf("audience.resource_id", "resource %q is not declared", a.ResourceID)
	} else {
		found := false
		for _, f := range res.Filters {
			found = found || (f.Param == a.Param && f.Type == "audience")
		}
		if !found {
			errf("audience.param", "resource %q has no filter %q with type 'audience'", a.ResourceID, a.Param)
		}
	}
	fields := map[string]bool{}
	for i, f := range a.Fields {
		at := "audience.fields[" + strconv.Itoa(i) + "]"
		if f.Field == "" || fields[f.Field] {
			errf(at+".field", "must be non-empty and unique, got %q", f.Field)
		}
		fields[f.Field] = true
		switch f.Type {
		case "number":
		case "enum":
			if (len(f.Options) > 0) == (f.OptionsFrom != nil) {
				errf(at, "an enum needs exactly one of 'options' or 'x-options-from'")
			}
			if f.OptionsFrom != nil {
				checkOptions(at+".x-options-from", f.OptionsFrom)
			}
		default:
			errf(at+".type", "must be 'number' or 'enum', got %q", f.Type)
		}
	}
	if len(a.Fields) == 0 {
		errf("audience.fields", "required")
	}
	for i, p := range a.Presets {
		at := "audience.presets[" + strconv.Itoa(i) + "]"
		if p.Title == "" {
			errf(at+".title", "required")
		}
		if msg := p.Conditions.Problem(); msg != "" {
			errf(at+".conditions", "%s", msg)
		}
		for _, r := range p.Conditions.Rules {
			if !fields[r.Field] {
				errf(at+".conditions", "field %q is not declared", r.Field)
			}
		}
	}
}
