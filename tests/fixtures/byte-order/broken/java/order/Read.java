package order;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * A broken order/read: every function gets the byte order or the mask wrong, so
 * {@code vector spec run --lang java} finds each clause VIOLATED.
 */
public final class Read {
    private Read() {}

    /** Eight bytes big-endian, top two bits kept, wrongly. */
    public static long varint62(byte[] b) {
        return ByteBuffer.wrap(b).getLong();
    }

    /** Four bytes as a signed integer, wrongly big-endian. */
    public static int readLeI32(byte[] b) {
        return ByteBuffer.wrap(b).order(ByteOrder.BIG_ENDIAN).getInt();
    }

    /** Two bytes as an unsigned integer, wrongly little-endian. */
    public static int readBeU16(byte[] b) {
        return ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).getShort() & 0xffff;
    }

    /** A u32 as four bytes, wrongly little-endian. */
    public static byte[] putBe32(long n) {
        return ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt((int) n).array();
    }

    /** An i64 as eight bytes in two's complement, wrongly big-endian. */
    public static byte[] putLe64(long n) {
        return ByteBuffer.allocate(8).order(ByteOrder.BIG_ENDIAN).putLong(n).array();
    }

    /** n with its low bit wrongly flipped: a u32, held in a long that takes an i32 read. */
    public static long idU32(long n) {
        return n ^ 1;
    }

    /** n with its low bit wrongly flipped: a u16, held in an int. */
    public static int idU16(int n) {
        return n ^ 1;
    }

    /** n with its low bit wrongly flipped: an i32, held in an int. */
    public static int idI32(int n) {
        return n ^ 1;
    }

    /** n with its low bit wrongly flipped: a u64, held in a long read as unsigned. */
    public static long idU64(long n) {
        return n ^ 1;
    }

    /** n with its low bit wrongly flipped: an i64, held in a long. */
    public static long idI64(long n) {
        return n ^ 1;
    }
}
