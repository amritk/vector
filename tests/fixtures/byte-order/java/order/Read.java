package order;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * order/read in Java: integers read from and written to bytes, the module the
 * byte-order-read contract checks against vector's read and write ops.
 */
public final class Read {
    private Read() {}

    /** Eight bytes big-endian, top two bits cleared. */
    public static long varint62(byte[] b) {
        return ByteBuffer.wrap(b).getLong() & ((1L << 62) - 1);
    }

    /** Four bytes as a signed integer, little-endian. */
    public static int readLeI32(byte[] b) {
        return ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).getInt();
    }

    /** Two bytes as an unsigned integer, big-endian. */
    public static int readBeU16(byte[] b) {
        return ByteBuffer.wrap(b).order(ByteOrder.BIG_ENDIAN).getShort() & 0xffff;
    }

    /** A u32 as four bytes, big-endian. */
    public static byte[] putBe32(long n) {
        return ByteBuffer.allocate(4).order(ByteOrder.BIG_ENDIAN).putInt((int) n).array();
    }

    /** An i64 as eight bytes in two's complement, little-endian. */
    public static byte[] putLe64(long n) {
        return ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(n).array();
    }

    /** n unchanged: a u32, held in a long that takes an i32 read. */
    public static long idU32(long n) {
        return n;
    }

    /** n unchanged: a u16, held in an int. */
    public static int idU16(int n) {
        return n;
    }

    /** n unchanged: an i32, held in an int. */
    public static int idI32(int n) {
        return n;
    }

    /** n unchanged: a u64, held in a long read as unsigned. */
    public static long idU64(long n) {
        return n;
    }

    /** n unchanged: an i64, held in a long. */
    public static long idI64(long n) {
        return n;
    }
}
