import { JSON_VALUE_ARRAY, JSON_VALUE_OBJECT } from "nish/json-value"
import { Suite } from "nish/testing"
import { jsonIntMember, jsonMember, newJsonDocument, parseJson } from "../../../src/core/json"
import { LITERALS_MAX_REPEAT } from "../../../src/spec/contract/literals"

/**
 * The `repeat` bounds of `$defs.literal` in `schemas/rfc-contract.json`, read
 * from the one `anyOf` branch that declares it, so a moved key fails.
 */
const repeatSchemaBounds = (): Result<i64[], string> => {
  const doc = newJsonDocument()
  const root = parseJson(
    doc,
    readFileSync("schemas/rfc-contract.json").unwrapOr(""),
    "schemas/rfc-contract.json",
  ).orReturn()
  const defs = jsonMember(doc, root, "$defs", JSON_VALUE_OBJECT).orReturn()
  const literal = jsonMember(doc, defs, "literal", JSON_VALUE_OBJECT).orReturn()
  const any = jsonMember(doc, literal, "anyOf", JSON_VALUE_ARRAY).orReturn()
  const out: i64[] = []
  for (let i = 0; i < doc.length(any); i++) {
    const branch = doc.at(any, i)
    const props = doc.get(branch, "properties")
    if (doc.kind(props) !== JSON_VALUE_OBJECT || doc.kind(doc.get(props, "repeat")) !== JSON_VALUE_OBJECT) {
      continue
    }
    const repeat = jsonMember(doc, props, "repeat", JSON_VALUE_OBJECT).orReturn()
    out.push(jsonIntMember(doc, repeat, "minimum").orReturn())
    out.push(jsonIntMember(doc, repeat, "maximum").orReturn())
  }
  return Ok(out)
}

/**
 * The contract schema bounds a literal's `repeat` to 1 through
 * `LITERALS_MAX_REPEAT`, the range the extractor accepts.
 */
export const main = (): i32 => {
  const t = new Suite("spec/contract repeat schema")
  const bounds = repeatSchemaBounds()
  t.eqStr("schema: repeat's bounds are read", bounds.isErr() ? bounds.error : "read", "read")
  if (bounds.isErr()) {
    return t.done()
  }
  t.eqI64("schema: one branch declares repeat", toI64(bounds.value.length), toI64(2))
  if (bounds.value.length !== 2) {
    return t.done()
  }
  t.eqI64("schema: repeat minimum", bounds.value[0], toI64(1))
  t.eqI64("schema: repeat maximum is LITERALS_MAX_REPEAT", bounds.value[1], toI64(LITERALS_MAX_REPEAT))
  return t.done()
}
