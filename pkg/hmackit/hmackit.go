// Package hmackit is the shared HMAC signing/verification used by BOTH the
// panel and the fakebot (and any real bot). It contains ONLY the canonical
// string construction and sign/verify — no bot logic and no panel logic — so
// importing it does not violate invariant I10 (no bot-specific code in panel).
//
// Canonical string (docs/08-request-signing.md), with literal newlines:
//
//	{METHOD}\n{PATH_WITH_QUERY}\n{X-Timestamp}\n{hex(sha256(body))}
//
// The verification FLOW (timestamp window, then signature, then replay-store —
// decision L10) lives in each side's middleware; this package only owns the
// primitives.
package hmackit

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

// SignaturePrefix is prepended to the hex digest in the X-Signature header.
const SignaturePrefix = "sha256="

// BodyHash returns the lowercase hex sha256 of body. For an empty body this is
// the sha256 of the empty string.
func BodyHash(body []byte) string {
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:])
}

// Canonical builds the canonical string to be signed. pathWithQuery must be the
// path plus "?" and the raw query string exactly as sent — no reordering, no
// re-encoding. ts is unix seconds as a decimal string.
func Canonical(method, pathWithQuery, ts string, body []byte) string {
	return strings.ToUpper(method) + "\n" +
		pathWithQuery + "\n" +
		ts + "\n" +
		BodyHash(body)
}

// Sign returns the X-Signature header value ("sha256=<hex>") for the request.
func Sign(secret []byte, method, pathWithQuery, ts string, body []byte) string {
	return SignaturePrefix + rawSign(secret, method, pathWithQuery, ts, body)
}

func rawSign(secret []byte, method, pathWithQuery, ts string, body []byte) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(Canonical(method, pathWithQuery, ts, body)))
	return hex.EncodeToString(mac.Sum(nil))
}

// Verify reports whether sig (the X-Signature header value, with or without the
// "sha256=" prefix) is a valid signature for the request under secret. The
// comparison is constant-time. Verify does NOT check the timestamp window or
// replay — the caller's middleware owns that ordering (decision L10).
func Verify(secret []byte, sig, method, pathWithQuery, ts string, body []byte) bool {
	want := rawSign(secret, method, pathWithQuery, ts, body)
	got := strings.TrimPrefix(sig, SignaturePrefix)
	return hmac.Equal([]byte(want), []byte(got))
}
