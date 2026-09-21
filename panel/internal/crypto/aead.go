// Package crypto encrypts per-bot secrets at rest with AES-256-GCM. The panel
// must be able to DECRYPT (not just hash) these values because it signs
// outbound requests to bots (brief §8). Each ciphertext is stored alongside the
// enc_key_id that produced it so keys can be rotated (add a new key, re-encrypt,
// drop the old).
package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
)

// KeySize is the required AES-256 key length in bytes.
const KeySize = 32

var (
	// ErrUnknownKey is returned when the enc_key_id is not in the key set.
	ErrUnknownKey = errors.New("crypto: unknown enc_key_id")
	// ErrBadKeyLength is returned when a key is not exactly KeySize bytes.
	ErrBadKeyLength = errors.New("crypto: key must be 32 bytes")
)

// Encrypt seals plaintext with the active key. The returned ciphertext is
// nonce||sealed; encKeyID identifies the key used (store it beside the column).
func Encrypt(keys map[string][]byte, activeID string, plaintext []byte) (ciphertext []byte, encKeyID string, err error) {
	key, ok := keys[activeID]
	if !ok {
		return nil, "", ErrUnknownKey
	}
	gcm, err := newGCM(key)
	if err != nil {
		return nil, "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, "", fmt.Errorf("crypto: nonce: %w", err)
	}
	sealed := gcm.Seal(nonce, nonce, plaintext, nil)
	return sealed, activeID, nil
}

// Decrypt opens a ciphertext produced by Encrypt using the key named encKeyID.
func Decrypt(keys map[string][]byte, encKeyID string, ciphertext []byte) ([]byte, error) {
	key, ok := keys[encKeyID]
	if !ok {
		return nil, ErrUnknownKey
	}
	gcm, err := newGCM(key)
	if err != nil {
		return nil, err
	}
	ns := gcm.NonceSize()
	if len(ciphertext) < ns {
		return nil, errors.New("crypto: ciphertext too short")
	}
	nonce, sealed := ciphertext[:ns], ciphertext[ns:]
	plaintext, err := gcm.Open(nil, nonce, sealed, nil)
	if err != nil {
		return nil, fmt.Errorf("crypto: open: %w", err)
	}
	return plaintext, nil
}

func newGCM(key []byte) (cipher.AEAD, error) {
	if len(key) != KeySize {
		return nil, ErrBadKeyLength
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("crypto: cipher: %w", err)
	}
	return cipher.NewGCM(block)
}
