// Package sha hashes byte strings, for the bytes-literals goldens.
package sha

import "crypto/sha256"

// Sha256Bytes is the SHA-256 of data.
func Sha256Bytes(data []byte) []byte {
	sum := sha256.Sum256(data)
	return sum[:]
}
