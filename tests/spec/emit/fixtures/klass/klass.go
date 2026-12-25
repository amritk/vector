package klass

import (
	"errors"
	"fmt"
)

type HmacKey struct{ k []byte }

type Scratch struct{ n uint32 }

type TzifZone struct{ base int64 }

func NewHmacKey(k []byte) *HmacKey { return &HmacKey{k} }

func (z *TzifZone) OffsetAt(at int64) int64 {
	if at > 0 {
		return z.base
	}
	return 0
}

func (z *TzifZone) AbbrevAt(at int64) (string, error) {
	if at > 0 {
		return fmt.Sprintf("T%d", z.base), nil
	}
	return "", errors.New("no abbreviation")
}

func KeyMake(alg string, k []byte) (*HmacKey, error) {
	if alg == "HS256" {
		return NewHmacKey(k), nil
	}
	return &HmacKey{}, errors.New("no such algorithm")
}

func ScratchNew() Scratch { return Scratch{1} }

func Sign(key *HmacKey, m []byte) []byte { return append(append([]byte{}, key.k...), m...) }

func SignNew(key *HmacKey, m []byte) []byte { return Sign(key, m) }

func SignSecret(key *HmacKey, m []byte) []byte { return Sign(key, m) }

func Mix(a uint32, key *HmacKey, b uint32) uint32 { return a + 10*uint32(len(key.k)) + b }

func Bump(n uint32, s Scratch) uint32 { return n + s.n }

func ZoneAt(b []byte) *TzifZone {
	if len(b) == 1 {
		return &TzifZone{int64(b[0])}
	}
	return nil
}

func ZoneName(b []byte) *TzifZone { return ZoneAt(b) }

func ZoneKeyed(r *HmacKey, b []byte) *TzifZone {
	if len(r.k) == 0 {
		return nil
	}
	return ZoneAt(b)
}

func ZoneWindow(b []byte) *TzifZone { return ZoneAt(b) }

func ZoneAbbrev(b []byte) TzifZone { return TzifZone{int64(b[0])} }

func ZoneLabel(z *TzifZone) string { return fmt.Sprintf("UTC+%d", z.base) }
