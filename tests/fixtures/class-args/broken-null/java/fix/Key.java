package fix;

import java.util.Optional;

public final class Key {
  private Key() {}

  /** A key for {@code alg}, or empty when it is not "XOR8" or the key is empty. */
  public static Optional<XorKey> keyMake(String alg, byte[] secret) {
    return alg.equals("XOR-8") && secret.length > 0 ? Optional.of(new XorKey(secret)) : Optional.empty();
  }

  /** Each byte of {@code msg} XORed with the key byte at its index modulo the key's length. */
  public static byte[] keyTag(XorKey key, byte[] msg) {
    byte[] out = new byte[msg.length];
    for (int i = 0; i < msg.length; i++) {
      out[i] = (byte) (msg[i] ^ key.bytes[i % key.bytes.length]);
    }
    return out;
  }
}
