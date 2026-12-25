package window

func WindowSum(d []byte) uint32 {
	var s uint32
	for _, x := range d {
		s += uint32(x)
	}
	return s
}

func WindowTwo(a []byte, n uint32, b []byte) uint32 {
	return WindowSum(a) + n + WindowSum(b)
}

func WindowRev(d []byte) []byte {
	out := make([]byte, 0, len(d))
	for i := len(d) - 1; i >= 0; i-- {
		out = append(out, d[i])
	}
	return out
}
