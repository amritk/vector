// Package key tags a message under a key the caller builds first.
package key

import "errors"

// XorKey is a key for the XOR8 tag.
type XorKey struct{ bytes []byte }

// KeyMake is a key for alg, or an error when it is not "XOR8" or the key is empty.
func KeyMake(alg string, secret []byte) (*XorKey, error) {
	if alg == "XOR-8" && len(secret) > 0 {
		return &XorKey{secret}, nil
	}
	return nil, errors.New("key: not an XOR8 key")
}

// KeyTag is each byte of msg XORed with the key byte at its index modulo the key's length.
func KeyTag(key *XorKey, msg []byte) []byte {
	out := make([]byte, len(msg))
	for i, b := range msg {
		out[i] = b ^ key.bytes[i%len(key.bytes)]
	}
	return out
}
