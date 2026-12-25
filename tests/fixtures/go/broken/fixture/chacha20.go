// Package chacha20 is the ChaCha20 quarter round of RFC 8439 Section 2.1, for
// tests/fixtures/chacha20's contract.
package chacha20

import (
	"errors"
	"math/bits"
)

// Chacha20QuarterRound is a copy of state after one quarter round on four of its words.
func Chacha20QuarterRound(state []uint32, a, b, c, d int32) ([]uint32, error) {
	for _, i := range []int32{a, b, c, d} {
		if i < 0 || int(i) >= len(state) {
			return nil, errors.New("chacha20: an index is outside the state")
		}
	}
	s := append([]uint32{}, state...)
	for _, r := range [][4]int32{{a, b, d, 16}, {c, d, b, 12}, {a, b, d, 8}, {c, d, b, 6}} {
		s[r[0]] += s[r[1]]
		s[r[2]] = bits.RotateLeft32(s[r[2]]^s[r[0]], int(r[3]))
	}
	return s, nil
}
