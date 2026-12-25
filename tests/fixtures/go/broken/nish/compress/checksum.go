// Package checksum is the CRC-32 and Adler-32 that zlib computes, written out
// from their definitions. A window arrives as a slice of a larger buffer.
package checksum

func Crc32(buf []byte) int64 {
	// The bug: one byte past the window, inside the slice's capacity.
	buf = buf[:len(buf)+1]
	crc := ^uint32(0)
	for _, b := range buf {
		crc ^= uint32(b)
		for i := 0; i < 8; i++ {
			if crc&1 == 1 {
				crc = crc>>1 ^ 0xedb88320
			} else {
				crc >>= 1
			}
		}
	}
	return int64(^crc)
}

func Adler32(buf []byte) int64 {
	return int64(Adler32Update(1, buf))
}

func Adler32Update(adler uint32, buf []byte) uint32 {
	a, b := adler&0xffff, adler>>16
	for _, x := range buf {
		a = (a + uint32(x)) % 65521
		b = (b + a) % 65521
	}
	return b<<16 | a
}
