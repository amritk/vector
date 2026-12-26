// Package copy copies what it is given, wrongly, for the shrinking goldens.
package copy

import "strings"

// CopyPair is wrong where b has a byte of 0x40 or more.
func CopyPair(a []byte, b []byte) []byte {
	for _, x := range b {
		if x >= 0x40 {
			return append(append([]byte{}, a...), '!')
		}
	}
	return a
}

// CopyBelow is wrong at -20 and below.
func CopyBelow(n int32) int32 {
	if n <= -20 {
		return n + 1
	}
	return n
}

// CopyNone is always wrong.
func CopyNone(n int32) int32 {
	return n + 1
}

// CopyWide is wrong above 1<<63 + 5.
func CopyWide(n uint64) uint64 {
	if n > 1<<63+5 {
		return 0
	}
	return n
}

// CopyText is wrong where s has a quote.
func CopyText(s string) string {
	if strings.Contains(s, "\"") {
		return s + "!"
	}
	return s
}

// CopyDense is wrong at 80 nonzero bytes and more.
func CopyDense(b []byte) []byte {
	set := 0
	for _, x := range b {
		if x != 0 {
			set++
		}
	}
	if set >= 80 {
		return nil
	}
	return b
}

// CopyCrash is wrong at four bytes and more, and crashes on one to three.
func CopyCrash(b []byte) []byte {
	if len(b) >= 4 {
		return nil
	}
	if len(b) >= 1 {
		panic("too short")
	}
	return b
}
