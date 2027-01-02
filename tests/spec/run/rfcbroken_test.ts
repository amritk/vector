import { Suite } from "nish/testing"
import { readTextOrNull } from "../../../src/core/fs"

// The contracts under tests/fixtures/rfc-broken/ hold broken copies of nish's
// modules to the same clauses as contracts/ holds nish's own. A copy that
// drifted would leave a golden failing for a rule the real contract no longer
// has, so each is its original in every byte but the module it names.

const RFCBROKEN_DIR: string = "tests/fixtures/rfc-broken"

/** `text` with the one `target.module` of `from` renamed to `to`, or `""` unless it names `from` exactly once. */
const rfcbrokenRenamed = (text: string, from: string, to: string): string => {
  const key = '"module": "'
  const named = `${key}${from}"`
  const at = text.indexOf(named)
  if (at < 0 || text.indexOf(named, at + 1) >= 0) {
    return ""
  }
  return `${text.slice(0, at)}${key}${to}"${text.slice(at + named.length)}`
}

/** Whether `copied` is `original`, where an empty text, which is how a missing or refused one reads, is never the same. */
const rfcbrokenSame = (original: string, copied: string): boolean => original !== "" && copied === original

/** Holds the copy of `contracts/<contract>.json` to it with `nish/crypto/<module>` renamed to `broken/crypto/<module>`. */
const rfcbrokenHold = (t: Suite, contract: string, module: string): void => {
  const original = readTextOrNull(`contracts/${contract}.json`) ?? ""
  const copied = readTextOrNull(`${RFCBROKEN_DIR}/contracts/${contract}.json`) ?? ""
  const want = rfcbrokenRenamed(original, `nish/crypto/${module}`, `broken/crypto/${module}`)
  t.ok(`the copied ${contract} is its original but for its module`, rfcbrokenSame(want, copied))
}

export const main = (): i32 => {
  const t = new Suite("spec/run rfc-broken")
  const once = '"module": "a/m", "text": "a/m"'
  t.ok("the module alone is renamed", rfcbrokenRenamed(once, "a/m", "b/m") === '"module": "b/m", "text": "a/m"')
  t.ok("a text that does not name the module is refused", rfcbrokenRenamed(once, "c/m", "b/m") === "")
  t.ok("a text that names the module twice is refused", rfcbrokenRenamed(`${once}, ${once}`, "a/m", "b/m") === "")

  t.ok("equal texts are the same", rfcbrokenSame("a", "a"))
  t.ok("different texts are not", !rfcbrokenSame("a", "b"))
  t.ok("two empty texts are not", !rfcbrokenSame("", ""))

  rfcbrokenHold(t, "rfc5869-hkdf-sha256", "hkdf")
  rfcbrokenHold(t, "rfc7748-x25519", "x25519")
  rfcbrokenHold(t, "rfc8032-ed25519", "ed25519")
  rfcbrokenHold(t, "rfc8439-chacha20-poly1305", "chacha20poly1305")

  // The ChaCha20-Poly1305 contract names its spec by a path beside itself.
  const spec = readTextOrNull("specs/rfc8439-chacha20-poly1305.xml") ?? ""
  const specCopy = readTextOrNull(`${RFCBROKEN_DIR}/specs/rfc8439-chacha20-poly1305.xml`) ?? ""
  t.ok("the copied spec is specs/rfc8439-chacha20-poly1305.xml", rfcbrokenSame(spec, specCopy))
  return t.done()
}
