import { Suite } from "nish/testing"
import {
  outJsonArray,
  outJsonBool,
  outJsonInt,
  outJsonNull,
  outJsonObject,
  outJsonQuote,
  outJsonRender,
  outJsonString,
  outJsonStrings,
} from "../../src/core/outjson"

export const main = (): i32 => {
  const t = new Suite("core/outjson")
  t.eqStr("outJsonQuote escapes", outJsonQuote('a"b\\c\nd'), '"a\\"b\\\\c\\nd"')
  t.eqStr("outJsonQuote control", outJsonQuote("\u0001"), '"\\u0001"')
  t.eqStr("outJsonRender string", outJsonRender(outJsonString("x")), '"x"')
  t.eqStr("outJsonRender bool", outJsonRender(outJsonBool(true)), "true")
  t.eqStr("outJsonRender false", outJsonRender(outJsonBool(false)), "false")
  t.eqStr("outJsonRender int", outJsonRender(outJsonInt(-3)), "-3")
  t.eqStr("outJsonRender null", outJsonRender(outJsonNull()), "null")
  t.eqStr("outJsonRender empty array", outJsonRender(outJsonArray()), "[]")
  t.eqStr("outJsonRender empty object", outJsonRender(outJsonObject()), "{}")
  const items: string[] = ["a", "b"]
  const v = outJsonObject().put("n", outJsonBool(true)).put("xs", outJsonStrings(items))
  t.eqStr("outJsonRender nested", outJsonRender(v), '{\n  "n": true,\n  "xs": [\n    "a",\n    "b"\n  ]\n}')
  return t.done()
}
