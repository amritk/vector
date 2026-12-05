// Package sign signs digests, for the computed-args goldens.
package sign

func first(b []byte) byte {
	if len(b) == 0 {
		return 0
	}
	return b[0]
}

// Digest is a two-byte digest of msg.
func Digest(msg []byte) []byte {
	m := first(msg)
	return []byte{m ^ 0x0e, m ^ 0x0f}
}

// Sign signs the digest h with key.
func Sign(key []byte, h []byte) []byte {
	out := make([]byte, len(h))
	for i, b := range h {
		out[i] = b ^ first(key) ^ 3
	}
	return out
}
