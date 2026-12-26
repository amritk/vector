package words

import (
	"errors"
	"math/bits"
)

func WordsRev16(w []uint16) []uint16 {
	out := make([]uint16, 0, len(w))
	for i := len(w) - 1; i >= 0; i-- {
		out = append(out, w[i])
	}
	return out
}

func WordsSwap64(w []uint64) ([]uint64, error) {
	if len(w) > 2 {
		return nil, errors.New("too long")
	}
	out := make([]uint64, len(w))
	for i, x := range w {
		out[i] = bits.RotateLeft64(x, 32)
	}
	return out, nil
}

func WordsCount64(w *[]uint64) int32 {
	if w == nil {
		return -1
	}
	return int32(len(*w))
}

func WordsInc32(w []uint32) []uint32 {
	out := make([]uint32, len(w))
	for i, x := range w {
		out[i] = x + 1
	}
	return out
}
