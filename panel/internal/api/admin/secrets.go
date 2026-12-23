package admin

import (
	"encoding/json"
	"sort"

	"github.com/sadeqi-ah/botmother/panel/internal/schema"
)

// redactedMarker replaces a secret value in an audit record: the entry still
// shows that the field was set, never what it was set to.
const redactedMarker = "[redacted]"

// secretFieldNames returns the top-level property names an object JSON Schema
// marks "format":"secret". A malformed or absent schema has none.
// (ponytail: flat secret fields only, same as stripSecretFields.)
func secretFieldNames(objSchema json.RawMessage) []string {
	if len(objSchema) == 0 {
		return nil
	}
	var sch struct {
		Properties map[string]struct {
			Format string `json:"format"`
		} `json:"properties"`
	}
	if json.Unmarshal(objSchema, &sch) != nil {
		return nil
	}
	var out []string
	for name, p := range sch.Properties {
		if p.Format == "secret" {
			out = append(out, name)
		}
	}
	sort.Strings(out)
	return out
}

// redactSecrets returns body with every secret field of objSchema that holds a
// non-null value replaced by redactedMarker, for audit storage. Fail-closed
// where it matters: a body that isn't a JSON object can't be inspected, so
// when the schema declares any secret it is replaced wholesale rather than
// stored as-is.
func redactSecrets(body []byte, objSchema json.RawMessage) json.RawMessage {
	names := secretFieldNames(objSchema)
	if len(names) == 0 || len(body) == 0 {
		return body
	}
	var obj map[string]json.RawMessage
	if json.Unmarshal(body, &obj) != nil {
		b, _ := json.Marshal(redactedMarker)
		return b
	}
	changed := false
	for _, n := range names {
		if v, ok := obj[n]; ok && string(v) != "null" {
			obj[n], _ = json.Marshal(redactedMarker)
			changed = true
		}
	}
	if !changed {
		return body
	}
	out, err := json.Marshal(obj)
	if err != nil {
		b, _ := json.Marshal(redactedMarker)
		return b
	}
	return out
}

// auditedUpdate is the audit copy of an update body. When each row brings its
// own form (input_schema_path) the panel never sees which fields are secret, so
// only the field names are kept.
func auditedUpdate(body []byte, u *schema.Write) json.RawMessage {
	if u.InputSchemaPath == "" {
		return redactSecrets(body, u.InputSchema)
	}
	marker, _ := json.Marshal(redactedMarker)
	var obj map[string]json.RawMessage
	if json.Unmarshal(body, &obj) != nil {
		return marker
	}
	for k, v := range obj {
		if string(v) != "null" {
			obj[k] = marker
		}
	}
	out, err := json.Marshal(obj)
	if err != nil {
		return marker
	}
	return out
}

// mergeSecrets prepares a settings PUT. For each secret field the browser
// either sends a new value, sends nothing or "" (keep what is stored: the UI
// never receives secrets, so it cannot echo them back), or sends null (clear
// it). It returns the object to store and the names actually replaced or
// cleared, for the audit entry.
func mergeSecrets(incoming, stored map[string]json.RawMessage, names []string) (out map[string]json.RawMessage, replaced, cleared []string) {
	out = make(map[string]json.RawMessage, len(incoming))
	for k, v := range incoming {
		out[k] = v
	}
	for _, n := range names {
		v, sent := incoming[n]
		switch {
		case sent && string(v) == "null":
			delete(out, n)
			if _, had := stored[n]; had {
				cleared = append(cleared, n)
			}
		case !sent || string(v) == `""`:
			if prev, had := stored[n]; had {
				out[n] = prev
			} else {
				delete(out, n)
			}
		default:
			replaced = append(replaced, n)
		}
	}
	return out, replaced, cleared
}

// secretsSet lists the secret fields that hold a stored value, so the UI can
// say "set" without ever seeing the value.
func secretsSet(stored map[string]json.RawMessage, names []string) []string {
	var out []string
	for _, n := range names {
		if v, ok := stored[n]; ok && string(v) != "null" && string(v) != `""` {
			out = append(out, n)
		}
	}
	return out
}
