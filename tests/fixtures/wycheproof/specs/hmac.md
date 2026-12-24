---
title: "HMAC-SHA-256 Verification, Tested Against Wycheproof"
abbrev: mac/hmac
docname: draft-hmac-00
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
    title: "HMAC-SHA-256 test vectors, Project Wycheproof"
    author:
      - org: C2SP
    target: https://github.com/C2SP/wycheproof/blob/main/testvectors_v1/hmac_sha256_test.json
    date: false
--- abstract

A test fixture: HMAC-SHA-256 tag verification, whose vectors are read from a file of Project Wycheproof's.

--- middle

# Introduction

{::boilerplate bcp14-tagged}

The expected values are Project Wycheproof's {{WYCHEPROOF}}.

# Interface

~~~ ts-interface
// module: mac/hmac
export const hmacVerify = (key: u8[], msg: u8[], tag: u8[]): boolean
~~~

# Verification

hmacVerify MUST return true for the tag of msg under key, whole or truncated to its first 16 octets.
{: #R-TRUE}

hmacVerify MUST return false for any other tag.
{: #R-FALSE}

# Test Vectors

| Id | Call | Expected | Covers | Source | Title |
|----|------|----------|--------|--------|-------|
| WMAC | `hmacVerify(key, msg, tag)` | `true` | R-TRUE, R-FALSE | {{WYCHEPROOF}} | Wycheproof HMAC-SHA-256 |

Cases: WMAC reads hmac_sha256_test.json, invalid is false

Take: WMAC group keySize 256, the 128-bit keys are another profile's
