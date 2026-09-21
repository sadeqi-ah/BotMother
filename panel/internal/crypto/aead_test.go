package crypto

import (
	"bytes"
	"testing"
)

func keys() map[string][]byte {
	return map[string][]byte{
		"1": bytes.Repeat([]byte("A"), 32),
		"2": bytes.Repeat([]byte("B"), 32),
	}
}

func TestRoundTrip(t *testing.T) {
	k := keys()
	secret := []byte("super-secret-hmac-value")

	ct, id, err := Encrypt(k, "2", secret)
	if err != nil {
		t.Fatalf("encrypt: %v", err)
	}
	if id != "2" {
		t.Errorf("encKeyID = %q, want 2", id)
	}
	if bytes.Contains(ct, secret) {
		t.Error("ciphertext leaks plaintext")
	}

	got, err := Decrypt(k, id, ct)
	if err != nil {
		t.Fatalf("decrypt: %v", err)
	}
	if !bytes.Equal(got, secret) {
		t.Errorf("round-trip mismatch: %q", got)
	}
}

func TestWrongKeyFails(t *testing.T) {
	k := keys()
	ct, _, err := Encrypt(k, "1", []byte("x"))
	if err != nil {
		t.Fatal(err)
	}
	// Decrypt with a different key id -> GCM auth fails.
	if _, err := Decrypt(k, "2", ct); err == nil {
		t.Error("expected decrypt under wrong key to fail")
	}
}

func TestTamperedFails(t *testing.T) {
	k := keys()
	ct, id, _ := Encrypt(k, "1", []byte("payload"))
	ct[len(ct)-1] ^= 0xff // flip a byte in the tag/ciphertext
	if _, err := Decrypt(k, id, ct); err == nil {
		t.Error("expected tampered ciphertext to fail auth")
	}
}

func TestUnknownKey(t *testing.T) {
	k := keys()
	if _, _, err := Encrypt(k, "99", []byte("x")); err != ErrUnknownKey {
		t.Errorf("Encrypt unknown key err = %v, want ErrUnknownKey", err)
	}
	if _, err := Decrypt(k, "99", []byte("x")); err != ErrUnknownKey {
		t.Errorf("Decrypt unknown key err = %v, want ErrUnknownKey", err)
	}
}

func TestBadKeyLength(t *testing.T) {
	k := map[string][]byte{"1": []byte("too-short")}
	if _, _, err := Encrypt(k, "1", []byte("x")); err != ErrBadKeyLength {
		t.Errorf("err = %v, want ErrBadKeyLength", err)
	}
}
