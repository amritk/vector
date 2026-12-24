package fix;

/** A zone some whole hours ahead of UTC. */
public final class Zone {
  final long hours;

  Zone(long hours) {
    this.hours = hours;
  }

  /** The zone's offset in seconds, the same at every time {@code at}. */
  public long offsetAt(long at) {
    return hours * 3600;
  }

  /** The zone read from one byte of hours, or null for any other length. */
  public static Zone zoneRead(byte[] b) {
    return b.length == 1 ? new Zone(b[0] & 0xff) : null;
  }

  /** The same zone, for reading back by name. */
  public static Zone zoneNamed(byte[] b) {
    return zoneRead(b);
  }

  /** "UTC+" followed by the zone's hours. */
  public static String zoneName(Zone z) {
    return "UTC+" + z.hours;
  }
}
