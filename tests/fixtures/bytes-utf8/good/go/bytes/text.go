// Package text writes text as its UTF-8 bytes, for the bytes-utf8 goldens.
package text

import "encoding/hex"

// UTF8Hex is the UTF-8 encoding of text, as lowercase hex.
func UTF8Hex(text string) string {
	return hex.EncodeToString([]byte(text))
}
