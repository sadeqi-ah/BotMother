// Package schema holds the schema-document types and STRUCTURAL validation
// (brief §6). Validation never interprets domain meaning (invariant I1): it
// checks shapes, required fields, enums, and closed vocabularies only.
package schema

import "encoding/json"

// Document is the parsed schema document (schema_version 2).
type Document struct {
	SchemaVersion  int             `json:"schema_version"`
	BotID          string          `json:"bot_id"`
	Name           string          `json:"name"`
	Version        string          `json:"version"`
	BaseURL        string          `json:"base_url"`
	UpdateDelivery string          `json:"update_delivery"`
	ConfigDelivery string          `json:"config_delivery"`
	Resources      []Resource      `json:"resources"`
	GlobalActions  []Action        `json:"global_actions"`
	Dashboard      []DashboardCard `json:"dashboard"`
	Charts         []Chart         `json:"charts"`
	SettingsSchema json.RawMessage `json:"settings_schema"`
	EnvSchema      json.RawMessage `json:"env_schema"`
	Events         []EventDecl     `json:"events"`
	UserProfile    *UserProfile    `json:"user_profile"`
	Audience       *Audience       `json:"audience"`
	Chat           *Chat           `json:"chat"`
	OpenAPIURL     string          `json:"openapi_url"`
}

type Resource struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Icon        string    `json:"icon"` // optional Hugeicons export name (e.g. "UserMultiple02Icon"); panel resolves, unknown/empty → default
	Role        string    `json:"role"`
	Request     Request   `json:"request"`
	RowsPath    string    `json:"rows_path"`
	RowIDPath   string    `json:"row_id_path"`
	Columns     []Column  `json:"columns"`
	Filters     []Filter  `json:"filters"`
	Detail      *Detail   `json:"detail"`
	RowActions  []Action  `json:"row_actions"`
	BulkActions []Action  `json:"bulk_actions"`
	Related     []Related `json:"related"`
	Create      *Write    `json:"create"`
	Update      *Write    `json:"update"`
}

type Request struct {
	Method       string `json:"method"`
	Path         string `json:"path"`
	Pagination   string `json:"pagination"`
	DefaultLimit int    `json:"default_limit"`
}

type Column struct {
	Path   string `json:"path"`
	Title  string `json:"title"`
	Render string `json:"render"`
}

type Filter struct {
	Param       string       `json:"param"`
	Title       string       `json:"title"`
	Options     []string     `json:"options"`
	Type        string       `json:"type"`
	OptionsFrom *OptionsFrom `json:"x-options-from"` // with type "select"
}

type Detail struct {
	Method string `json:"method"`
	Path   string `json:"path"`
}

type Action struct {
	ID          string          `json:"id"`
	Title       string          `json:"title"`
	Method      string          `json:"method"`
	Path        string          `json:"path"`
	Confirm     bool            `json:"confirm"`
	IDsParam    string          `json:"ids_param"` // bulk actions: body key that receives the picked row ids
	InputSchema json.RawMessage `json:"input_schema"`
}

type Write struct {
	Method      string          `json:"method"`
	Path        string          `json:"path"`
	Label       string          `json:"label"`
	InputSchema json.RawMessage `json:"input_schema"`
	// InputSchemaPath points into the row at a JSON Schema of its own, for
	// resources whose rows do not share one set of fields.
	InputSchemaPath string `json:"input_schema_path"`
}

type DashboardCard struct {
	Title      string `json:"title"`
	Source     string `json:"source"`
	EventType  string `json:"event_type"`
	WindowDays int    `json:"window_days"`
	ResourceID string `json:"resource_id"`
	FieldPath  string `json:"field_path"`
	Render     string `json:"render"`
}

// Related is a link from a row to another resource, filtered by a row value.
type Related struct {
	Title      string `json:"title"`
	ResourceID string `json:"resource_id"`
	Param      string `json:"param"`
	ValuePath  string `json:"value_path"`
}

// Chart is an overview chart whose points the bot computes (I1).
type Chart struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Path   string `json:"path"`
	Kind   string `json:"kind"` // "daily" | "category"
	Render string `json:"render"`
}

// Chat declares that the bot serves the fixed chat endpoints (docs/07) under
// Path.
type Chat struct {
	Path  string `json:"path"`
	Title string `json:"title"`
}

type EventDecl struct {
	Type  string `json:"type"`
	Title string `json:"title"`
}

// Parse unmarshals raw JSON into a Document. A parse error is returned as a
// single validation error so callers get a uniform shape.
func Parse(raw []byte) (*Document, error) {
	var d Document
	if err := json.Unmarshal(raw, &d); err != nil {
		return nil, err
	}
	return &d, nil
}
