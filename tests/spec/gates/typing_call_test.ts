import { Suite } from "nish/testing"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateTyping } from "../../../src/spec/gates/typing"

/** A contract whose one vector V calls `call` with key 01 and the computed argument `inner`. */
const typCallContract = (call: string, inner: string): string => `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 9999},
  "target": {"module": "mini/sign"},
  "requirements": [{"id": "R3", "section": "3", "level": "MUST", "quote": "Q"}],
  "functions": [
    {"name": "digest", "params": [{"name": "msg", "type": "bytes"}], "returns": "bytes"},
    {"name": "count", "params": [{"name": "msg", "type": "bytes"}], "returns": "i32"},
    {"name": "maybe", "params": [{"name": "msg", "type": "bytes"}], "returns": "bytes?"},
    {"name": "seal", "params": [{"name": "msg", "type": "bytes"}], "returns": "secret-bytes"},
    {"name": "ref", "module": "nish/ref", "params": [{"name": "msg", "type": "bytes"}], "returns": "bytes"},
    {"name": "into", "params": [{"name": "msg", "type": "bytes"}], "returns": "bytes", "out": {"at": 1, "capacity": "8"}},
    {"name": "sign", "params": [{"name": "key", "type": "bytes"}, {"name": "h", "type": "bytes"}], "returns": "bytes"},
    {"name": "pick", "params": [{"name": "key", "type": "bytes"}, {"name": "h", "type": "bytes?"}], "returns": "bytes"},
    {"name": "keyed", "params": [{"name": "key", "type": "bytes"}, {"name": "h", "type": "secret-bytes"}], "returns": "bytes"}
  ],
  "clauses": [
    {"kind": "vector", "id": "V", "title": "t", "covers": ["R3"], "source": {"cite": {"section": "3"}},
     "call": "${call}", "args": [{"hex": "01"}, ${inner}], "expect": {"hex": "0e0f"}}
  ]
}`

/** What the typing gate says of V, its errors joined, or why the contract did not parse. */
const typCallWhy = (call: string, inner: string): string => {
  const r = contractParse(typCallContract(call, inner), "c1")
  if (r.isErr()) {
    return `unparsed: ${r.error.join("; ")}`
  }
  const ctx = new CheckContext("contracts/c1.json", ".")
  ctx.contract = r.value
  const out: string[] = []
  for (const e of gateTyping(ctx)) {
    if (e.startsWith("V: ")) {
      out.push(e)
    }
  }
  return out.join("\n")
}

/** A call of `name` on `args`, as JSON. */
const typCall = (name: string, args: string): string => `{"call": "${name}", "args": [${args}]}`

/** The table: the vector's function, its computed argument, and the gate's errors ("" for none). */
class TypCallRows {
  /** Each row's name. */
  names: string[] = []
  /** Each row's function. */
  calls: string[] = []
  /** Each row's computed argument. */
  inners: string[] = []
  /** Each row's errors. */
  wants: string[] = []
}

/** Adds a row. */
const typCallRow = (rows: TypCallRows, name: string, call: string, inner: string, want: string): void => {
  rows.names.push(name)
  rows.calls.push(call)
  rows.inners.push(inner)
  rows.wants.push(want)
}

export const main = (): i32 => {
  const t = new Suite("spec/gates/typing computed args")
  const rows = new TypCallRows()
  const h = `{"hex": "02"}`
  typCallRow(rows, "a plain function returning the parameter's type", "sign", typCall("digest", h), "")
  typCallRow(rows, "an unknown function", "sign", typCall("nope", h), 'V: args[1]: unknown function "nope"')
  typCallRow(
    rows,
    "a reference function",
    "sign",
    typCall("ref", h),
    "V: args[1]: ref is a reference function; a computed argument calls the module under test",
  )
  typCallRow(
    rows,
    "a function with an out-buffer",
    "sign",
    typCall("into", h),
    "V: args[1]: into writes an out-buffer, makes an object or projects one",
  )
  typCallRow(
    rows,
    "another return type",
    "sign",
    typCall("count", h),
    "V: args[1]: count returns i32, and the parameter wants bytes",
  )
  typCallRow(
    rows,
    "an optional result for a plain parameter",
    "sign",
    typCall("maybe", h),
    "V: args[1]: maybe returns bytes?, and the parameter wants bytes",
  )
  typCallRow(
    rows,
    "an optional parameter",
    "pick",
    typCall("maybe", h),
    "V: args[1]: a computed argument fills a plain parameter, not bytes?",
  )
  typCallRow(
    rows,
    "a secret parameter",
    "keyed",
    typCall("seal", h),
    "V: args[1]: a computed argument fills a plain parameter, not secret-bytes",
  )
  typCallRow(
    rows,
    "too many arguments",
    "sign",
    typCall("digest", `${h}, ${h}`),
    "V: args[1]: digest takes 1 argument(s), got 2",
  )
  typCallRow(rows, "too few arguments", "sign", typCall("digest", ""), "V: args[1]: digest takes 1 argument(s), got 0")
  typCallRow(
    rows,
    "an inner argument of another type",
    "sign",
    typCall("digest", `{"int": 7}`),
    "V: args[1].args[0]: digest(msg) wants bytes, got i32",
  )
  const names = rows.names
  const calls = rows.calls
  const inners = rows.inners
  const wants = rows.wants
  for (let i = 0; i < names.length && i < calls.length && i < inners.length && i < wants.length; i++) {
    t.eqStr(names[i], typCallWhy(calls[i], inners[i]), wants[i])
  }
  return t.done()
}
