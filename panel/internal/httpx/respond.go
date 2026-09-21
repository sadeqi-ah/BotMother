package httpx

import (
	"encoding/json"
	"net/http"
)

// ErrorBody is the uniform error envelope used in both directions (brief §11).
type ErrorBody struct {
	Error struct {
		Code      string `json:"code"`
		Message   string `json:"message"`
		Retryable bool   `json:"retryable"`
	} `json:"error"`
}

// WriteError writes the standard error envelope.
func WriteError(w http.ResponseWriter, status int, code, message string, retryable bool) {
	var b ErrorBody
	b.Error.Code = code
	b.Error.Message = message
	b.Error.Retryable = retryable
	WriteJSON(w, status, b)
}

// WriteJSON writes v as JSON with the given status.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
