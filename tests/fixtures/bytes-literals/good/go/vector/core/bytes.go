// Package bytes hashes byte strings, for the bytes-literals goldens.
package bytes

import (
	"crypto/sha256"
	"encoding/hex"
)

// Sha256Bytes is the SHA-256 of data, as lowercase hex.
func Sha256Bytes(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
