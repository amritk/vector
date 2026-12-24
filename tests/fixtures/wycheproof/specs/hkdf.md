---
title: "HKDF with SHA-256, Tested Against Wycheproof"
abbrev: kdf/hkdf
docname: draft-hkdf-00
category: info
ipr: trust200902
submissiontype: independent
v: 3
date: 2026-12-24
author:
  - name: Vector Authors
    org: vector
informative:
  WYCHEPROOF:
    title: "HKDF-SHA-256 test vectors, Project Wycheproof"
    author:
      - org: C2SP
    target: https://github.com/C2SP/wycheproof/blob/main/testvectors_v1/hkdf_sha256_test.json
    date: false
--- abstract

A test fixture: HKDF with SHA-256, whose vectors are read from a file of Project Wycheproof's.

--- middle

# Introduction

{::boilerplate bcp14-tagged}

The expected values are Project Wycheproof's {{WYCHEPROOF}}.

# Interface

~~~ ts-interface
// module: kdf/hkdf
export const hkdfSha256 = (ikm: u8[], salt: u8[], info: u8[], size: i32): u8[] | null
~~~

# Derivation

hkdfSha256 MUST return the first size octets of the HKDF-SHA-256 output keying material.
{: #R-OKM}

hkdfSha256 MUST return null when size is more than 255 times 32.
{: #R-SIZE}

# Test Vectors

| Id | Call | Expected | Covers | Source | Title |
|----|------|----------|--------|--------|-------|
| WHKDF | `hkdfSha256(ikm, salt, info, size)` | `okm` | R-OKM, R-SIZE | {{WYCHEPROOF}} | Wycheproof HKDF-SHA-256 |

Cases: WHKDF reads hkdf_sha256_test.json, invalid is null

Skip: WHKDF flag MaximalOutputSize, 8160 octets of output each is more than a test should print

Limit: WHKDF 1 of a kind, one of each kind of case is enough for a fixture
