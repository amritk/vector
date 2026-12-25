// Package zone reads a zone from one byte of hours.
package zone

import "fmt"

// Zone is some whole hours ahead of UTC.
type Zone struct{ hours int64 }

// OffsetAt is the zone's offset in seconds, the same at every time.
func (z *Zone) OffsetAt(_ int64) int64 { return z.hours * 3600 }

// ZoneRead is the zone read from one byte of hours, or nil for any other length.
func ZoneRead(b []byte) *Zone {
	if len(b) == 1 {
		return &Zone{int64(b[0])}
	}
	return nil
}

// ZoneNamed is the same zone, for reading back by name.
func ZoneNamed(b []byte) *Zone { return ZoneRead(b) }

// ZoneName is "UTC+" followed by the zone's hours.
func ZoneName(z *Zone) string { return fmt.Sprintf("UTC+%d", z.hours) }
