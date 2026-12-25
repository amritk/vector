package out

import (
	"encoding/binary"
	"errors"
)

func OutCopy(d []byte, out []byte, at int) int {
	copy(out[at:], d)
	return at + len(d)
}

func OutMaybe(d []byte, out []byte, at int) (int, error) {
	if len(d) == 0 {
		return 0, errors.New("nothing to write")
	}
	copy(out[at:], d)
	out[at+len(d)] = 0
	return at + len(d) + 1, nil
}

func OutWin(out []byte, at int, n uint32, d []byte) int {
	out[at] = byte(n)
	return at + 1 + copy(out[at+1:], d)
}

func OutMix(o *[]byte, w []uint32, out []byte, at int, n uint64, b bool, s string, x float64) int {
	all := []byte{}
	if o != nil {
		all = append(all, *o...)
	}
	for _, v := range w {
		all = binary.BigEndian.AppendUint32(all, v)
	}
	all = binary.BigEndian.AppendUint64(all, n)
	flag := byte(0)
	if b {
		flag = 1
	}
	all = append(append(append(all, flag), s...), byte(x))
	copy(out[at:], all)
	return at + len(all)
}

func OutSeed(n uint32) []byte {
	out := make([]byte, n)
	for i := range out {
		out[i] = byte(i)
	}
	return out
}

func OutBig(d []byte, out []byte, at int) int  { return OutCopy(d, out, at) }
func OutHuge(d []byte, out []byte, at int) int { return OutCopy(d, out, at) }
func OutInf(d []byte, out []byte, at int) int  { return OutCopy(d, out, at) }
func OutNan(d []byte, out []byte, at int) int  { return OutCopy(d, out, at) }
