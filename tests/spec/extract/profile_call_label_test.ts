import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { contractParse } from "../../../src/spec/contract/read"
import { contractWrite } from "../../../src/spec/contract/write"
import { ProfileRefusal, ProfileRfcs, profileRead } from "../../../src/spec/profile/profile"
import { rfcParse } from "../../../src/spec/source/rfc"
import { xmlDocParse } from "../../../src/spec/xml/doc"

// A Markdown cell may label a vector with the call RFC 7914 Section 11
// prints, `PBKDF2-HMAC-SHA-256 (P="passwd", S="salt", c=1, dkLen=64)`. It
// reads to the contract the JSON form holds, byte for byte, and a malformed
// call group is refused at its cell.

const PROFILE_CL_XML: string = "tests/fixtures/rfc7914/specs/rfc7914-pbkdf2.xml"
const PROFILE_CL_JSON: string = "tests/cli/check-rfc7914-wrapped/contracts/rfc7914-pbkdf2.json"
const PROFILE_CL_LABEL: string = 'PBKDF2-HMAC-SHA-256 (P="passwd", S="salt", c=1, dkLen=64)'

/** RFC 7914's excerpt, the RFC the fixture cites. */
const profileClTestRfcs = (): ProfileRfcs => {
  const r = new ProfileRfcs()
  r.docs.set(7914, rfcParse(readFileSyncOrNull("tests/fixtures/rfc7914/rfcs/rfc7914.txt") ?? ""))
  return r
}

/** The contract `xml` reads to, written; its refusals, each `line message`, when refused. */
const profileClTestWrite = (xml: string): string => {
  const doc = xmlDocParse(xml)
  if (doc.isErr()) {
    return `xml ${doc.error.line} ${doc.error.message}`
  }
  const r = profileRead(doc.value, "specs/rfc7914-pbkdf2.xml", null, profileClTestRfcs())
  if (r.isErr()) {
    return r.error.map((f: ProfileRefusal): string => `${f.line} ${f.message}`).join("\n")
  }
  return contractWrite(r.value.contract)
}

export const main = (): i32 => {
  const t = new Suite("spec/extract profile call labels")
  const xml = readFileSyncOrNull(PROFILE_CL_XML) ?? ""
  const json = readFileSyncOrNull(PROFILE_CL_JSON) ?? ""
  t.ok("the fixture spec is read", xml.indexOf(PROFILE_CL_LABEL) >= 0)

  // The JSON form's first two clauses are the vectors the Markdown spec writes.
  const form = contractParse(json, PROFILE_CL_JSON)
  if (form.isErr()) {
    t.fail("the JSON form parses", form.error.join("; "))
  } else {
    const c = form.value
    c.clauses = c.clauses.slice(0, 2)
    c.schema = null
    // `spec extract` pins the RFC's file after the profile reads it.
    c.source.sha256 = null
    const decls = c.sources ?? []
    for (let i = 0; i < decls.length; i++) {
      decls[i].file = null
      decls[i].sha256 = null
    }
    t.eqStr("a Markdown call label reads to the JSON form's contract", profileClTestWrite(xml), contractWrite(c))
  }

  // A malformed call group is refused at its row, not read as another literal.
  const bad: string[][] = [
    ['(P="passwd", S="salt", c=1, dkLen=64)', '(P="passwd, S="salt", c=1, dkLen=64)', "a call label's group is"],
    ['(P="passwd", S="salt", c=1, dkLen=64)', '(P="passwd", P="salt", c=1, dkLen=64)', "names `P` twice"],
    ['(P="passwd", S="salt", c=1, dkLen=64)', '(P="passwd", S="salt",c=1, dkLen=64)', "a call label's group is"],
  ]
  for (let i = 0; i < bad.length; i++) {
    const got = profileClTestWrite(replaceAll(xml, bad[i][0], bad[i][1]))
    t.ok(`the label ${bad[i][1]} is refused at line 25: ${got}`, got.indexOf(`25 `) === 0 && got.indexOf(bad[i][2]) > 0)
  }
  return t.done()
}
