import { Suite } from "nish/testing"
import { contractParse } from "../../../src/spec/contract/read"
import { Clause, Contract } from "../../../src/spec/contract/types"
import { gateComputedArg } from "../../../src/spec/gates/derive"

/** A vector of digest, cited to section 3 unless `source` says otherwise, `extra` its further fields (from ", "). */
const compTestDigest = (id: string, arg: string, expect: string, source: string, extra: string): string =>
  `{"kind": "vector", "id": "${id}", "title": "t", "covers": ["R3"], "source": ${source},
    "call": "digest", "args": [${arg}], "expect": ${expect}${extra}}`

/** A citation of section 3. */
const COMP_TEST_CITE: string = `{"cite": {"source": "rfc9999", "section": "3"}}`

/** The vector V under test: sign of key 01 and `inner`. */
const compTestV = (inner: string): string =>
  `{"kind": "vector", "id": "V", "title": "t", "covers": ["R3"], "source": ${COMP_TEST_CITE},
    "call": "sign", "args": [{"hex": "01"}, ${inner}], "expect": {"hex": "0e0f"}}`

/** A contract of digest, maybe and sign with V over `inner` and the vectors `sibs` (from ", "). */
const compTestContract = (inner: string, sibs: string): string => `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 9999},
  "target": {"module": "mini/sign"},
  "requirements": [{"id": "R3", "section": "3", "level": "MUST", "quote": "It MUST sign the digest."}],
  "functions": [
    {"name": "digest", "params": [{"name": "msg", "type": "bytes"}], "returns": "bytes"},
    {"name": "hash", "params": [{"name": "msg", "type": "bytes"}], "returns": "bytes"},
    {"name": "sign", "params": [{"name": "key", "type": "bytes"}, {"name": "h", "type": "bytes"}], "returns": "bytes"}
  ],
  "clauses": [${compTestV(inner)}${sibs}]
}`

/** The clause of a contract with an id, or its first. */
const compTestClause = (c: Contract, id: string): Clause => {
  for (const k of c.clauses) {
    if (k.id === id) {
      return k
    }
  }
  return c.clauses[0]
}

/** What gateComputedArg says of V's second argument ("" when it is checked). */
const compTestWhy = (inner: string, sibs: string): string => {
  const r = contractParse(compTestContract(inner, sibs), "c1")
  if (r.isErr()) {
    return `unparsed: ${r.error.join("; ")}`
  }
  const v = compTestClause(r.value, "V")
  const args = v.args
  if (args.length < 2) {
    return "no second argument"
  }
  const why = gateComputedArg(r.value.clauses, v, args[1])
  return why === null ? "" : why
}

/** The computed argument digest(02). */
const COMP_TEST_CALL: string = `{"call": "digest", "args": [{"hex": "02"}]}`

/** A cited digest(02) = 0c0d, `extra` its further fields. */
const compTestSib = (extra: string): string =>
  `, ${compTestDigest("D", `{"hex": "02"}`, `{"hex": "0c0d"}`, COMP_TEST_CITE, extra)}`

/** One row: V's second argument, its siblings, and what the gate says ("" when checked). */
class CompTestCase {
  /** The row's name. */
  name: string
  /** V's second argument. */
  inner: string
  /** The sibling vectors, each from ", ". */
  sibs: string
  /** The expected reason, "" when checked. */
  want: string
  /**
   * A row.
   *
   * @param name the row's name
   * @param inner V's second argument
   * @param sibs the sibling vectors
   * @param want the expected reason
   */
  constructor(name: string, inner: string, sibs: string, want: string) {
    this.name = name
    this.inner = inner
    this.sibs = sibs
    this.want = want
  }
}

