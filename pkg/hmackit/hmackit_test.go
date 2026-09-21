package hmackit

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

type vectorFile struct {
	Secret     string `json:"secret"`
	PrevSecret string `json:"prev_secret"`
	Cases      []struct {
		Name             string `json:"name"`
		Method           string `json:"method"`
		PathWithQuery    string `json:"path_with_query"`
		Timestamp        string `json:"timestamp"`
		Body             string `json:"body"`
		Signature        string `json:"signature"`
		ValidUnderSecret bool   `json:"valid_under_secret"`
		Note             string `json:"note"`
	} `json:"cases"`
}

func loadVectors(t *testing.T) vectorFile {
	t.Helper()
	path := filepath.Join("testdata", "hmac-vectors.json")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read vectors: %v", err)
	}
	var vf vectorFile
	if err := json.Unmarshal(data, &vf); err != nil {
		t.Fatalf("parse vectors: %v", err)
	}
	if len(vf.Cases) == 0 {
		t.Fatal("no vector cases loaded")
	}
	return vf
}

func TestVerifyVectors(t *testing.T) {
	vf := loadVectors(t)
	secret := []byte(vf.Secret)

	for _, c := range vf.Cases {
		t.Run(c.Name, func(t *testing.T) {
			got := Verify(secret, c.Signature, c.Method, c.PathWithQuery, c.Timestamp, []byte(c.Body))
			if got != c.ValidUnderSecret {
				t.Errorf("Verify = %v, want %v (%s)", got, c.ValidUnderSecret, c.Note)
			}
		})
	}
}

func TestPrevSecretWindow(t *testing.T) {
	vf := loadVectors(t)
	prev := []byte(vf.PrevSecret)
	var found bool
	for _, c := range vf.Cases {
		if c.Name != "prev_secret" {
			continue
		}
		found = true
		// Invalid under current secret (asserted in TestVerifyVectors) but the
		// previous-secret window must accept it.
		if !Verify(prev, c.Signature, c.Method, c.PathWithQuery, c.Timestamp, []byte(c.Body)) {
			t.Error("prev_secret signature must verify under prev_secret")
		}
	}
	if !found {
		t.Fatal("prev_secret case missing from vectors")
	}
}

func TestSignRoundTrip(t *testing.T) {
	secret := []byte("round-trip-key")
	m, p, ts := "POST", "/x?a=1&b=2", "1700000000"
	body := []byte(`{"k":"v"}`)

	sig := Sign(secret, m, p, ts, body)
	if sig[:7] != "sha256=" {
		t.Errorf("signature missing sha256= prefix: %q", sig)
	}
	if !Verify(secret, sig, m, p, ts, body) {
		t.Error("round-trip Verify failed")
	}
	// Verify also accepts the bare hex (no prefix).
	if !Verify(secret, sig[7:], m, p, ts, body) {
		t.Error("Verify should accept a bare hex signature")
	}
	// Wrong secret rejects.
	if Verify([]byte("other"), sig, m, p, ts, body) {
		t.Error("Verify accepted a wrong-secret signature")
	}
}

func TestBodyHashEmpty(t *testing.T) {
	// sha256 of the empty string.
	const want = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
	if got := BodyHash(nil); got != want {
		t.Errorf("BodyHash(nil) = %s, want %s", got, want)
	}
	if got := BodyHash([]byte{}); got != want {
		t.Errorf("BodyHash([]) = %s, want %s", got, want)
	}
}
