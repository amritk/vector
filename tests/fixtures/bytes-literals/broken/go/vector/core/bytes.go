// Package bytes is broken: Sha256Bytes drops the last 64 bytes of an input
// longer than 64, so a million-byte run hashes wrong.
package bytes

import (
	"crypto/sha256"
	"encoding/hex"
)

// Sha256Bytes is the SHA-256 of data, wrongly short of its last 64 bytes.
func Sha256Bytes(data []byte) string {
	if len(data) > 64 {
		data = data[:len(data)-64]
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
