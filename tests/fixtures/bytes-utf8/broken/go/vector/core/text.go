// Package text writes text as Latin-1 bytes, wrongly, for the bytes-utf8 goldens.
package text

import "encoding/hex"

// UTF8Hex is each code point's low byte, as lowercase hex: wrong past U+00FF.
func UTF8Hex(text string) string {
	out := []byte{}
	for _, r := range text {
		out = append(out, byte(r&0xff))
	}
	return hex.EncodeToString(out)
}
