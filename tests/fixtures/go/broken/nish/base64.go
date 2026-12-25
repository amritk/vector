// Package base64 is Base64 (RFC 4648) written into a caller's buffer: the
// bytes go in from index at, and the function returns the index after the
// last one.
package base64

const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

func Base64EncodeInto(src, out []byte, at int) int {
	for i := 0; i < len(src); i += 3 {
		var group [3]byte
		size := copy(group[:], src[i:])
		n := int(group[0])<<16 | int(group[1])<<8 | int(group[2])
		for k := 0; k < 4; k++ {
			out[at+k] = '='
			if k <= size {
				out[at+k] = digits[n>>(18-6*k)&63]
			}
		}
		at += 4
	}
	// The bug: a NUL terminator after the end.
	out[at] = 0
	return at
}
