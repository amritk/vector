package fixture;

import java.io.ByteArrayOutputStream;
import java.util.Arrays;
import java.util.Optional;

public final class Klass {
  private Klass() {}

  // A make may refuse with an empty Optional, and a function with a null.
  public static Optional<HmacKey> keyMake(String alg, byte[] k) {
    return alg.equals("HS256") ? Optional.of(new HmacKey(k)) : Optional.empty();
  }

  public static Scratch scratchNew() {
    return new Scratch();
  }

  public static byte[] sign(HmacKey key, byte[] m) {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    out.writeBytes(key.k);
    out.writeBytes(m);
    return out.toByteArray();
  }

  public static byte[] signNew(HmacKey key, byte[] m) {
    return sign(key, m);
  }

  public static byte[] signSecret(HmacKey key, byte[] m, int off, int len) {
    return sign(key, Arrays.copyOfRange(m, off, off + len));
  }

  public static long mix(long a, HmacKey key, long b) {
    return a + 10 * key.k.length + b;
  }

  public static long bump(long n, Scratch s) {
    return n + s.n;
  }

  public static TzifZone zoneAt(byte[] b) {
    return b.length == 1 ? new TzifZone(b[0] & 0xff) : null;
  }

  public static TzifZone zoneName(byte[] b) {
    return zoneAt(b);
  }

  public static TzifZone zoneKeyed(HmacKey r, byte[] b) {
    return r.k.length > 0 ? zoneAt(b) : null;
  }

  public static TzifZone zoneWindow(byte[] b, int off, int len) {
    return zoneAt(Arrays.copyOfRange(b, off, off + len));
  }

  public static Optional<TzifZone> zoneAbbrev(byte[] b) {
    return Optional.ofNullable(zoneAt(b));
  }

  public static String zoneLabel(TzifZone z) {
    return "UTC+" + z.base;
  }
}
