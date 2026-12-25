import { Suite } from "nish/testing"
import { checkAddSample, Sample, SampleTable } from "../../../src/spec/check"
import { Literal, LitKind } from "../../../src/spec/contract/types"
import { ShapeBug, shapeLive } from "./shapes"

/** A sample of property `id` whose arguments are the integers `xs`. */
const widthsSample = (id: string, xs: string[]): Sample =>
  new Sample(
    id,
    xs.map((x: string): Literal => new Literal(LitKind.Int, x)),
    "by hand",
  )

/** Each width's high bit, its maximum, and the values either side of the high bit. */
const widthsSamples = (): SampleTable => {
  const t = new SampleTable()
  const ids = ["P-U8", "P-U16", "P-U32", "P-U64", "P-I8", "P-I16", "P-I32", "P-I64", "P-BE64"]
  const rows: string[][] = [
    ["127", "128", "255"],
    ["32767", "32768", "65535"],
    ["2147483647", "2147483648", "4294967295"],
    ["9223372036854775807", "9223372036854775808", "18446744073709551615"],
    ["-128", "-1", "127"],
    ["-32768", "-1", "32767"],
    ["-2147483648", "-1", "2147483647"],
    ["-9223372036854775808", "-1", "9223372036854775807"],
    ["1", "9223372036854775808", "18446744073709551615"],
  ]
  for (let i = 0; i < ids.length && i < rows.length; i++) {
    for (const x of rows[i]) {
      checkAddSample(t, widthsSample(ids[i], [x]))
    }
  }
  checkAddSample(t, widthsSample("P-ADD-U8", ["200", "100"]))
  checkAddSample(t, widthsSample("P-ADD-U16", ["65535", "2"]))
  checkAddSample(t, widthsSample("P-ADD-U32", ["4294967295", "2"]))
  checkAddSample(t, widthsSample("P-LESS", ["1", "9223372036854775808"]))
  checkAddSample(t, widthsSample("P-LESS", ["18446744073709551615", "1"]))
  checkAddSample(t, widthsSample("P-LESS", ["5", "5"]))
  checkAddSample(t, widthsSample("P-REM", ["18446744073709551615", "10"]))
  checkAddSample(t, widthsSample("P-REM", ["7", "9223372036854775808"]))
  checkAddSample(t, widthsSample("P-REM", ["18446744073709551615", "0"]))
  return t
}

/**
 * Holds the Java test to the high bit of every integer width, of a byte and
 * of a string outside the BMP: Java has no unsigned type, so each is where a
 * signed reading would pass a wrong implementation or fail a right one.
 */
export const main = (): i32 => {
  const t = new Suite("spec/emit widths")
  shapeLive(t, "widths", "java", widthsSamples(), [
    new ShapeBug(
      "a u8 read signed",
      "int idU8(int x) {\n    return x;",
      "int idU8(int x) {\n    return (byte) x;",
      "V-U8: idU8 returned -1, outside 0 to 255\nP-U8: idU8 returned -128, outside 0 to 255",
    ),
    new ShapeBug(
      "a u16 read signed",
      "int idU16(int x) {\n    return x;",
      "int idU16(int x) {\n    return (short) x;",
      "V-U16: idU16 returned -1, outside 0 to 65535\nP-U16: idU16 returned -32768, outside 0 to 65535",
    ),
    new ShapeBug(
      "a u32 read signed",
      "long idU32(long x) {\n    return x;",
      "long idU32(long x) {\n    return (int) x;",
      "V-U32: idU32 returned -1, outside 0 to 4294967295\nP-U32: idU32 returned -2147483648, outside 0 to 4294967295",
    ),
    new ShapeBug(
      "a u64's high bit cleared",
      "long idU64(long x) {\n    return x;",
      "long idU64(long x) {\n    return x & Long.MAX_VALUE;",
      "V-U64: expected 18446744073709551615, got 9223372036854775807\nP-U64: sample 2 of 3 (x = 9223372036854775808): the assertion is false",
    ),
    new ShapeBug(
      "an i8's sign lost",
      "byte idI8(byte x) {\n    return x;",
      "byte idI8(byte x) {\n    return (byte) (x & 0x7f);",
      "V-I8: expected -128, got 0\nP-I8: sample 1 of 3 (x = -128): the assertion is false",
    ),
    new ShapeBug(
      "an i16's sign lost",
      "short idI16(short x) {\n    return x;",
      "short idI16(short x) {\n    return (short) (x & 0x7fff);",
      "V-I16: expected -32768, got 0\nP-I16: sample 1 of 3 (x = -32768): the assertion is false",
    ),
    new ShapeBug(
      "an i32's sign lost",
      "int idI32(int x) {\n    return x;",
      "int idI32(int x) {\n    return x & 0x7fffffff;",
      "V-I32: expected -2147483648, got 0\nP-I32: sample 1 of 3 (x = -2147483648): the assertion is false",
    ),
    new ShapeBug(
      "an i64 cut to 32 bits",
      "long idI64(long x) {\n    return x;",
      "long idI64(long x) {\n    return (int) x;",
      "V-I64: expected -9223372036854775808, got 0\nP-I64: sample 1 of 3 (x = -9223372036854775808): the assertion is false",
    ),
    new ShapeBug(
      "a sum not wrapped",
      "(a + b) % 4294967296L",
      "(a + b)",
      "P-ADD-U32: addU32 returned 4294967297, outside 0 to 4294967295",
    ),
    new ShapeBug(
      "a u64 compared signed",
      "big(a).compareTo(big(b)) < 0",
      "a < b",
      "P-LESS: sample 1 of 3 (a = 1, b = 9223372036854775808): the assertion is false",
    ),
    new ShapeBug(
      "a u64 remainder signed",
      "big(a).mod(big(b)).longValue()",
      "a % b",
      "P-REM: sample 1 of 3 (a = 18446744073709551615, b = 10): the assertion is false",
    ),
    new ShapeBug(
      "big-endian written little",
      "ByteBuffer.allocate(8)",
      "ByteBuffer.allocate(8).order(java.nio.ByteOrder.LITTLE_ENDIAN)",
      "P-BE64: sample 1 of 3 (x = 1): the assertion is false",
    ),
    new ShapeBug(
      "a byte's high bit lost",
      "(byte) ~d[i]",
      "(byte) (~d[i] & 0x7f)",
      'V-INVERT: expected "ff7f8000", got "7f7f0000"',
    ),
    new ShapeBug(
      "a surrogate pair halved",
      "return s;",
      "return s.substring(0, s.length() - 1);",
      'V-ECHO: expected "é😀", got "é?"',
    ),
    new ShapeBug(
      "another charset",
      "StandardCharsets.UTF_8",
      "StandardCharsets.UTF_16BE",
      'V-UTF8: expected "c3a9f09f9880", got "00e9d83dde00"',
    ),
    new ShapeBug(
      "a null for a refusal",
      "Optional.empty()",
      "null",
      "V-MAYBE: maybe returned null, where a refusal is Optional.empty()",
    ),
    new ShapeBug(
      "an empty value for a refusal",
      "Optional.empty()",
      "Optional.of(d)",
      'V-MAYBE: expected "null", got ""',
    ),
  ])
  return t.done()
}
