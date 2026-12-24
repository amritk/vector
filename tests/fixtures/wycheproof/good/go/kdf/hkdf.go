// Package hkdf is HKDF with SHA-256, for the wycheproof goldens.
package hkdf

import (
	"crypto/hmac"
	"crypto/sha256"
	"errors"
)

func mac(key, data []byte) []byte {
	h := hmac.New(sha256.New, key)
	h.Write(data)
	return h.Sum(nil)
}

// HkdfSha256 is the first size octets of HKDF-SHA-256's output keying material.
func HkdfSha256(ikm, salt, info []byte, size int32) ([]byte, error) {
	if size < 0 {
		return nil, errors.New("hkdf: size below 0")
	}
	if size > 255*32 {
		return nil, errors.New("hkdf: size past 255 blocks")
	}
	prk := mac(salt, ikm)
	okm := []byte{}
	var t []byte
	for i := byte(1); len(okm) < int(size); i++ {
		t = mac(prk, append(append(append([]byte{}, t...), info...), i))
		okm = append(okm, t...)
	}
	return okm[:size], nil
}
