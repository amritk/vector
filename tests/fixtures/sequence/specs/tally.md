---
title: "Test fixture: a tally, checked by sequences of calls"
abbrev: fix/tally
docname: draft-tally-00
category: info
ipr: trust200902
submissiontype: independent
v: 3
date: 2026-12-24
author:
  - name: Vector Authors
    org: vector
--- abstract

A test fixture of vector's own, not an RFC: a class with a method of each
kind of result, whose values follow from the numbers added.

--- middle

# Introduction

{::boilerplate bcp14-tagged}

# Interface

~~~ ts-interface
// module: fix/tally
export class Tally {
  constructor(start: i32, label: string);
  add(n: i32): void;
  addAll(bytes: u8[]): i32;
  total(): i32;
  wide(): u64;
  mean(): f64;
  root(): f64;
  third(): f64;
  empty(): boolean;
  name(): string;
  seen(): u8[];
  words(): u32[];
  last(): u8[] | null;
}
export function tallyZero(): i32;
~~~

# Tally {#tally}

A tally MUST keep its start and every number added to it.
{: #R-TALLY}

empty MUST return true when nothing was added.
{: #R-EMPTY}

empty MUST return false after a number was added.
{: #R-FULL}

last MUST return null when nothing was added.
{: #R-NONE}

root MUST be within 1 ulp of the square root of the total.
{: #R-ROOT}

third MUST be within 1e-9 of a third of the total.
{: #R-THIRD}

A tally that starts at 2 is named "a". It is given 3 and then the bytes [01 02], and has the
total 5 and then 8. It has then been given:

~~~
bytes = 03 01 02
last = 02
~~~

As words:

~~~
0x00000003 0x00000001 0x00000002
~~~

A tally that starts at 0 is named "b".

# Vectors {#vectors}

| Id | Call | Expected | Covers | Source | Title |
| --- | --- | --- | --- | --- | --- |
| Q-1 | `new Tally(2, "a")` | not checked | R-TALLY, R-FULL, R-ROOT, R-THIRD | {{tally}} | adding numbers |
| Q-1-ADD | `.add(3)` | not checked | | {{tally}} | add three |
| Q-1-TOTAL | `.total()` | `5` | | {{tally}} | the first total |
| Q-1-ALL | `.addAll([01 02])` | `8` | | {{tally}} | add two bytes |
| Q-1-WIDE | `.wide()` | `8` | | {{tally}} | the total, wide |
| Q-1-MEAN | `.mean()` | `2` | | {{tally}} | the mean of 2, 3, 1 and 2 |
| Q-1-ROOT | `.root()` | `2.8284271247461903` | | {{tally}} | the square root of 8 |
| Q-1-THIRD | `.third()` | `2.6666666667` | | {{tally}} | a third of 8 |
| Q-1-EMPTY | `.empty()` | `false` | | {{tally}} | not empty |
| Q-1-NAME | `.name()` | `"a"` | | {{tally}} | the label |
| Q-1-SEEN | `.seen()` | `bytes = 030102` | | {{tally}} | the numbers added, as bytes |
| Q-1-WORDS | `.words()` | `[0x00000003 0x00000001 0x00000002]` | | {{tally}} | the numbers added, as words |
| Q-1-LAST | `.last()` | `last = 02` | | {{tally}} | the last number added, as a byte |
| Z-1 | `tallyZero()` | `0` | R-TALLY | {{tally}} | a function between two sequences |
| Q-2 | `new Tally(0, "b")` | not checked | R-EMPTY, R-NONE | {{tally}} | nothing added |
| Q-2-EMPTY | `.empty()` | `true` | | {{tally}} | empty |
| Q-2-LAST | `.last()` | `null` | | {{tally}} | no last number |

Tolerance: Q-1-ROOT ulps 1, {{tally}}: "within 1 ulp of the square root of the total"

Tolerance: Q-1-THIRD abs 1e-9, {{tally}}: "within 1e-9 of a third of the total"