/** The table. */
const compTestCases = (): CompTestCase[] => {
  const none = "V calls digest, and no vector citing a source gives digest's value for those arguments"
  const whole = "V calls digest, and no vector citing a source gives its value whole: "
  return [
    new CompTestCase("a literal argument is not computed", `{"hex": "0c0d"}`, "", ""),
    new CompTestCase("a cited sibling of the same args checks it", COMP_TEST_CALL, compTestSib(""), ""),
    new CompTestCase("no sibling", COMP_TEST_CALL, "", none),
    new CompTestCase(
      "a sibling of another function",
      COMP_TEST_CALL,
      `, {"kind": "vector", "id": "H", "title": "t", "covers": ["R3"], "source": ${COMP_TEST_CITE},
        "call": "hash", "args": [{"hex": "02"}], "expect": {"hex": "0c0d"}}`,
      none,
    ),
    new CompTestCase(
      "a sibling whose value the spec, not a cited source, gives",
      COMP_TEST_CALL,
      `, ${compTestDigest("D", `{"hex": "02"}`, `{"hex": "0c0d"}`, `{"spec": "3"}`, "")}`,
      none,
    ),
    new CompTestCase(
      "a sibling on other args",
      COMP_TEST_CALL,
      `, ${compTestDigest("D", `{"hex": "03"}`, `{"hex": "0c0d"}`, COMP_TEST_CITE, "")}`,
      "V calls digest on other arguments than D, so no cited value vouches for it",
    ),
    new CompTestCase(
      "a sibling on a longer arg",
      COMP_TEST_CALL,
      `, ${compTestDigest("D", `{"hex": "0203"}`, `{"hex": "0c0d"}`, COMP_TEST_CITE, "")}`,
      "V calls digest on other arguments than D, so no cited value vouches for it",
    ),
    new CompTestCase(
      "the same bytes as ascii are the same args",
      `{"call": "digest", "args": [{"ascii": "a"}]}`,
      `, ${compTestDigest("D", `{"hex": "61"}`, `{"hex": "0c0d"}`, COMP_TEST_CITE, "")}`,
      "",
    ),
    new CompTestCase(
      "a truncated sibling",
      COMP_TEST_CALL,
      compTestSib(`, "truncate": {"bytes": 1}`),
      `${whole}D compares only the first 1 bytes of its result, so its expected value is not digest's`,
    ),
    new CompTestCase(
      "an iterated sibling",
      COMP_TEST_CALL,
      compTestSib(
        `, "iterate": {"count": 2, "names": ["msg"], "next": [{"call": "digest", "args": [{"var": "msg"}]}]}`,
      ),
      `${whole}D iterates its call 2 times, so its expected value is not digest's`,
    ),
    new CompTestCase(
      "a toleranced sibling",
      COMP_TEST_CALL,
      compTestSib(`, "tolerance": {"ulps": 1, "section": "3", "quote": "It MUST sign the digest."}`),
      `${whole}D allows a tolerance, so its expected value is not digest's`,
    ),
    new CompTestCase(
      "a sibling expecting null",
      COMP_TEST_CALL,
      `, ${compTestDigest("D", `{"hex": "02"}`, `{"null": true}`, COMP_TEST_CITE, "")}`,
      `${whole}D expects null, and unwrap of null is never digest's value`,
    ),
    new CompTestCase(
      "a truncated sibling and a whole one",
      COMP_TEST_CALL,
      `${compTestSib(`, "truncate": {"bytes": 1}`)}, ${compTestDigest("E", `{"hex": "02"}`, `{"hex": "0c0d"}`, COMP_TEST_CITE, "")}`,
      "",
    ),
    new CompTestCase(
      "a truncated sibling and one on other args",
      COMP_TEST_CALL,
      `${compTestSib(`, "truncate": {"bytes": 1}`)}, ${compTestDigest("E", `{"hex": "03"}`, `{"hex": "0c0d"}`, COMP_TEST_CITE, "")}`,
      `${whole}D compares only the first 1 bytes of its result, so its expected value is not digest's`,
    ),
  ]
}

export function main(): i32 {
  const t = new Suite("spec/gates computed args")
  for (const c of compTestCases()) {
    t.eqStr(c.name, compTestWhy(c.inner, c.sibs), c.want)
  }
  return t.done()
}
