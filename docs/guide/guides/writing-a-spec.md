# Writing a spec

A spec is a [kramdown-rfc](https://github.com/cabo/kramdown-rfc) markdown
file under `specs/`. vector reads a fixed set of constructs from it, called
the **profile**, and refuses everything else it cannot read. This page lists
what a spec may say and what each construct becomes in the contract.
[From a spec to a contract](spec-to-contract.md) covers building and
extracting it.

Two fixtures are worth keeping open while you write:
[`tests/fixtures/profile/profile-hex.md`][profile-hex] uses every construct,
and [`tests/fixtures/kramdown/SURVIVAL.md`][survival] records what each one
becomes in the XML.

## The profile

| Contract field | Markdown | XML |
|---|---|---|
| `contract` | `docname: draft-<name>-00` in the front matter; `<name>` must be the file's basename | `<rfc docName="draft-<name>-00">` |
| `source.rfc`, an RFC as the main source | `keyword: [vector-main-RFC<N>]` in the front matter, with RFC<N> under `normative:` | `<keyword>vector-main-RFC<N></keyword>` in `<front>` |
| `target.module`, the signatures | one `~~~ ts-interface` block (see [Signatures](#signatures)) | `<sourcecode type="ts-interface">` |
| a requirement (`MUST` … `MAY`) | a paragraph holding one BCP 14 sentence, at one level, then `{: #R-ID}` on the next line | `<t anchor="R-ID">` with `<bcp14>` |
| a requirement (`DEFINITION`) | a paragraph starting `Definition: `, with no BCP 14 keyword, then `{: #R-ID}` | `<t anchor="R-ID">Definition: …</t>` |
| a requirement quoting an RFC | a blockquote whose last line is `{{Section N of RFCx}}`, then `{: #R-ID gi="blockquote"}` | `<blockquote anchor="R-ID">`, the `<xref section>` last |
| an exclusion | a paragraph starting `Untested: ` right after a requirement, an unanchored BCP 14 paragraph, or an unanchored RFC blockquote (`{: gi="blockquote"}`) | the next sibling `<t>Untested: …</t>` |
| a requirement's `note` | a paragraph starting `Note: ` right after the requirement | the next sibling `<t>Note: …</t>` |
| a property | a `~~~ ts-property` block (see [Properties](#properties)) | `<sourcecode type="ts-property">` |
| the vectors | one table, header exactly `Id \| Call \| Expected \| Covers \| Source \| Title` | `<table>` |
| a vector's `tolerance` | a paragraph `Tolerance: V1 ulps 1, {{Section N of RFCx}}: "quote"` (or `abs 1e-9`) right after the vector table or another `Tolerance:` paragraph (see [Tolerances](#tolerances)) | the next sibling `<t>Tolerance: …</t>` |
| a vector's `iterate` | a paragraph `Iterate: V1 1,000 times, (k, u) <- (f(k, u), k)` in the run after the vector table, among its `Tolerance:` paragraphs (see [Iterations](#iterations)) | the next sibling `<t>Iterate: … &lt;- …</t>` |
| a vector's `truncate` | a paragraph `Truncate: V1 to 128 bits` (or `to 16 bytes`) in the same run after the vector table (see [Truncations](#truncations)) | the next sibling `<t>Truncate: …</t>` |
| a concat part's `format` | a paragraph `Format: V1 expect.concat[0] is 04, <reason>` or `…, {{Section 2.2 of EC-SPKI}}` in the same run (see [Byte parts](#byte-parts)) | the next sibling `<t>Format: …</t>` |
| a vector's `tail` | a paragraph `Tail: V1 expect is the last 16 bytes of the value args[0] is printed in, <reason>` in the same run (see [Byte parts](#byte-parts)) | the next sibling `<t>Tail: …</t>` |
| a sequence, several calls on one object | consecutive rows of the vector table: `new C(…)`, then a row per `.method(…)` call (see [Sequences](#sequences)) | rows of the `<table>` |
| an `outOfScope` export | a paragraph `Out of scope: <export>, <the reason no clause tests it>`, anywhere in the body | `<t>Out of scope: …</t>` |
| a requirement's or vector's `section` | the enclosing numbered section (`--- back` gives appendices A, B, …) | the section number `xml2rfc` gives |

### Signatures

The `~~~ ts-interface` block's first line is `// module: <root>/<path>`,
followed by `export function f(…): T` or `export const f = (…): T` lines.
After a later `// module: <root>/<other>` line come reference functions
(each recorded with its `module`) that properties may call.

- The module under test declares at least one function before any other
  module line.
- A module line is a line comment of one module after the previous
  signature. A comment of any other style or case whose text starts
  `module:` or `module <root>/` (`/* Module: … */`, `/// module: …`) is
  refused, and so is a module line inside a signature.
- A vector's Call names a function of the module under test, and a
  property's assertion calls at least one. A clause that calls only
  reference functions is refused.

### Requirements

- An id matches `[A-Za-z0-9][A-Za-z0-9._-]*`.
- Each anchored paragraph holds exactly one BCP 14 sentence, at one level.
  `X MUST a. Y MUST b.` under one anchor is refused: give each sentence its
  own anchor, and split `MUST … SHOULD` into two sentences.
- In an unnumbered section (`{: numbered="false"}` on the line after the
  heading), a requirement of this spec, an exclusion of an unanchored
  sentence and a vector table are refused, because they have no section
  number to record. A requirement quoting an RFC is accepted there, since it
  records the RFC's section.
- A quoted requirement must appear verbatim in that section of the RFC.

### Completeness

Every BCP 14 sentence is in a requirement, or excluded by the `Untested:`
paragraph after it.

- An `Untested:` paragraph that follows nothing it can exclude is refused.
- A `MUST`, `MUST NOT`, `SHALL`, `SHALL NOT`, `REQUIRED` or `DEFINITION`
  requirement that no clause covers is refused. A `SHOULD`, `SHOULD NOT`,
  `RECOMMENDED` or `NOT RECOMMENDED` one is a warning, which leaves the exit
  code alone; a `MAY` or `OPTIONAL` one is neither.
- A requirement followed by `Untested:` is an exclusion, not a requirement:
  no vector's Covers and no property may name it. The reason is the rest of
  the paragraph, kept whole, including any `Checked by: …`.
- The `{::boilerplate bcp14-tagged}` key-words paragraph is skipped. Put it
  first in `# Introduction`.
- A `Note: ` paragraph that follows no requirement is refused.

### An RFC as the main source

The front-matter keyword `vector-main-RFC<N>` makes RFC N the spec's main
source. The contract then takes the RFC form: `source.rfc` is N,
`source.sha256` is the RFC's, and the spec is not a `sources[]` entry
unless a vector's Source is a command (see below).

- Completeness runs over the RFC: every `MUST`, `MUST NOT`, `SHALL`,
  `SHALL NOT` and `REQUIRED` sentence of RFC N must be quoted in a
  requirement or in an excluded blockquote. A miss names the RFC section
  (`Section 2 of RFC9990: MUST NOT sentence is neither a requirement nor an
  exclusion`). A `SHOULD`, `SHOULD NOT`, `RECOMMENDED` or `NOT RECOMMENDED`
  one is a warning in the same words. Quote it, or exclude it with the reason,
  to clear it.
- Everything a requirement holds must be RFC text. A `Definition:`
  paragraph, an anchored BCP 14 paragraph, an excluded paragraph, a vector
  Source naming a section of the spec, and any BCP 14 sentence of the spec's
  own are refused. The one vector Source that names a section through
  `spec` is the result citation, `{{Section N of RFCx}}; result {{Section M
  of RFCx}}` with both sections of RFC N, which extracts to `"source":
  {"spec": "M"}, "section": "N"` (see [When a section states `null`, `true`
  or `false`](#when-a-section-states-null-true-or-false)).
- A vector whose Source is a command has its args in the spec's own
  section that holds its table, not in RFC N's section of that number. The
  spec is then declared first among `sources[]` (path
  `../specs/<name>.xml`, pinned by its own `sha256`, so `check` refuses a
  spec edited since extraction), and the vector records it as `"sectionSource":
  "<name>"` beside `"section"`, so `extract` and `check` both look for the
  args there. An arg the section does not print is refused as `not printed
  in <name> §N ("Title")`. The spec's own text still binds nothing:
  completeness runs over RFC N only. Its id is the spec's name, so a spec
  named `rfc<N>` for an RFC it cites is refused (`contract "rfc4648" is the
  source id of RFC4648, which the spec cites; give the spec another
  docName`).
- A spec has one such key. A misspelt key, an RFC not under `normative:`,
  and an RFC nothing cites are refused.
- The RFC may be `.xml` or `.txt`; [`tests/fixtures/rfc-main/`][rfc-main]
  has both. `specs/rfc5869-hkdf-sha256.md`,
  `specs/rfc7748-x25519.md`, `specs/rfc8032-ed25519.md` and
  `specs/rfc8439-chacha20-poly1305.md` are the committed profiles.

Such a contract records the RFC, not the spec, so `spec check
contracts/<name>.json` reads the RFC from its recorded file, and `--spec
rfcs/rfc<N>.txt` names that same file. `--spec` names the main source, so
`--spec specs/<name>.xml` is refused, and `check` exits 1:

```text
  ✘ fidelity sources: --spec specs/<name>.xml is not rfcs/rfc<N>.txt, the main source the contract records
```

To check that the contract is exactly what the profile extracts to, run
`spec extract specs/<name>.xml -o contracts/<name>.json --check` (see
[`spec extract --check`](spec-to-contract.md)).

### Vectors

Call and Expected are each a single code span. Covers lists requirement ids,
comma-separated, with no repeats. Title is required. The Source cell says
where the expected value comes from:

| Source cell | Contract source |
|---|---|
| `{{Section N of RFCx}}` | `cite`, section N of that RFC |
| `{{Section N of RFCx}}, Test Vector #K` | `cite`, section N of that RFC, `case` `Test Vector #K`: the values must all be printed in that one test case (K from 1, no leading zero; any other text after the section is refused) |
| `{{Section N of RFCx}}; result {{Section M of RFCx}}` | `spec`, section M, with section N for the args: the inputs are printed in section N and the `null`, `true` or `false` expected value is supported by section M, as [stated](#when-a-section-states-null-true-or-false) or [derived](#when-a-property-derives-the-result). Both are sections of the main RFC, M is not N, both are written as section references (not anchors or code spans), and nothing may follow |
| `{{anchor}}`, a numbered section of this spec | `spec` for a `null` or `bool` expected value; otherwise `cite`, that section, which must print the value |
| a single code span, `` `python3 -c '…'` `` | `command`, with the table's section for the args (in a main-RFC spec, the spec's own section, through `sectionSource`); the expected value is bytes (printed as hex), a string, an integer, a bool or `null`, which the command prints as `true`, `false` or `null`; an `f64` or word-array value is refused, as it has no one printed form |

The Call cell is `f(arg, …)`: as many arguments as `f` has parameters, each
of its parameter's type. The Expected cell must be of `f`'s return type.

### Tolerances

An `f64` result is compared bit for bit unless its vector has a tolerance.
Give one in a paragraph of its own, in a run directly after the vector
table, one paragraph per vector:

```md
Tolerance: V1 ulps 1, {{Section 5 of RFC9999}}: "the result is correctly rounded to within 1 ulp"

Tolerance: V2 abs 1e-9, {{accuracy}}: "within 1e-9 of half its argument"
```

- The words before the citation are the vector's id, the kind and the
  value, then a comma. The kind is `ulps`, a whole number from 1 to
  9007199254740991 units in the last place, or `abs`, a decimal greater than
  0 (`1e-9`, `0.5`) that stays finite as an f64.
- The citation is the section that allows the tolerance: `{{Section N of
  RFCx}}`, or `{{anchor}}` for a numbered section of this spec, but not the
  section holding the table (the quote would be found in the `Tolerance:`
  paragraph itself). In a spec whose main source is an RFC, only the RFC can
  be cited.
- After the citation comes `: ` and the sentence that allows it, in double
  quotes. It must appear in the cited section; extract's fidelity gate
  refuses it at the paragraph's line otherwise.
- The vector must be in the table, have one tolerance at most, and call a
  function that returns `f64`.

A `Tolerance:` paragraph anywhere else, or after a table that is not the
vector table, is refused.

### Iterations

Some RFCs print a vector that runs the function over and over, feeding each
result back in: RFC 7748 Section 5.2 gives X25519 after 1 and 1,000 and
1,000,000 rounds. Give such a row its own paragraph, in the run directly
after the vector table, mixed freely with its `Tolerance:` paragraphs:

```md
Iterate: 5.2-ITER-1000 1,000 times, (k, u) <- (x25519(k, u), k)

Iterate: 5.2-ITER-1M 1000000 times, slow, (k, u) ← (x25519(k, u), k)
```

- The row's Call holds the arguments of the first round, and its Expected
  holds the value after the last.
- The words before the tuple are the vector's id, the count and `times,`.
  The count is a whole number from 1 to 1,000,000,000 in digits, grouped in
  threes by commas (`1,000`) or not at all (`1000`): `1,00`, `01000`, `0`,
  `-1` and `1e3` are refused.
- `slow,` may follow `times,`, and nothing else may.
- The names come first, one per parameter of the row's function, then `<-`
  (or `←`), then the next round's arguments, one per name. Each is a name,
  or the row's call on the names in their order. With one parameter, the
  parentheses may be dropped: `x <- f(x)`.
- The vector must be in the table and iterated once at most, and an
  iterated vector has no tolerance.
- Extract's fidelity gate refuses the row when its section does not print
  the count, when the Expected value is not printed there, or when the
  Expected label counts other rounds (`After 1,000 iterations` on a vector
  iterated 2,000 times).

An `Iterate:` paragraph anywhere else, or after a table that is not the
vector table, is refused.

### Truncations

Some RFCs print only the start of a result: RFC 4231 Section 4.6 gives
HMAC-SHA-256 "truncated to 128 bits". Write the row with the printed,
truncated value as its Expected, and give it a paragraph in the run directly
after the vector table, mixed freely with its `Tolerance:` and `Iterate:`
paragraphs:

```md
| 4.6-256 | `hmacSha256(Key = 0c0c…0c0c, Data = 5465…6f6e)` | `HMAC-SHA-256 = a3b6167473100ee06e0c796c2955552b` | R-TRUNC | {{Section 4.6 of HMAC}} | RFC 4231 4.6: Test Case 5, HMAC-SHA-256 truncated to 128 bits |

Truncate: 4.6-256 to 128 bits
```

(The row's hex is shortened here; see `tests/fixtures/profile/profile-truncate.md`.)

- The paragraph reads `Truncate: <id> to <N> bits` or `Truncate: <id> to <N>
  bytes`, and nothing else. N is a whole number of at least 1 in digits,
  with no leading zero or commas; a length in bits is a multiple of 8, and
  the length is 65,536 bytes at most.
- The vector must be in the table and truncated once at most, and its
  function must return bytes (`u8[]`).
- The Expected is the whole truncated result: a 16-byte Expected with
  `to 96 bits` is refused (`4.6-256's Expected is 16 bytes (128 bits), but
  Truncate: keeps 12 bytes (96 bits); the Expected is the whole truncated
  result`), and so is a shorter one.
- A truncated vector has no tolerance and is not iterated.
- Extract's fidelity gate refuses the row when its section does not print
  the length with the paragraph's unit (`to 16 bytes` against a section
  that says `128 bits`), or when the row's values are not printed there.

The generated test compares the first N bytes of the result with the
Expected, and fails a result shorter than that rather than comparing what
there is.

A `Truncate:` paragraph anywhere else, or after a table that is not the
vector table, is refused.

### Computed arguments

An RFC sometimes gives an input as another function's output: "the
signature of SHA-256("sample")". Write that argument as the call:

```md
| 3-DIGEST | `digest(MESSAGE = 02)` | `DIGEST = 0c0d` | R-SIGN | {{Section 3 of MINI}} | the digest of the message |
| 3-SIGN | `sign(KEY = 01, digest(MESSAGE = 02))` | `SIGNATURE = 0e0f` | R-SIGN | {{Section 3 of MINI}} | the message signed through its digest |
```

(From `tests/fixtures/computed-args/`.)

- The callee is a function of the module under test (not a reference
  function), with no out buffer, object or projection, and it returns
  exactly the parameter's type. The parameter is neither optional nor
  `secret-*`. The call's own arguments are literals of its parameters'
  types: a call does not nest, and is refused in Expected and in `concat`.
- `spec check` checks it only when a sibling vector citing a source calls
  the same function on the same arguments, each computed as the sampler
  computes it, and expects a value compared whole. A sibling that is
  truncated, iterated or toleranced, or that expects `null`, does not
  vouch for it; nor does one on other arguments (`3-SIGN calls digest on
  other arguments than 3-DIGEST, so no cited value vouches for it`).
- The generated test calls the function, so a broken `digest` fails both
  rows.

### Byte parts

A vector's values are whole printed values. Two paragraphs, in the same run
after the vector table, take a value apart where the RFC's print and the
function's bytes differ.

**A format constant** is a byte the RFC never prints, such as the `04` SEC1
puts before an uncompressed point (RFC 6979 §A.2.5 prints only `Ux` and
`Uy`):

```md
| P256-PUB | `p256Public(x = c9af…6721)` | `concat([04], Ux = 60fe…9fb6, Uy = 7903…2299)` | R-PUB | {{Section A.2.5 of ECDSA}} | the public key, SEC1 uncompressed |

Format: P256-PUB expect.concat[0] is 04, SEC1 prefixes an uncompressed point with 04
```

- The paragraph reads `Format: <id> <path> is <hex>, <reason>`, where the
  path is `expect.concat[<j>]` or `args[<i>].concat[<j>]`, and the reason is
  not empty.
- The part is an unlabelled hex part of a `concat`, not a run, and its hex is
  the paragraph's (`P256-PUB's expect.concat[0] is 04, not 05`).
- A concat has one format part at most, and another part of it must be
  printed in the cited section and bound there: a format part beside only
  unchecked parts is refused (`… is a format constant beside no value
  printed in …`).
- The contract records the reason as the part's `format`, and `spec check`
  reports it as evidence.

When another RFC prints the constant, cite that section instead of giving a
reason (RFC 5480 §2.2 says the uncompressed form is indicated by `0x04`):

```md
Format: P256-PUB expect.concat[0] is 04, {{Section 2.2 of EC-SPKI}}
```

- The citation is the whole reason: one `{{Section N of X}}`, alone after
  the comma, naming a section of an RFC with a `<reference>`. Words before
  it, text or a period after it, a second citation, or a cite with no
  section make the paragraph a plain reason, whose text is the cite's (`why,
  Section 2.2 of [EC-SPKI]`).
- That RFC becomes a source of the contract, pinned by SHA-256 as any other
  is. A cite of the spec's own RFC names no source. The cited section, its
  subsections included, must print the constant: as a `0x04` token in its
  prose, or as a whole value of a dump. A longer token (`0x0400`) or a bare
  `04` does not count (`rfc5480 §2.1 ("…") does not print the format
  constant 04, …`).
- Only a vector's arguments and expect may cite, where fidelity checks it; a
  property's concat may not (`a cited format constant stands in a vector's
  args or expect, …`).
- The contract records the citation as the part's `formatCite`, and `spec
  check` reports `cites rfc5480 §2.2` as evidence; its JSON adds the `cite`.

**A tail** is a value the RFC prints whole that the function takes apart,
such as the Retry packet of RFC 9001 §A.4, whose last 16 bytes are its
integrity tag:

```md
| A.4-RETRY | `retryTag(value is not included in the final Retry packet = ff000000010008f067a5502a4262b5746f6b656e)` | `[04 a2 65 ba 2e ff 4d 82 90 58 fb 3f 0f 24 96 ba]` | R-RETRY | {{Section A.4 of QUIC-TLS}} | RFC 9001 A.4: the Retry packet's integrity tag |

Tail: A.4-RETRY expect is the last 16 bytes of the value args[0] is printed in, the Retry Integrity Tag ends the Retry packet
```

- The paragraph reads `Tail: <id> expect is the last <N> bytes of the value
  args[<i>] is printed in, <reason>`. N is at least 1, in digits with no
  leading zero, and 65,536 at most; a vector has one tail at most.
- The argument and the expect are both hex, neither unchecked, and the
  expect has no label: the argument's label finds the value.
- The argument is not empty, and the expect is exactly N bytes (`the expect
  is 16 bytes, not the last 15 bytes the tail names`).
- The argument followed by the expect must be one whole value the cited
  section prints, placed and paired as any other value is; otherwise it is
  refused (`the 36-byte tail is not printed in …`).
- The vector's Source is a cite, and it has no tolerance, truncation or
  iteration.

`tests/fixtures/byte-parts/` holds both. A `Format:` or `Tail:` paragraph
anywhere else, or after a table that is not the vector table, is refused.

### The whole spec

- At least one requirement, and at least one vector row or property.
- Every `{{…}}` has a reference, and every cited RFC section exists.
- Each property calls a function under test.
- A function's name may not collide with a name the generated test uses
  itself, or with a ts-property operation.
- An `Out of scope:` paragraph names an export of the module and gives a
  reason after a comma. The name is an identifier, not a function under test
  or one a property calls, and appears in one such paragraph; the reason is
  not empty and uses no BCP 14 keyword (quote one, `"MUST"`, to name it).
  The name is not checked against the module, so a misspelt one excuses
  nothing. [`spec exports`](pr-gates.md#exports) then reports a change to
  that export as a note instead of failing on it.

## Literals

These are what Call and Expected cells may hold:

| Literal | Means |
|---|---|
| `"text"` | a JSON string. Where the signature takes a string it is the string (`{str}`): any Unicode text but a control character other than tab, LF and CR, which every language is given as the same UTF-8 bytes, so `"日本語"` is 9 bytes long; tab, LF and CR are written as escapes, and an unpaired surrogate (`\ud800`) is refused. Where it takes bytes it is the ASCII bytes (`{ascii}`), so it is printable ASCII, tab, LF and CR only, and other text is written in hex; anywhere else it is refused |
| `[00 0f f0 ff]` | bytes: lowercase hex pairs, separated by single spaces |
| `[]`, `(empty)` | empty bytes; labelled (`MESSAGE (length 0 bytes) = (empty)`), the empty value a section prints under that label (see [What a printed value is](#what-a-printed-value-is)) |
| `null`, `true`, `false` | themselves |
| `42`, `-1` | a decimal integer, in range for the parameter's type (`i8` … `u64`, e.g. `u8` 0..255); where the type is `f64` it is that f64 |
| `Key = 0b0b0b` | labelled bytes: lowercase hex pairs, no spaces. The label is the name the cited section prints the value under. A label may be several words, and its first word may start with digits joined to a letter (`32-bit fixed-common part = 07000000`); a bare number is not a label. A later word may be a comma-grouped number (`After 1,000 iterations`), and one later word may be a parenthesised group of such words (`MESSAGE (length 1 byte) = 72`, as RFC 8032 prints it). An apostrophe may join two letters inside a word (`Alice's private key`). The words may end in one alias after `, `: a single word, which may be joined to a group whose words are also `, ` apart (`Alice's private key, a = 7707…`, `Alice's public key, X25519(a, 9) = 8520…`, as RFC 7748 §6.1 prints them). An apostrophe may not start or end a word, follow another, or touch a digit (`'Alice`, `Alice''s`, `Alice'9`). A comma takes no space before it and exactly one after (`key,a` and `X25519(a,9)` are refused). An alias is one word (`key, a b` is refused), there is at most one, and a number such as `NaN` takes none, so `f(NaN, a = 00)` is still two arguments. A group may not come first, hold a paren, be empty, be left open, be followed by a second group or by more of its word (`X25519(a, 9)b`), or, outside an alias, hold a comma (`M (a, 9)`); in an alias it may not stand apart from its word (`X25519 (a, 9)`). The group may instead be a [call label](#what-a-printed-value-is)'s, as RFC 7914 §11 prints it (`PBKDF2-HMAC-SHA-256 (P="passwd", S="salt", c=1, dkLen=64) = 55ac…`): `name=value` pairs, `, ` apart, each name a word that starts with a letter, each value a decimal integer or a `"`-quoted string of printable ASCII, which may hold `, ` and parens. A value of another form (`c=-1`, `c=(1)`), an unclosed quote, or a comma without exactly one space after it (`c=1,d=2`) is refused, "a call label's group is `(name=value, …)`"; a name given twice, "the call label names `c` twice"; and a group whose first pair has a space around `=` (`c = 1`) is not a call group, so the label is "not a literal" |
| `L = 42` | a labelled decimal integer, checked against the cited section's "L = 42". Where the parameter (or return) type is an integer type it is the int; anywhere else digits that are also hex pairs (`42`) are labelled bytes, and digits with a leading zero are never an int: `L = 00` is bytes, and `L = 042` (not whole hex pairs) is refused |
| `22 × 0b`, `22 x 0b`, `IKM = 22 × 0b` | a run of bytes written that many times (`{hex, repeat}`), as RFCs print runs; optionally labelled. `22×0b` also reads. The count is at least 1, the run lowercase hex pairs, and the expansion at most 16777216 bytes. A run that expands past 4096 bytes must be printed with its count on one RFC line, its run quoted or as hex (`"a"` or `61` beside `1000000`); fidelity refuses it otherwise |
| `[0x11111111 0x01020304]`, `State = [879531e0 c5ecf37d]` | a word array, where the signature takes or returns `u16[]`, `u32[]` or `u64[]`: words of the type's width (4, 8 or 16 lowercase hex digits), one space apart (as bytes are), with `0x` on every word or on none, as the cited section prints them; optionally labelled. Unlabelled `[879531e0 c5ecf37d]` is bytes where the type is `u8[]`. See [What a printed value is](#what-a-printed-value-is) |
| `concat([00], Key = ff)` | the parts joined, all bytes; one level (`concat` does not nest), at least one part. `‖` is refused. One hex part may be a format constant (see [Byte parts](#byte-parts)) |
| `sign(KEY = 01, digest(MESSAGE = 02))` | a computed argument: a call of another function of the module, as an argument only (not in Expected, `concat` or another call). See [Computed arguments](#computed-arguments) |

A bare decimal integer (`42`, `-9223372036854775808`) is an int, and an f64
where the signature takes one; `1.5`, `-2e-3`, `NaN`, `Infinity` and
`-Infinity` are f64 text. An integer literal must fit its type's range.

## Types

The contract names every type and literal in no language's terms. The
contract schema ([`schemas/rfc-contract.json`][schema], described in
[the RFC contract format](../../reference/formats/rfc-contract.md)) and
[`src/spec/contract/vocab.ts`][vocab] hold the same lists. The schema is
wider than what the profile reads today: it holds everything a spec can say,
and each language drops what it cannot express. What vector does not do yet
is marked *not yet*.

| Contract type | ts-interface spelling | Means |
|---|---|---|
| `bytes` | `u8[]` | an octet string, written as lowercase hex (RFC 4648 §8) |
| `string` | `string` | a Unicode string, UTF-8 (RFC 3629) |
| `bool` | `boolean` | true or false |
| `secret-bytes` | `Secret<u8[]>` | bytes whose value is secret; a language may wrap them, but in the contract they are bytes |
| `i8` … `i64`, `u8` … `u64` | `i8` … `i64`, `u8` … `u64` | fixed-width integers, as C11 §7.20.1.1 `intN_t`/`uintN_t`; `+ - *` wrap modulo 2^N |
| `f64` | `f64` | an IEEE 754-2019 binary64 value |
| `words16`, `words32`, `words64` | `u16[]`, `u32[]`, `u64[]` | an array of 16-, 32- or 64-bit words, written as JSON strings of 4, 8 or 16 lowercase hex digits (`{"words32": ["0x11111111", "0x01020304"]}`), each as the source prints it, `0x` and all |
| `B?` | `B \| null` | see below; any type may take it |

The profile reads every spelling in the table, and `| null` on each. `B?`
means one of two things by position, and its absent value is written `null`
either way:

- **a refusing return**: as a return type, the function declines this input
  and returns no value (`hexDecode("0") === null`);
- **an optional input**: as a parameter type, the argument may be absent.

### A window parameter

Some functions take a buffer as three parameters, `(buf, off, len)`, and
read only `len` bytes from `off`. Declare that as one parameter, with a
`/* window */` comment after its `u8[]`:

~~~ ts-interface
// module: nish/compress/checksum
export const crc32 = (buf: u8[] /* window */): u32
~~~

The contract holds one `bytes` parameter with `"form": "window"`, and every
vector and property passes it plain bytes (`crc32("123456789")`). The
signatures gate checks it against the export's `(u8[], i32, i32)`, in that
place. The Nish test copies the bytes between guard bytes, three on each
side, and passes the offset 3 and their length, so an implementation
that reads from 0 or past `len` fails. A Rust test
passes the window as one view of the same guarded copy
([Shapes in each language](testing.md#shapes-in-each-language)).

Extract refuses `/* window */` after any type but `u8[]`, twice on one
parameter, and any other comment on an interface parameter.

### An out buffer

Some functions write their result into a buffer they are handed, as
`(out, at)`, and return `end`: the result is `out[at, end)`. Declare the
buffer as a parameter with `/* out CAP */` after its `u8[]`, where `CAP` is
how many bytes it needs after `at`, and declare the result as bytes:

~~~ ts-interface
// module: nish/base64
export const base64EncodeInto = (src: u8[] /* window */, dst: u8[] /* out 2 * src.length + 4 */): u8[]
~~~

The contract leaves the buffer out of the parameters: the function returns
`bytes`, and its `"out"` holds where the pair goes (`"at"`) and the
capacity. Every vector and property calls it without the buffer
(`base64EncodeInto("foobar")`). A capacity is decimal numbers up to 2^20
with no leading zero, `+`, `*`, parentheses nested at most 16 deep, and
`<param>.length` of a `u8[]` parameter. The contract records it in one
spelling, single spaces around `+` and `*` and parentheses only where they
change its meaning, so `(2*src.length)+4` is recorded as
`2 * src.length + 4`. Declare the result `u8[] | null` when a negative
`end` means `null`.

The signatures gate checks the export takes `(u8[], i32)` in that place and
returns `i32`. The Nish test hands it a buffer of the capacity plus ten
guard bytes, with `at` = 5, and fails a call whose `end` is outside
`[at, at + capacity]` or that writes a byte outside `[at, end)`. A capacity
that is not at most 2^20 on a sample, NaN included, fails that clause
before anything is allocated. A Rust test makes the
same checks of a function that takes `(out, at)` and returns `end`
([Shapes in each language](testing.md#shapes-in-each-language)); `null` there
is `None`, not a negative `end`.

Extract refuses `/* out CAP */` with no capacity, after any type but
`u8[]`, twice on one function or on a window, a capacity of more than 256 tokens (numbers, names and punctuation), one
that reads another name or is over 2^20 even with every length 0, one that
multiplies 0 by a product past what an f64 holds, and a result that is not
bytes.

### A class argument or result

Some functions take an object built from plain values, such as a key, or
return one the caller reads back, such as a parsed zone. Say how the test
builds a class parameter with `/* make … */` after its type, and how it
reads a class result with `/* project … */` after the return type:

~~~ ts-interface
// module: nish/jwt
export const sign = (key: HmacKey /* make jwtHmacKey(alg: string, secret: u8[]) */, msg: u8[]): u8[]
export const tzifParse = (b: u8[]): TzifZone | null /* project .offsetAt(at: i64): i64 */
~~~

A make is an exported function, `make f(a: T)`, or the constructor,
`make new HmacKey(a: T)`; `make f()` builds a scratch object from nothing.
A projection is a method, `project .m(a: T): R`, or an exported function
that takes the object first, `project f(a: T): R`. The contract lists the
make's parameters in the object's place and the projection's last, so
`sign` is called `sign("HS256", secret, msg)` and `tzifParse` is
`tzifParse(b, at)`, returning `i64`; its `"objects"` and `"project"` say
which are which.

The signatures gate checks the make, the constructor, the method or the
function against the module. The Nish test builds each object, fails the
clause when a make or the class result is `null`, and reads the result
back. So does the Rust test, in Rust's idiom (see [Classes in each language](testing.md#classes-in-each-language)).
Only vectors may call such a function: a property is refused, and so is an
iterated vector.

Extract refuses a class parameter with no make, a make or projection that
takes a class, `new` of another class, and a projection that returns a
class.

### Sequences

A vector is one call. For an object that carries state from call to call,
such as a transcript hash or a header compression table, write a
**sequence**: build the object once, call its methods in order, and check
what you can along the way. Declare the class in the `ts-interface` block:

~~~ ts-interface
// module: fix/transcript
export class Transcript {
  constructor();
  update(data: u8[]): void;
  digest(): u8[];
}
~~~

`void` is a method's result only. Parameters and results are otherwise the
plain types above, with no `make`, `project`, window, out buffer or
`Secret`. Leave out a constructor that takes no arguments, or write it.

The sequence is consecutive rows of the vector table. A Call that is
`new C(…)` begins it, and each Call after it that starts with a dot is its
next step, in the order written (from [a spec of RFC 8448 §3][transcript], bytes cut here):

~~~
| Id | Call | Expected | Covers | Source | Title |
| --- | --- | --- | --- | --- | --- |
| TS-1 | `new Transcript()` | not checked | R-TRANSCRIPT | | the simple handshake |
| TS-1-CH | `.update(ClientHello (196 octets) = 0100…)` | not checked | | {{Section 3 of RFC8448}} | add the ClientHello |
| TS-1-SH | `.update(ServerHello (90 octets) = 0200…)` | not checked | | {{Section 3 of RFC8448}} | add the ServerHello |
| TS-1-HS | `.digest()` | `hash (32 octets) = 860c…` | | {{Section 3 of RFC8448}} | the hash so far |
~~~

- The `new` row gives the sequence its id, title and Covers. A step has an id
  and a title of its own, and a blank Covers.
- Expected is a value, or the plain words `not checked`: always for the
  `new` row and a `void` method, and by choice for any other step. A sequence
  whose every step is `not checked` is refused, as it tests nothing.
- Source is each row's own, and the gates check its arguments and expected
  value as they would a vector's. Only a row with no arguments and nothing
  checked leaves it blank. A `not checked` row can only cite a section.
- An argument is a literal, not a call. `Iterate:`, `Truncate:` and `Tail:`
  cannot name a step; `Tolerance:` can, if the step is checked.

Each sequence builds a fresh object, so two share nothing the module does not
share itself. It is one clause, passed or failed as a whole. The first step
to fail ends it and is named, and no later step runs:

```
FAIL  [TS-1] the simple 1-RTT handshake (R-TRANSCRIPT)
      step 3 of 5 (TS-1-HS), .digest(): expected 860c…, got ed88…
```

Two limits. Every value is checked against its section, but not that the
steps come from one example or in the RFC's order: two hashes swapped
between steps pass `spec check`, and fail only against a correct
implementation. And only the Nish emitter writes a sequence; the others
refuse the contract, naming the class.

### Literals in the contract

Beyond the profile's literals:

- **`{"int": …}`** is a JSON integer up to ±(2^53−1). A wider value, such as
  a `u64` or `i64` near its bound, is a decimal string (`{"int":
  "18446744073709551615"}`), as RFC 7493 §2.2 and RFC 8259 §6 recommend.
- **`{"f64": "0.1"}`** is decimal text, read to binary64 with roundTiesToEven
  (IEEE 754-2019 §5.12.2, §4.3.1), or `NaN`, `Infinity`, `-Infinity`; `-0`
  is negative zero. `bits`, when given, is the binary64 encoding as 16
  lowercase hex digits, big-endian (§3.4), and must be the one the text
  converts to; for `NaN` it fixes the payload. Decimal text past binary64's
  largest finite value (`1e400`) is refused, since it would round to an
  infinity (§7.4): write `Infinity` when one is meant.
- **A vector's `tolerance`** says how close an f64 result must be: `{"ulps":
  n}` units in the last place, or `{"abs": "1e-9"}` (a decimal string, so it
  is not itself rounded), with the `section` and `quote` of the source that
  allows it. The `quote` must appear in that section, and a tolerance on a
  non-`f64` result is refused. Without one, an f64 result is compared bit for
  bit, so a NaN equals a NaN of the same bits; an expected NaN or infinity is
  compared bit for bit even with a tolerance. In a property body `==` on f64
  is IEEE 754-2019 equality (§5.11): `NaN == NaN` is false and `-0 == 0` is
  true.

The profile spells a tolerance as a [`Tolerance:` paragraph](#tolerances).

A `forall` over `f64` is *not yet* sampled: the schema records such a
domain (`{"type": "f64", "min": "-1.5", "max": "Infinity"}`) and vector
refuses the property. Word arrays are *not yet* checked in a property
either: a `forall` over `u16[]`, `u32[]` or `u64[]` is refused, as is a
property whose `where` or assertion holds a word-array literal or calls a function that
takes or returns one, so give word-array cases as vectors. A
`forall` integer may be any of `i8` … `u64`, with the same wide-integer
strings for bounds. The sampler takes each type's minimum and maximum, and Z3
solves over bit-vectors of its width, so `+ - * %` wrap as the evaluator's
do.

### What the Nish test can hold

Nish has `i32`, `i64`, `u8`, `u16`, `u32`, `u64` and `f64` but no `i8` or
`i16`, and `| null` only on reference types (`u8[]`, `u16[]`, `u32[]`, `u64[]`,
`string`, `Secret<u8[]>`). So the emitter refuses a signature or `forall` using what
Nish lacks, and a module outside `nish/` unless `--package` says where it
lives ([Test your own modules](testing.md#test-your-own-modules)).

- The test defines helpers of its own, such as `utf8Bytes` and `bytesEq`, and
  Nish has no import aliasing, so a function under test cannot share one of
  their names; `spec extract` names the clash.
- A 64-bit int past 2^53 is written as `hi·2^32 + lo`, so no literal passes
  2^53; an `i64` builds those bits in `u64` and reads them back with `toI64`.
- A word is a typed literal (`toU32(0) + 0x01020304`); a `u64` word past 32
  bits is its two halves, shifted and joined. A word-array result is
  compared as its words in hex, so a failure prints both arrays. What
  a Rust test passes is in [Shapes in each
  language](testing.md#shapes-in-each-language).
- An f64 is its shortest round-tripping decimal, or, for `-0`, `NaN` and the
  infinities, its bits.
- `i32` and `i64` `+ - *` are emitted as `wrappingAdd`, `wrappingSub` and
  `wrappingMul` from `nish:unsafe` (`wrappingAdd(a, b)`): the contract wraps,
  and Nish's signed operators refuse overflow. The test imports only the
  names it uses, and nothing from `nish:unsafe` when it has no signed `+ - *`.
  `u8`, `u16`, `u32` and `u64` are emitted as plain operators,
  which wrap in Nish. So for every integer type the test can hold, a sample
  that overflows wraps, as it does in the evaluator and the sampler.

### Modules and names

`target.module` and a reference function's `module` are a neutral path: two
or more lowercase segments joined by `/` (`nish/crypto/hkdf`), each a path
segment of RFC 3986 §3.3 limited to `[a-z][a-z0-9_]*(-[a-z0-9][a-z0-9_]*)*`:
words joined by single `-`s, as in `nish/net/quic-packet`, with no `-` at
either end. A language derives its own module name from the path, and
[renames a `-`](testing.md#other-languages) where it cannot spell one; where its rule gives the wrong one,
`target.modules` overrides it per language (`{"rust": "example::hkdf"}`).
Likewise `names` on a function or a parameter overrides its name per language
(`{"rust": "expand"}`). The language keys are those
[`vocab.ts`][vocab] lists. A contract with a key for a language vector no
longer emits is refused (exit 1, or 2 from `spec exports` and `spec mutate`;
`spec stale` compares only the hash and does not look), so delete the key:

```text
contract.target.modules.go: vector no longer supports go; it was removed (vector emits: nish, rust)
```

The profile has no spelling for an override *yet*;
the schema carries them.

## Properties

A `~~~ ts-property` block is a small, total subset of TypeScript:

```ts
// P-ROUND-TRIP covers R-ROUND-TRIP — hexDecode(hexEncode(b)) is b
forall (b: u8[] /* 0..64 */) => {
  const d = hexDecode(hexEncode(b));
  return d !== null && unwrap(d) === b;
}
```

- **Line 1** is `// P-ID covers R-ID, R-ID — title`. The title is required,
  and the separator before it is exactly ` — ` (space, em dash, space).
- **Line 2** may be `// samples: N`, the number of samples the property's
  test runs. N is a decimal integer from 1 to 256, and it is the total:
  Z3's boundary samples come first (at most N of them), then seeded random
  ones until there are N. Without the line, a property gets every boundary
  sample plus 24 random, at most 96 in all. When the domain holds fewer
  than N inputs, or a `where` refuses most of N × 20 draws, the property
  gets what was found and `spec check` notes
  `asked for N samples; found M`. Extract refuses 0, anything
  past 256, anything but plain digits (`12.5`, `-1`, `096`), a samples
  line in another case or a block comment, and one anywhere but line 2.
  Any comment in the block whose first word is `samples` is a samples
  line, so `// samples are drawn small` is refused too: on line 2 as not
  a count, anywhere else as out of place.
- **`forall (var, …) => body`**, optionally followed by `where expr`. Each
  variable has a bound in a comment:
  - `b: u8[] /* lo..hi */`: a length, with 0 ≤ lo ≤ hi ≤ 4096.
  - `n: i32 /* lo..hi */`: a value in the type's range, for any of `i8` …
    `u64` (`/* -9223372036854775808..9223372036854775807 */` for `i64`).
  - `f64` is not a forall type *yet*.
  - `Secret<u8[]>` is not a forall type, and a property never calls
    `secret`, `expose` or `wipe`: a property passes `u8[]` to a
    `Secret<u8[]>` parameter, and the test wraps it in `secret()` and
    exposes a `Secret` result, as in `forall (k: u8[] /* 32..32 */) =>
    x25519(k, base) === x25519Base(k)`.
  - `t: string /* lo..hi CLASS… */`: a length and character classes, from
    `hexdigit`, `HEXDIGIT`, `digit`, `alpha`, `space` and `ascii-printable`.
    `/* lo..hi "chars" */` gives the characters as a JSON string instead.
- **The body** is an expression, or `{ const x = …; return …; }`.
  Semicolons are optional. `where` restricts the domain: a boolean that
  calls no function under test and cannot see the body's `const`s.
- **Operators:** `|| && === !== == != < <= > >= + - * %`, unary `!`, and `-`
  on an integer literal.
- **Members:** `.length`, `.concat`, `.slice`, `.toLowerCase`,
  `.toUpperCase`, `.charAt`.
- **Operations:** `xor`, `bitAnd`, `bitOr`, `fill`, `zeros`, `flipBit`,
  `unwrap`, `utf8`, `ascii`, `implies` and `concat`.
- **Byte order:** `le16`, `le32`, `le64`, `be16`, `be32` and `be64` write
  an integer no wider than the op as its 2, 4 or 8 bytes, little- or
  big-endian, a signed one in two's complement. `leU16`, `leU32`, `leU64`,
  `beU16`, `beU32`, `beU64`, `leI32`, `leI64`, `beI32` and `beI64` read
  exactly that many bytes back as the named integer; any other length
  fails the sample, as `unwrap` of a null does. A wider argument is
  refused: `le32 wants an integer of at most 32 bits, got u64`. An int
  literal must fit the op's width read as signed or unsigned, so `le16`
  takes -32768 to 65535. There is no 16-bit signed read. An `leI32` or
  `beI32` result may be passed where a u32 is wanted. These names are
  operations, so no ts-interface function may take one.
- **Semantics** are vector's evaluator's, not JavaScript's:
  - `===` on `u8[]` compares contents.
  - `.slice` clamps its bounds.
  - `a % 0` is 0.
  - integer `+ - * %` wrap at the operands' width.
  - `+` with a string on either side joins strings.
  - A string literal is a string, except as an argument to a bytes operation.
- **Refused:**
  - `==>` (write `implies(a, b)`);
  - `/`, bit operators, `??` and `?:`;
  - indexing (use `.slice` or `.charAt`);
  - single-quoted strings;
  - non-decimal integers;
  - a literal negative `.slice` index, and a literal `% 0`;
  - nesting deeper than 64 (name a part with `const`).

  Only the first refusal in a block is reported.

## Sources and provenance

A source is a document vector reads as it is: RFC XML v3 (`.xml`) or an
RFC's plain text. Paginated text (xml2rfc v2, before RFC 8650) has form
feeds, and its `Request for Comments: N` header may sit anywhere in the
front page. Unpaginated text (xml2rfc v3, such as rfc9000.txt) has none, so
its header must begin a line before the first section heading, and it must
have no `[Page N]` footer or running `RFC N` header: those mark a paginated
RFC whose form feeds were stripped. Anything else is refused. `.xml` sources are read everywhere a source is:
by `extract`, `check`, `emit`, `run`, `frozen` and `mutate`.

### Hidden text

The gates look for `MUST`, `SHALL` and `REQUIRED` in a source's characters,
while a reviewer reads the rendered page. Where the two could disagree, the
source is refused rather than guessed at:

- an invisible code point anywhere (a format character such as U+200B or
  U+202E, a variation selector, a filler);
- a word that reads as a binding keyword but is not spelled in ASCII: a
  look-alike capital from another script (a Cyrillic `Т` in `MUST`), a
  mathematical or fullwidth letter, or a combining mark.

Both checks run on the file's bytes and again on the text its reader
decoded, so an XML character reference such as `&#1058;` cannot slip a
look-alike past them. One exception follows xml2rfc's own text output: in
XML, a zero-width space or word joiner written as a character reference
(`&#8203;`) is dropped from the decoded text, not refused. In a source that
names an RFC (a linked RFC, or `extract`'s own source), a literal U+200B or
U+2060 is dropped too, as the RFC Editor leaves one as a line-break hint
(RFC 9000's `0x0100-0x01ff` cell), but only where a neighbour is not a
letter, digit or mark: one inside a word (between the `MU` and `ST` of `MUST`) is still refused at
its line. The SHA-256 pin stays the hash of the file's bytes, and the spec's
own XML gets no such drop.

### Linked RFCs

A spec cites an RFC by listing it under `normative:` and writing
`{{Section N of RFCx}}`. A quoted requirement, an exclusion of a quote, or a
vector Source can cite it. Each cited RFC becomes a `sources[]` entry, and
so does a main-RFC spec with a command row (see [An RFC as the main
source](#an-rfc-as-the-main-source)).

Its text is looked up in four places, nearest first, the same for every
command: beside the contract, in `../rfcs/`, in the `rfcs/` of vector's
install root (the directory above the binary's own), then in the current
directory's `rfcs/`. At each place `rfc<N>.xml` is preferred over
`rfc<N>.txt`, so the order is `./rfc<N>.xml`, `./rfc<N>.txt`,
`../rfcs/rfc<N>.xml`, and so on.

- Once a contract records a source's `file`, that name wins: a contract that
  recorded `rfcs/rfc4648.txt` keeps reading it even after an `rfc4648.xml` is
  added at that place or a farther one.
- An RFC both beside the contract and in `../rfcs/` is refused, so a copy
  dropped beside the contract cannot stand in for the one in `rfcs/`.
- A missing RFC exits 2 with the command that fetches its plain text:
  `curl -sSfL -o rfcs/rfc<N>.txt https://www.rfc-editor.org/rfc/rfc<N>.txt`.
  The `.txt` works for every RFC; an `rfc<N>.xml` beside it is read instead.
- An RFC listed but never cited needs no file.
- Commit the file to `rfcs/`. Its `sha256` is in the contract, so `check`
  and `frozen` fail if its bytes change.
- Do not list RFC 2119 or 8174: the boilerplate adds them.

### Several sources

A contract may cite several documents:

```json
"source": { "title": "Hex encoding", "main": "hex" },
"sources": [
  { "id": "hex", "path": "../specs/hex.xml" },
  { "id": "rfc4648", "rfc": 4648 }
]
```

A citation (`requirement`, `exclusion`, a vector's `cite`) names its document
with `"source": "<id>"`, the main one by default. Fidelity reads the cited
document; completeness reads the main one only. An undeclared id, or a
declared source whose text cannot be found, fails `check`.
`"source": {"rfc": N, "title": …}` alone is the one-RFC form.

### Where a vector's value comes from

Every vector says where its expected value comes from (`source`):

| `source` | The expected value is | Checked by |
|---|---|---|
| `{"cite": {"section": "A.1"}}` (`"source"` optional; `"case": "Test Vector #2"` optional) | printed in that section, with the args, as one test case; with `case`, in that test case of the section (see [What a printed value is](#what-a-printed-value-is)) | fidelity |
| `{"command": "…"}`, with `"section"` for the args | the command's trimmed stdout (lowercase hex for bytes; decimal for an integer; `true`, `false` or `null`) | `spec check --run-sources` only; otherwise reported as not run, never as passed. A timeout, a nonzero exit or other output fails. See [Running the source commands](spec-to-contract.md#running-the-source-commands) |
| `{"spec": "4.2"}`, with `"section"` for the args | `null` or a `bool` that section states | provenance: a requirement the vector covers, cited to that section, must state `null`, `true` or `false` as the result, by [the rule below](#when-a-section-states-null-true-or-false) |

A vector whose inputs and result are cited apart, `{{Section 7.1 of RFC8032}}; result {{Section 5.1.7 of RFC8032}}`, is a `spec` source of the result's section with the inputs' `"section"`: `{"spec": "5.1.7"}, "section": "7.1"`. Fidelity checks the inputs against section 7.1; provenance checks the result against section 5.1.7, by the stated rule or, failing that, [the derived rule](#when-a-property-derives-the-result). The report shows its evidence as `vector, §7.1, result §5.1.7`.

A vector without a source fails the shape gate. A `cite` source for a `null`
or `bool` is held to the same rule by fidelity.

<a id="what-a-printed-value-is"></a>

### What a printed value is

Fidelity binds each literal of a vector to one printed value, not to any run
of matching bytes:

- **Whole values.** A `hex` (or `ascii` read as bytes) must equal a whole
  printed value: a run of hex lines, a hexdump, a `0x…` or colon-hex value,
  or a `Key = 0b0b…` line and the lines that continue it. Part of one (a
  prefix of a key, the tail of a tag) is refused, except as a
  [format constant or a tail](#byte-parts); `concat` joins whole values. A `str` must be printed whole: in quotes, in a markdown code span,
  on a line of its own, ending a line after `=` or `:`, or as one
  attribute's value in a comma-separated list: after `name=` (letters and
  digits opening a line or after a `,` or blank) up to the next `,`, as RFC
  7677 §3 prints the salt in `s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096`. `"Zg"` is
  not printed by `"Zg=="`, and `Zg==` is not by `s=xZg==,`, `=Zg==,` (no
  name), `-s=Zg==,`, `s:Zg==,`, `s= Zg==,` or `s=Zg==;`; `a,b` is not an
  attribute's value in `s=a,b,c`.
- **Words.** A `words16`, `words32` or `words64` value must equal one whole
  block of words the cited section prints, word for word and spelled as
  printed: `0x` on every word or on none, as there. A block is a run of
  non-blank lines, each a row of words of one width (one word may be marked
  with a leading `*`, not part of it) or one `name = word` line. A value that
  is only part of a block, a block written with `0x` where the section has
  none (or the reverse), or a word that differs, is refused. A blank line
  ends a block, and so does a page break (the page footer and header xml2rfc
  prints, whether or not blank lines surround them). Where a block ends at a
  page break and the next line is a row of words of the same width and
  spelling, the print does not say whether the page split one block or
  separates two, so a value that equals the block on either side of that
  break, or runs across it, is refused as meeting a page break (unless the
  same words are also printed as a whole block elsewhere in the section,
  which the value then binds to, under that print's label): cite a vector
  printed away from the break. A row of another width or spelling, a
  label, a heading or prose after a break ends the block before it, and
  that block is checked as usual. A page footer or header that vector does
  not recognise as one is left in the text as prose, so it ends a block the
  same way. A block printed under a short line
  (`Sample ChaCha State`) or as a one-line `name = …` takes that line as
  its label, and a labelled value must name it. The line above is a label
  only when it is at most 60 characters, does not end in `.`, `:` or `,`
  (so `State:` labels no word block, though `Plaintext:` labels bytes), does
  not open with a section number, and holds no word of 4, 8 or 16 hex digits. A
  block of several `name = word` lines has no label: its names name its
  words. An
  unlabelled value may still bind to a labelled block, where unlabelled
  bytes printed under a label are refused: a word value must equal a whole
  block, so its words alone say which block it is, while bytes can match
  part of any dump and need the label to say which one. The expected value
  may not be the block an argument is bound to.
- **Labels.** A value printed under a name (`Key =`, `Input scalar:`, a short
  line such as `Plaintext:` above a dump) must give that name:
  `{"hex": "0b0b…", "label": "Key"}`. A label is matched as the section
  prints it, apostrophe and alias included: RFC 7748 §6.1 prints Alice's key
  as `Alice's private key, a:`, so a row writes
  `x25519Base(Alice's private key, a = 7707…)` and expects
  `Alice's public key, X25519(a, 9) = 8520…`. A label the section does not
  print the value under is refused: `Alice's private key, b`,
  `Alice private key, a`, `Alice's public key, X25519(a, 5)`, and Bob's key
  under `Alice's private key, a` all are, as is a value the cited section
  does not print at all (the 32-byte base point `[09 00 … 00]` against
  §6.1, or §6.1's key cited from §6.2).
- **Wrapped statements.** A statement names one value: the first
  `= <hex>` line below it, past any `= f(...)` lines, takes the
  statement's name, the text before its first `=` (one word of letters,
  digits, `_`, `-` and `.`, starting with a letter), even where that name
  stands on a line of its own, the call wraps, or a page break comes between; a second
  `= <hex>` under it is unnamed. In RFC 9001 Appendix A.1, `client_initial_secret`, then
  `= HKDF-Expand-Label(initial_secret, "client in", "", 32)`, then
  `= c00cf151…`, binds as `{"hex": "c00c…", "label":
  "client_initial_secret"}`, its hex continued across lines and page
  breaks. A label that wraps (`PBKDF2-HMAC-SHA-256 (P="passwd", S="salt",`
  above `c=1, dkLen=64) =`, as RFC 7914 §11 prints it) is read as one line
  and written whole, one space where it wrapped.
- **Empty values.** A section prints an empty value as a label with nothing
  below it, its length stated as 0 (`MESSAGE (length 0 bytes):`, or
  `octets`). Empty bytes bind only under such a label:
  `{"hex": "", "label": "MESSAGE (length 0 bytes)"}`, written
  `MESSAGE (length 0 bytes) = (empty)` or `= []`. Under a label printed with
  a value (`MESSAGE (length 1 byte):` above `72`), under a label printed
  nowhere with nothing below it, or under one that states no length of 0
  bytes, empty bytes are refused. With no label, they bind only where the
  section prints `""` or `(0 octets)`.
- **One test case.** The expected value may not be bound to the same label
  as an argument (a key used as the expected MAC). Strings must share a
  printed line (`BASE64("f") = "Zg=="`) or one prose example (below). A label printed several times in
  the cited section is read in rounds (the k-th `Key` goes with the k-th
  `Data` and the k-th `HMAC-SHA-256`), so citing a parent section cannot mix
  values from two test cases. A label printed once goes with the round it is
  printed among: RFC 8032 Section 7.1 prints `MESSAGE (length 0 bytes)` once,
  in TEST 1, so it is refused beside TEST 2's `SECRET KEY` and `SIGNATURE`.
  A string beside a repeated label goes with the round that holds its
  printing, from where the label is printed through its paragraph (a page
  break ends it only after a sentence's end) up to the next printing. A
  string outside every round, only where two rounds meet, or in another test
  case's round than the vector's labelled values is refused.
- **Prose examples.** Values that share no line but that the cited section
  prints in prose (a string, or a byte array's text, in double or single
  quotes; a byte array's hex as `0x…`, or bare when it holds a digit and a letter
  `a`-`f`, so `12345678` is a number and `be` a word; a whole integer, commas allowed) are one test
  case when one example holds them all: a sentence, one `;` part of it, or
  one table row, read across wrapped lines and page breaks. A text table's
  row runs from its `|` line to a border or the next row; the next row or
  another table is another example. A
  sentence that says `this value` or `this string` goes on the one before
  it. RFC 6455 §4.2.2's NOTE pairs `"dGhlIHNhbXBsZSBub25jZQ=="` with
  `"s3pPLMBiTxaQ9kYGzzhZRbK+xOo="` across three sentences; RFC 9000 §A.1
  pairs `0x7bbd` with `15,293`, its own `;` part, and refuses
  `0xc2197c5eff14e88c` with `494,878,333`: "never in one sentence with" it. A value printed twice in
  the example's paragraph is refused, since nothing says which printing is
  the case's, and so is an integer printed in prose beside the others with
  no example holding them all. A `command` vector's own row, the XML table
  row with a cell that is just its command, is its one test case: the
  command, the expected value or the title may print an argument again, and
  two arguments may be one value. A `.` between digits (`5.2`) ends no
  sentence; one after an abbreviation (`etc.`) does.
- **Example exchanges.** RFC 7677 §3 introduces its SCRAM exchange with a
  paragraph whose last sentence says `The password 'pencil' is used`, then
  prints the transcript: messages each opening with a capital, `:` and a
  blank (`C: n,,n=user,…`, `S: r=…`). Strings, printed once each in the
  section, are one test case when at least one is in that last sentence and
  the rest are in the transcript directly after it: only blank lines between,
  the paragraph ending in `.` or `:`. A message may run over a page break,
  where a line indented deeper than its opener goes on with it, and so may
  the introducing paragraph when the line before the break ends no sentence.
  Refused: a value in an earlier sentence, another paragraph between,
  a block after a blank line that opens no message (even one indented
  deeper, with no page break), a same-indent line after a page break, every
  value in the transcript, or a value printed twice.
- **Integers inside a longer token.** A number is printed only as a token
  of its own: `k0` in RFC 7677 §3's nonce `…)hNlF$k0,` prints no `0`, and
  that is the only `0` the section has. An unlabelled `0` argument against
  it is warned `not checked against the RFC: the integer 0 has no "label"`;
  `{"int": 0, "label": "k"}` is refused: `RFC §3 does not print "k"
  followed by 0`. Label an integer only by a name the section prints it
  under, as `i=4096` is.
- **Call labels.** A string or integer printed inside the expected
  value's label, in its `( … )` (`"passwd"`, `c=1` in
  `PBKDF2-HMAC-SHA-256 (P="passwd", S="salt", c=1, dkLen=64)`), is one test
  case with it. The label is read as the RFC prints it over that value, with
  its case, and over the lines it wraps (at most four); a contract's label
  that differs only in case still names the value, but `"passwd"` does not
  pair with a printed `P="PASSWD"`. A paired argument is placed on those
  lines only, not by round and not where prose prints it again, and every
  other argument must be printed there too: beside `"passwd"`, a
  string printed only in prose, or one of several `n=` values printed outside
  the label, is refused. One printed in another
  call label of the section instead (`"NaCl"`, `c=80000` beside case 1's
  value) is refused: "they are different test cases". Arguments without a
  name (a string, an empty `""`, a bare integer such as `64`) pair in the
  order the label prints them: `"salt", "passwd"` against
  `(P="passwd", S="salt")` is refused, "the arguments are not in the order
  the label prints them", and one the label does not print is refused. An
  integer with its `label` pairs by that name wherever the label prints it,
  and a bare integer is cut from the label before its variant is read. Call labels that
  differ only in the arguments the vector binds (its strings, and the
  number after each of its integer arguments' names that a call label
  prints) are one variant. Any
  other difference inside the `( … )` names a variant: with only `"Jefe"`
  bound, `SHA3 (msg="Jefe", bits=512)` is refused for `sha3_256`.
- **Named test cases.** Where a section prints several test cases under
  headings (`Test Vector #2:`, a line of its own or followed by text), and a
  label is printed a different number of times than another, the rounds do
  not say which values belong together, so a plain cite is refused. Cite
  the case instead: `{{Section A.3 of RFC8439}}, Test Vector #2` (in the
  contract, `"case": "Test Vector #2"`). The case runs from its heading to
  the next one or the section's end, across page breaks; every rule above
  applies within it. A value printed only in another case is refused, and
  so is a case the section has no heading for, a heading printed twice, or
  a section with subsections. `spec check` applies the case again, and the
  report shows the source as `§A.3, Test Vector #2`.
- **Case headings.** RFC 6979 §A.2 heads each test case with a line such
  as `With SHA-256, message = "sample":` (trimmed: `With `, words up to
  `, `, one name, ` = `, a quoted string, and a closing `:`). Where a
  section holds such headings, each value is placed by its line: under the
  heading above it, up to the next heading or the section's end, across page
  breaks. A string printed on a heading is that case's (`"sample"`), and a
  value printed above the first heading (the key pair `x`, `Ux`) belongs to
  every case, so it pairs with the values under any heading. One case must
  hold every value: `x`, `"sample"` and the `r` under
  `With SHA-256, message = "sample":` pair, while that `"sample"` with
  the `r` under `With SHA-256, message = "test":` is refused ("they are from
  different test cases"). A labelled integer (`k = 5`) is placed by its
  line too. A value under the headings that is not placed by its line (a
  decimal fraction, a word block) is refused: nothing says which case it is
  under, so cite values printed on lines of their own. A section with
  subsections reads no headings: cite the subsection (§A.2.5, not §A.2), or
  a key from one subsection would pair with another's cases.
- **Decimals.** In an RFC, an unnamed run of digit-only lines, or one under a
  name that calls it a number (`Input scalar as a number (base 10):`), is a
  decimal number, not bytes, and is not a value.
- **Variants.** Where the section prints the same case for several variants,
  under labels that differ only in a number (`HMAC-SHA-224` …
  `HMAC-SHA-512`), the label's number must be in the called function's name:
  the `HMAC-SHA-384` row as `hmacSha512`'s expected value is refused. A
  function named for none of them (`hmac`) gets a warning, since nothing says
  which variant it computes. A length in bytes inside a label (`X25519 (32
  bytes)`, `MESSAGE (length 2 bytes)`) is not a variant's number, so labels
  that differ only there are one variant.
- **Counts.** An iterated vector's count must be printed as a whole number
  on a line that is not a heading. A number inside a letter-led hyphen chain
  (`Vector-2-1000 iterations`) is part of a word, not a number, so that
  count reads as not printed.

<a id="when-a-section-states-null-true-or-false"></a>

### When a section states `null`, `true` or `false`

Only a requirement the vector covers states a result, and only through its
own quote. The rule is an allow list and fails closed: a false refusal costs
a rewording of the requirement's quote, while a false pass would break the
gate. There is no way around it: a `cite` source is held to the same rule,
while a `command` source that expects `null` or a `bool` is held to what it prints under `--run-sources`.

A vector may cite its inputs and its result to two sections of the main RFC,
`{{Section 7.1 of RFC8032}}; result {{Section 5.1.7 of RFC8032}}`. The steps
below then run over the result's section (5.1.7), not the inputs' (7.1), and
when they refuse, [a property may derive the
result](#when-a-property-derives-the-result) instead. A refusal names both
sections: `RFC §5.1.7 ("Verify"), the result citation of 7.1-T1-VER (inputs
§7.1), does not state the expected result: …; and no property derives it:
…`.

A sentence that defines the check, such as Section 5.1.7's "Check the group
equation `[8][S]B = [8]R + [8][k]A'`.", does not state a result on its own: it
states a check, not that check's outcome on the cited bytes. A section that
printed a tampered signature, which fails the check, would read the same, so
accepting the sentence as `true` would pass a wrong vector. Such a vector is
accepted only when a property derives the result.

1. The vector `covers` a requirement cited to that very section (same source,
   same section). Otherwise: "covers no requirement cited to it".
2. That requirement's quote is in the section's prose, not only in a code
   block, a blockquote or a table cell.
3. The section's prose is split into sentences: the heading on its own, then
   each paragraph cut at `.` `;` `!` or `?` followed by whitespace and a
   capital letter, an opening quote or bracket, or the end. Commas and colons
   never end a sentence. The match below must lie inside the quote, but the
   guards in steps 6 to 8 read the whole prose sentence around it, so a quote
   cut out of "For example, a strict decoder MUST return null." is judged
   with its "For example". Otherwise: "is cut from a sentence that qualifies
   it before the quote". Every place the quote occurs in the prose must pass.
4. Within one sentence, an affirmative keyword governs the result: `MUST`,
   `SHALL` or `REQUIRED to` (so also `is REQUIRED to`), in capitals and not
   followed by `NOT`. Nothing comes between the keyword and the verb except,
   optionally, `always`.
5. The verb is a result verb in its bare form (`return`, `be`, `evaluate to`,
   `yield`, `give` or `output`), followed directly by the value (in any case,
   optionally in backticks or emphasis) as a whole word.
6. Nothing **before the keyword in that sentence** is a deny word, matched
   case-insensitively as a whole word (so `_not_` and `**never**` count):
   - negators: `not`, `never`, `no`, `none`, `nor`, `neither`, `nothing`,
     `nobody`, `nowhere`, `cannot`, and any `…n't` / `…n’t`;
   - avoiders: `avoid…`, `forb…`, `prohibit…`, `prevent…`, `refus…`,
     `reject…`, `disallow…`, `instead`, `rather`, `except…`, `without`,
     `unless`, `fail…`, `error…`, `invalid…`, `illegal…`, `unlike`, `other`,
     `but`;
   - conditions and hypotheticals: `if`, `when`, `whenever`, `while`,
     `whether`, `assum…`, `suppos…`;
   - examples and reported text: `example…`, `e.g.`, `i.e.`, `instance`,
     `some`, `earlier`, `previous…`, `former…`, `draft…`, `said`, `says`,
     `historic…`, `legacy`.
7. The value is the whole result: it is not followed by `or` / `and`
   (optionally after a comma), `/`, or any hyphen or dash (`null-terminated`
   is not `null`). Otherwise: "offers an alternative right after …".
8. Nothing later in any sentence the quote touches retracts it: `not`,
   `never`, `no`, `none`, `nor`, `neither`, `cannot`, `…n't`, `avoid…`,
   `forb…`, `prohibit…`, `prevent…`, `disallow…`, `instead`, `rather`,
   `wrong…`, `incorrect…`, `bug…`, `an error`, `but`, `remov…`,
   `deprecat…`, `obsolete…`, `retract…`, `withdr…`, `supersed…`,
   `replaced`. Otherwise: "retracts …".

The refusal names the requirement and which step failed.

These state the result: "hexDecode MUST return null when the text has an odd
length" (its `when` comes after the value), "f MUST return true for valid
input", "f SHALL be false" and "f MUST always return null on odd input".

These do not: "MUST NOT, for any input, return null", "Implementations MUST
NOT, e.g. on odd input, return null", "f MUST, for every input, return null",
"If the input is odd, f MUST return null", "f MUST return null or an empty
array", "f MUST return null. This was a bug.", the same sentence only in a
table or a code block, a requirement cited to another section, and, by
design, any descriptive sentence without a keyword, such as "f returns null
on failure" or "abc decodes to null".

<a id="when-a-property-derives-the-result"></a>

### When a property derives the result

A section that defines a check (RFC 8032's Section 5.1.7, "Verify") rarely
says in words that a vector's check returns `true`. A vector whose inputs and
result are cited to two sections of the main RFC is still accepted when a
property of the contract derives its result. Every step fails closed, and the
refusal names the property (or the vector) and the step. Each step's
refusals, in the order they are tried:

1. The vector's result is its call's, exactly: it has no truncation, no
   iteration and no tolerance. Otherwise: "V compares only the first N bytes
   of its result, so its expected value is not its call's", "V iterates its
   call N times, so …" or "V allows a tolerance, so …".
2. The expected value is `null`, `true` or `false`. Otherwise: "V expects
   neither null, true nor false".
3. A property covers a requirement cited to the result's section that the
   vector covers too. Otherwise: "no property covers a requirement of the
   result's section that V covers". Every such property is tried, and when
   none derives the result the refusal lists each one's reason, joined by
   `; `.
4. The property asserts one equality, `f(…) === literal`, where `f` is the
   vector's call and the literal is the vector's expected value. Otherwise:
   "P does not assert a single equality" (also for `!=` or `&&`), "P does not
   assert that f is a literal" (a call of another function, or no literal
   side), or "P asserts another result than the vector's".
5. Each argument of that call is the vector's, in order. Otherwise: "V has
   an argument that is not evaluated here" or "P passes N arguments where M
   are given". An argument may be:
   - a quantified variable, which binds to the vector's value, the same
     variable always to the same value. Otherwise: "P uses x, which it does
     not quantify over" or "P uses x for two different values";
   - a call of another function, optionally under `unwrap`, at most two calls
     deep, that yields the value: another vector of the contract, whose
     expected value is cited to a section of an RFC, calls that function with
     matching arguments, expects that value, and has no truncation, iteration
     or tolerance. Otherwise: "P reaches g more than 2 calls deep" or "P
     calls g for a value no cited vector of g expects with matching
     arguments". When a vector of g matched but was not exact, the message
     names it: "(unused: K compares only the first 2 bytes of its result, so
     its expected value is not its call's)". `unwrap(g(…))` never yields
     null (unwrap of null fails the sample), so it does not match a null
     value: "P unwraps g where the vector has null, a value unwrap never
     gives". A plain `g(…)` may yield null.
   A literal is refused at any depth, whether it is the call's argument, the
   argument of a sibling call, or under `unwrap`, even when it equals the
   vector's value: "P passes a literal argument, which restates the vector
   instead of deriving its result: bind it through a quantified variable or
   a cited vector". Anything else (`concat`, a `let` block) is refused: "P
   computes an argument (concat) that is not matched here".
6. Every quantified variable is bound inside its domain: a byte string's
   length within its `/* a..b */`, an integer within its bounds. Otherwise:
   "P leaves z unbound", "P binds msg to a N-byte value, outside its domain
   a..b", "P binds n to N, outside its domain a..b", "P binds msg, a bytes
   variable, to a value that is not bytes", "P bounds n by a value that is
   not an integer", or "P binds n, of type u64, which is not bound here" for
   a variable this rule does not bound: a `u64`, `f64`, `bool` or `string`
   variable, an integer variable with no bounds, or an integer variable bound
   to a value that is not an integer.
7. The property's `where`, if any, holds for the bound values. Otherwise:
   "P's where does not hold for the vector's inputs", or "P's where cannot be
   evaluated: …" when it holds a call or anything else the sampler does not
   evaluate.
8. Every argument of the call reads a quantified variable, directly or
   through a sibling call. An argument that reads none, such as a call of a
   function with no parameters, holds one value whatever is sampled.
   Otherwise: "P passes argument N through no variable it quantifies over,
   so it restates the vector instead of deriving its result".
9. Every quantified variable admits a value other than the vector's: a
   neighbour of it (a byte with its low bit flipped, a byte appended or
   dropped, or an integer one above or below) lies in its domain and
   satisfies the `where`. A domain of one value (`u8[] /* 0..0 */`, an
   integer with `min` equal to `max`) or a `where` that pins the variable
   (`msg == x"02"`, `len(msg) == 0` against an empty message) does not
   quantify over anything. Otherwise: "P admits only the vector's value for
   msg (its domain and where allow no other), so it restates the vector
   instead of deriving its result". The check is conservative: it tries only
   those neighbours, so a `where` that relates two variables (`a == b`) can
   be refused though it admits other values. Widen the domain or drop the
   `where`.

Steps 5, 8 and 9 keep a property from restating the vector. Without them,
`forall (msg: u8[] /* 0..0 */) => ed25519Verify(PK, msg, SIG) === true`, with
the vector's public key and signature written in as literals, would derive
`true` for any row that passes fidelity, though it checks nothing the vector
does not already say.

So the property `forall (key: u8[] /* 1..1 */, msg: u8[] /* 0..1 */) =>
check(key, msg, tag(key, msg)) === true` derives `check(KEY = 01, MESSAGE =
02, TAG = 0a0b)` = `true` when another vector cites `tag(KEY = 01, MESSAGE =
02)` = `TAG = 0a0b` to the RFC: the property holds for every key and message
in its domain, and the vector's are among them. When neither rule holds, the
refusal names both sections and gives both reasons: "RFC §5.1.7 ("Verify"),
the result citation of V (inputs §7.1), does not state the expected result:
…; and no property derives it: …".

[`tests/fixtures/result-ed25519/`][result-ed25519] does this over the
unmodified RFC 8032: `P-ROUNDTRIP`, `ed25519Verify(unwrap(ed25519PublicKey(seed)),
msg, unwrap(ed25519Sign(seed, msg))) === true` with `msg` in `0..130`, derives
TEST 1, 2, 3 and SHA(abc) of Section 7.1 from their public-key and signature
vectors. TEST 1024 is refused: "P-ROUNDTRIP binds msg to a 1023-byte value,
outside its domain 0..130". Widen the domain to `0..1023` and it is derived
too.

## Authoring notes

- Close the front matter with `--- abstract`.
- Pin `date:` in the front matter as `YYYY-MM-DD`, or every rebuild on
  another day would drift.
- Give a section an explicit anchor as `## Empty input {#empty-input}`.
- Backslash escapes in a code span are passed through as written, so
  `` `"a\"b"` `` is the JSON string `a"b`.
- A refusal's wording may differ slightly from the examples on this page; the
  rule it names is the same.

[profile-hex]: https://github.com/amritk/vector/blob/main/tests/fixtures/profile/profile-hex.md
[transcript]: https://github.com/amritk/vector/blob/main/tests/fixtures/transcript/specs/rfc8448-transcript.md
[survival]: https://github.com/amritk/vector/blob/main/tests/fixtures/kramdown/SURVIVAL.md
[rfc-main]: https://github.com/amritk/vector/tree/main/tests/fixtures/rfc-main
[result-ed25519]: https://github.com/amritk/vector/tree/main/tests/fixtures/result-ed25519
[schema]: https://github.com/amritk/vector/blob/main/schemas/rfc-contract.json
[vocab]: https://github.com/amritk/vector/blob/main/src/spec/contract/vocab.ts
