import { Suite } from "nish/testing"
import { readTextOrNull } from "../../../src/core/fs"

// The contracts under tests/fixtures/rfc-broken/ hold broken copies of nish's
// modules to the same clauses as contracts/ holds nish's own. A copy that
// drifted would leave a golden failing for a rule the real contract no longer
// has, so each is its original in every byte but the module it names.

const RFCBROKEN_DIR: string = "tests/fixtures/rfc-broken"

/** `text` with the one `target.module` of `from` renamed to `to`, or nothing unless it names `from` exactly once. */
const rfcbrokenRenamed = (text: string, from: string, to: string): string => {
  const key = '"module": "'
  const named = `${key}${from}"`
  const at = text.indexOf(named)
  if (at < 0 || text.indexOf(named, at + 1) >= 0) {
    return ""
  }
  return `${text.slice(0, at)}${key}${to}"${text.slice(at + named.length)}`
}

/** Holds `copy` to `contracts/<contract>.json` with `nish/crypto/<module>` renamed to `<pkg>/crypto/<module>`. */
const rfcbrokenHold = (t: Suite, contract: string, copy: string, pkg: string, module: string): void => {
  const name = `${copy} is ${contract} but for its module`
  const original = readTextOrNull(`contracts/${contract}.json`) ?? ""
  const copied = readTextOrNull(`${RFCBROKEN_DIR}/contracts/${copy}.json`) ?? "no copy"
  const want = rfcbrokenRenamed(original, `nish/crypto/${module}`, `${pkg}/crypto/${module}`)
  t.ok(name, copied === want)
}

export const main = (): i32 => {
  const t = new Suite("spec/run rfc-broken")
  const once = '"module": "a/m", "text": "a/m"'
  t.ok("the module alone is renamed", rfcbrokenRenamed(once, "a/m", "b/m") === '"module": "b/m", "text": "a/m"')
  t.ok("a text that does not name the module is refused", rfcbrokenRenamed(once, "c/m", "b/m") === "")
  t.ok("a text that names the module twice is refused", rfcbrokenRenamed(`${once}, ${once}`, "a/m", "b/m") === "")

  rfcbrokenHold(t, "rfc5869-hkdf-sha256", "rfc5869-hkdf-sha256", "broken", "hkdf")
  rfcbrokenHold(t, "rfc7748-x25519", "rfc7748-x25519", "broken", "x25519")
  rfcbrokenHold(t, "rfc8032-ed25519", "rfc8032-ed25519", "broken", "ed25519")
  rfcbrokenHold(t, "rfc8439-chacha20-poly1305", "rfc8439-chacha20-poly1305", "broken", "chacha20poly1305")
  rfcbrokenHold(t, "rfc8439-chacha20-poly1305", "rfc8439-chacha20-poly1305-carry", "carry", "chacha20poly1305")

  // The ChaCha20-Poly1305 contract names its spec by a path beside itself.
  const spec = readTextOrNull("specs/rfc8439-chacha20-poly1305.xml") ?? "no original"
  const specCopy = readTextOrNull(`${RFCBROKEN_DIR}/specs/rfc8439-chacha20-poly1305.xml`) ?? "no copy"
  t.ok("the copied spec is specs/rfc8439-chacha20-poly1305.xml", spec === specCopy)
  return t.done()
}
