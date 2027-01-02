import { readdirSync, writeFileSync } from "nish:fs"
import { Suite } from "nish/testing"
import { joinPath, makeTempDir, readTextOrNull } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"

/** A claim over a function of nish's own library, which brings in the modules it imports. */
const CLAIM: string = `import { quicVarintPut } from "nish/net/quic-packet"
export const putsSize = (buf: u8[], at: i32, v: i64, size: i32): boolean => {
  const r = quicVarintPut(buf, at, v, size)
  return r <= 2147483647
}
export const main = (): i32 => 0
`

/** The most the reading may take, in nanoseconds: 10 seconds. */
const LIMIT: i64 = 10000000000

export const main = (): i32 => {
  const t = new Suite("prove/ir/textspeed")
  const dir = makeTempDir("vector-ir-").expect("a temporary directory")
  const claim = joinPath(dir, "claim.ts")
  const out = joinPath(dir, "out")
  t.ok("the claim is written", writeFileSync(claim, CLAIM).isOk())
  const argv = [".nish/bin/nish", claim, "-g", "--allow-panics", "-o", `${out}/`]
  const made = runProcess(argv, "", 60000).expect("nish starts")
  t.eqI32("nish compiles the claim", made.status, 0)

  const names = readdirSync(out)
    .expect("the output is there")
    .filter((name) => name.endsWith(".ll"))
  const texts = names.map((name): string => readTextOrNull(joinPath(out, name)) ?? "")
  let lines = 0
  for (const text of texts) {
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) {
        lines++
      }
    }
  }
  t.ok(`the modules are the size this is about: ${lines} lines`, lines > 50000)

  let bodies = 0
  const refused: string[] = []
  let params = "the function is in no module"
  const start = monotonicNanos()
  for (let i = 0; i < texts.length; i++) {
    const read = irTextRead(names[i], texts[i])
    if (read.isErr()) {
      t.eqStr(`${names[i]} is read`, read.error, "")
      continue
    }
    const m = read.value
    for (const fn of m.functions) {
      if (!fn.defined) {
        continue
      }
      const body = irBodyRead(m, fn)
      if (body.isErr()) {
        refused.push(body.error)
        continue
      }
      bodies++
      if (fn.sourceName === "quicVarintPut") {
        params = body.value.params.join(" ")
      }
    }
  }
  const took = monotonicNanos() - start
  t.eqStr("the function the claim is over is read", params, "buf at value size")
  t.ok(`so are the others: ${bodies} bodies`, bodies > 300)
  // The library's constant-time code has inline `asm`, and its byte search has vectors.
  t.ok(`but for a few: ${refused.join(", ")}`, refused.length === 5)
  t.ok(
    "which are refused by name",
    refused.every((why) => why.indexOf(": UNSUPPORTED ") > 0),
  )
  t.ok(`all in under 10 seconds: ${took / 1000000} ms`, took < LIMIT)
  t.ok("the directory is removed", runProcess(["rm", "-rf", dir], "", 10000).isOk())
  return t.done()
}
