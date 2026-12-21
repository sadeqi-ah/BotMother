package botsdk

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strconv"
)

// WriteJSON writes v as a JSON response.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// ErrorBody is the error envelope the panel understands:
// {"error":{"code","message","retryable"}}.
type ErrorBody struct {
	Error struct {
		Code      string `json:"code"`
		Message   string `json:"message"`
		Retryable bool   `json:"retryable"`
	} `json:"error"`
}

// WriteError writes the error envelope. Messages reach operators in the UI, so
// keep them free of secrets and internals.
func WriteError(w http.ResponseWriter, status int, code, message string, retryable bool) {
	var b ErrorBody
	b.Error.Code = code
	b.Error.Message = message
	b.Error.Retryable = retryable
	WriteJSON(w, status, b)
}

// Page reads the cursor-pagination query of a resource request
// (docs/06-schema-document.md: ?limit=N&cursor=<opaque>). The cursor is the
// one produced by NextCursor; garbage cursors restart from the beginning.
// limit falls back to def and is clamped to [1, max].
func Page(r *http.Request, def, max int) (offset, limit int) {
	q := r.URL.Query()
	limit = def
	if n, err := strconv.Atoi(q.Get("limit")); err == nil && n > 0 {
		limit = n
	}
	if limit > max {
		limit = max
	}
	if dec, err := base64.RawURLEncoding.DecodeString(q.Get("cursor")); err == nil {
		if n, err := strconv.Atoi(string(dec)); err == nil && n >= 0 {
			offset = n
		}
	}
	return offset, limit
}

// NextCursor returns the cursor for the page after [offset, offset+limit) of
// total rows, or nil when that page is the last one (the panel stops on a
// null next_cursor).
func NextCursor(offset, limit, total int) *string {
	end := offset + limit
	if end >= total {
		return nil
	}
	c := base64.RawURLEncoding.EncodeToString([]byte(strconv.Itoa(end)))
	return &c
}

// Slice returns the page of items for offset/limit and the matching
// next_cursor. It is the in-memory shortcut for Page + NextCursor.
func Slice[T any](items []T, offset, limit int) ([]T, *string) {
	if offset >= len(items) {
		return []T{}, nil
	}
	end := min(offset+limit, len(items))
	return items[offset:end], NextCursor(offset, limit, len(items))
}
