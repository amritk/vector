/**
 * `spec/emit/shrink` — how an emitted test makes a failing sample smaller.
 *
 * The search lives in the test, not in `vector spec run`, so a test run by
 * pytest, cargo, go test or node shrinks too, and nothing is rebuilt per
 * candidate. It is one algorithm in five languages: every variable is a list
 * of numbers, 0 the simplest (a byte is itself, a character its place in
 * `shrinkAlphabet`, an integer its distance from `shrinkTo`), and a pass
 * drops runs of numbers, zeroes runs, then halves each number, keeping what
 * still fails for the same reason, until a pass keeps nothing or
 * `_SHRINK_TRIES` inputs were tried.
 */

import { checkSamplesOf, SampleTable } from "../check"
import { ClauseKind, Contract, ForallVar } from "../contract/types"
import { vocabCompareDecimal, vocabIsIntType } from "../contract/vocab"
import { sampleAlphabet } from "../sample/property"
import { sampleRange } from "../sample/smt"

/**
 * The name of a function beside a property's check: `_fails_x` for `clause_x`.
 *
 * @param what the prefix that takes `clause`'s place
 * @param clauseFn the check's name, `clause_` and the clause's id
 * @returns the function's name
 */
export const shrinkFn = (what: string, clauseFn: string): string => `${what}${clauseFn.substring(6, clauseFn.length)}`

/**
 * The value an integer variable shrinks towards: 0, or the bound nearest it.
 *
 * @param v an integer variable
 * @returns the value in decimal
 */
export const shrinkTo = (v: ForallVar): string => {
  const range = sampleRange(v)
  if (range.isErr()) {
    return "0"
  }
  const r = range.value
  const lo = 0 < r.length ? r[0] : toI64(0)
  const hi = 1 < r.length ? r[1] : toI64(0)
  if (v.type === "u64") {
    return `${toU64(lo)}`
  }
  return lo > toI64(0) ? `${lo}` : hi < toI64(0) ? `${hi}` : "0"
}

/**
 * The fewest numbers a variable's list may hold.
 *
 * @param v the variable
 * @returns its shortest length, or 1 for an integer
 */
export const shrinkLeast = (v: ForallVar): i32 => (vocabIsIntType(v.type) ? 1 : v.minLen)

/**
 * Whether an integer variable's value is below the one it shrinks towards, as
 * an expression of the emitted test.
 *
 * @param v an integer variable
 * @param value the value, as an expression
 * @param to what it shrinks towards, as an expression
 * @returns the comparison, or `false` for an unsigned type, which shrinks
 *   towards its lower bound
 */
export const shrinkDown = (v: ForallVar, value: string, to: string): string =>
  v.type.startsWith("u") ? "false" : `${value} < ${to}`

/**
 * A `shrinkTo` value as the i64 with its bits, for a language whose shrinker
 * counts in 64 bits.
 *
 * @param to the value in decimal
 * @returns the i64 in decimal
 */
export const shrinkBits = (to: string): string => {
  if (vocabCompareDecimal(to, "9223372036854775807") <= 0) {
    return to
  }
  let bits: u64 = toU64(0)
  for (let i = 0; i < to.length; i++) {
    bits = bits * toU64(10) + toU64(to.charCodeAt(i) - 48)
  }
  return `${toI64(bits)}`
}

/**
 * Whether a contract's emitted test samples a property, and so needs the
 * shrinker.
 *
 * @param c the contract
 * @param table the samples it is emitted with
 * @returns whether some property has a sample
 */
export const shrinkWanted = (c: Contract, table: SampleTable): boolean =>
  c.clauses.some((k) => k.kind === ClauseKind.Property && checkSamplesOf(table, k.id).length > 0)

/** Where a character code stands among simpler ones: digits, capitals, small letters, the rest, then controls. */
const shrinkClass = (code: i32): i32 => {
  if (code >= 48 && code <= 57) {
    return 0
  }
  if (code >= 65 && code <= 90) {
    return 1
  }
  if (code >= 97 && code <= 122) {
    return 2
  }
  return code >= 32 ? 3 : 4
}

/**
 * A string variable's characters, the simplest first.
 *
 * @param v the variable
 * @returns its alphabet's characters, each once
 */
export const shrinkAlphabet = (v: ForallVar): string => {
  const has: boolean[] = new Array<boolean>(128)
  for (const ch of sampleAlphabet(v)) {
    const code = 0 < ch.length ? ch.charCodeAt(0) : 0
    if (code >= 0 && code < has.length) {
      has[code] = true
    }
  }
  const out: string[] = []
  for (let kind = 0; kind < 5; kind++) {
    for (let code = 0; code < has.length; code++) {
      if (code < has.length && has[code] && shrinkClass(code) === kind) {
        out.push(String.fromCharCode(code))
      }
    }
  }
  return out.join("")
}

/** The shrinker a Nish test defines: the search itself. */
export const SHRINK_NISH: string = `declare function getenv(name: string): string | null;

/** The most inputs one failing sample's shrinking tries. */
const SHRINK_TRIES: u32 = 500;

/** Whether a failing sample is shrunk: not when VECTOR_NO_SHRINK is set. */
const shrinkOn = (): boolean => (getenv("VECTOR_NO_SHRINK") ?? "") === "";

/** Whether an input is in its property's domain and fails for the reason \`s.why\`. */
type ShrinkSame = (s: Shrink, xs: u64[][]) => boolean;

/**
 * A failing input being made smaller: for each variable a list of numbers, 0
 * the simplest, its shortest length, and whether it lies below what it shrinks to.
 */
class Shrink {
  xs: u64[][];
  least: i32[];
  below: boolean[];
  tries: u32;
  kept: u32;
  stopped: boolean;
  same: ShrinkSame;
  why: string;

  constructor(same: ShrinkSame, why: string) {
    this.xs = [];
    this.least = [];
    this.below = [];
    this.tries = 0;
    this.kept = 0;
    this.stopped = false;
    this.same = same;
    this.why = why;
  }

  add(x: u64[], least: i32, below: boolean): void {
    this.xs.push(x);
    this.least.push(least);
    this.below.push(below);
  }

  said(): string {
    const how: string = this.kept > 0 ? "shrunk" : "no smaller input failed the same way";
    return \`\${how} (tries: \${this.tries}\${this.stopped ? ", the limit" : ""}): \`;
  }
}

const shrinkAt = (xs: u64[][], j: i32): u64[] => (j >= 0 && j < xs.length ? xs[j] : []);

/** Tries \`next\`, and keeps it when it fails the same way. */
const shrinkTry = (s: Shrink, next: u64[][]): boolean => {
  if (s.tries >= SHRINK_TRIES) {
    s.stopped = true;
    return false;
  }
  s.tries += 1;
  if (!s.same(s, next)) {
    return false;
  }
  s.xs = next;
  s.kept += 1;
  return true;
};

/** Variables \`a\` up to \`b\` with their \`k\` numbers from \`i\` dropped, or set to 0: tried when that changes any. */
const shrinkCut = (
  s: Shrink, a: i32, b: i32, i: u32, k: u32, drop: boolean,
): boolean => {
  const next: u64[][] = [];
  let changed: boolean = false;
  for (let j: i32 = 0; j < s.xs.length && j < s.least.length; j += 1) {
    const x: u64[] = s.xs[j];
    const least: i32 = s.least[j];
    const y: u64[] = [];
    let nonzero: boolean = false;
    for (let n: i32 = 0; n < x.length; n += 1) {
      if (toU32(n) < i || toU32(n) - i >= k) {
        y.push(x[n]);
      } else {
        nonzero = nonzero || x[n] > toU64(0);
        if (!drop) {
          y.push(toU64(0));
        }
      }
    }
    const cut: boolean = j >= a && j < b && (drop ? y.length < x.length && y.length >= least : nonzero);
    next.push(cut ? y : x);
    changed = changed || cut;
  }
  return changed && shrinkTry(s, next);
};

/** Ever shorter runs of numbers cut from variables \`a\` up to \`b\`, at the same places in each. */
const shrinkCuts = (s: Shrink, a: i32, b: i32, drop: boolean): void => {
  let k: u32 = shrinkLongest(s, a, b);
  while (k > toU32(0)) {
    let i: u32 = 0;
    while (i < shrinkLongest(s, a, b) && !s.stopped) {
      if (!shrinkCut(s, a, b, i, k, drop)) {
        i += k;
      }
    }
    k = k >> toU32(1);
  }
};

const shrinkLongest = (s: Shrink, a: i32, b: i32): u32 => {
  let longest: u32 = 0;
  for (let j: i32 = a; j < b; j += 1) {
    longest = Math.max(longest, toU32(shrinkAt(s.xs, j).length));
  }
  return longest;
};

/** Number \`i\` of variable \`j\` as \`v\`, tried. */
const shrinkPut = (s: Shrink, j: i32, i: i32, v: u64): boolean => {
  const next: u64[][] = [];
  for (let m: i32 = 0; m < s.xs.length; m += 1) {
    const x: u64[] = s.xs[m];
    next.push(m === j ? x.map((w: u64, n: i32): u64 => (n === i ? v : w)) : x);
  }
  return shrinkTry(s, next);
};

/** Halves number \`i\` of variable \`j\` towards the least that still fails; the cuts have tried 0. */
const shrinkLower = (s: Shrink, j: i32, i: i32): void => {
  const x: u64[] = shrinkAt(s.xs, j);
  let low: u64 = 0;
  let high: u64 = i >= 0 && i < x.length ? x[i] : toU64(0);
  while (high > low && high - low > toU64(1) && !s.stopped) {
    const mid: u64 = low + ((high - low) >> toU64(1));
    if (shrinkPut(s, j, i, mid)) {
      high = mid;
    } else {
      low = mid;
    }
  }
};

/** Makes \`s\` smaller while it fails the same way, until a pass over its variables changes nothing. No clock, no randomness. */
const shrinkRun = (s: Shrink): void => {
  const n: i32 = toI32(s.xs.length);
  let again: boolean = true;
  while (again && !s.stopped) {
    const before: u32 = s.kept;
    if (n > 1) {
      shrinkCuts(s, 0, n, true);
      shrinkCuts(s, 0, n, false);
    }
    for (let j: i32 = 0; j < n; j += 1) {
      shrinkCuts(s, j, j + 1, true);
      shrinkCuts(s, j, j + 1, false);
      const x: u64[] = shrinkAt(s.xs, j);
      for (let i: i32 = 0; i < x.length; i += 1) {
        shrinkLower(s, j, i);
      }
    }
    again = s.kept !== before;
  }
};`

/** The Nish shrinker's integers. */
export const SHRINK_NISH_GAP: string = `const shrinkOne = (xs: u64[][], j: i32): u64 => {
  const x: u64[] = shrinkAt(xs, j);
  return 0 < x.length ? x[0] : toU64(0);
};

const shrinkBelow = (s: Shrink, j: i32): boolean => j >= 0 && j < s.below.length && s.below[j];

/** An integer as its distance from \`to\`, the simplest value of its domain, and back. */
const shrinkGap = (below: boolean, v: u64, to: i64): u64 => (below ? toU64(to) - v : v - toU64(to));
const shrinkBack = (below: boolean, gap: u64, to: i64): u64 => (below ? toU64(to) - gap : toU64(to) + gap);`

/** The Nish shrinker's bytes. */
export const SHRINK_NISH_BYTES: string = `/** Bytes as numbers, and back. */
const shrinkBytes = (v: u8[]): u64[] => v.map((b: u8): u64 => toU64(b));
const shrinkToBytes = (x: u64[]): u8[] => x.map((n: u64): u8 => toU8(n));`

/** The Nish shrinker's strings. */
export const SHRINK_NISH_TEXT: string = `/** A string as its characters' places in \`alphabet\`, and back. */
const shrinkRanks = (alphabet: string, v: string): u64[] => {
  const out: u64[] = [];
  for (let i: i32 = 0; i < v.length; i += 1) {
    out.push(toU64(toI64(alphabet.indexOf(v.substring(i, i + 1)))));
  }
  return out;
};
const shrinkText = (alphabet: string, x: u64[]): string => {
  const out: string[] = [];
  for (const r of x) {
    const n: i32 = toI32(r);
    if (n >= 0 && n < alphabet.length) {
      out.push(alphabet.substring(n, n + 1));
    }
  }
  return out.join("");
};

/** A string in quotes on one line, a control character as \\xNN. */
const shrinkQuote = (v: string): string => {
  const hex: string = "0123456789abcdef";
  const out: string[] = [];
  for (let i: i32 = 0; i < v.length; i += 1) {
    const ch: string = v.substring(i, i + 1);
    const code: i32 = toI32(v.charCodeAt(i));
    if (code < 32) {
      out.push(\`\\\\x\${hex.substring(code >> 4, (code >> 4) + 1)}\${hex.substring(code & 15, (code & 15) + 1)}\`);
    } else {
      out.push(ch === "\\"" || ch === "\\\\" ? \`\\\\\${ch}\` : ch);
    }
  }
  return \`"\${out.join("")}"\`;
};`

/** The shrinker a Python test with a property defines. */
export const SHRINK_PY: string = `# The most inputs one failing sample's shrinking tries.
_SHRINK_TRIES = 500


def _shrunk(t, line):
    """After a failed sample: prints the smaller input line() finds, unless VECTOR_NO_SHRINK is set."""
    if not os.environ.get("VECTOR_NO_SHRINK"):
        sys.stdout.flush()
        more = line()
        t.detail += "; " + more
        print("      " + more)
    return False


class _Shrink:
    """Makes a failing input smaller while same(it) holds. Each variable is a list of
    numbers, 0 the simplest, with its shortest length; no clock and no randomness."""

    def __init__(self, xs, least, same):
        self.xs, self.least, self.same = xs, least, same
        self.tries, self.kept, self.stopped = 0, 0, False
        again = True
        while again and not self.stopped:
            before = self.kept
            if len(xs) > 1:
                self.cuts(range(len(xs)))
            for j in range(len(xs)):
                self.cuts([j])
                for i in range(len(self.xs[j])):
                    self.lower(j, i)
            again = self.kept != before

    def attempt(self, xs):
        if self.tries >= _SHRINK_TRIES:
            self.stopped = True
            return False
        self.tries += 1
        try:
            if not self.same(xs):
                return False
        except Exception:
            return False
        self.xs = xs
        self.kept += 1
        return True

    def cuts(self, vs):
        """Drops, then zeroes, ever shorter runs of numbers, at the same places in each of vs."""
        for drop in (True, False):
            k = max(len(self.xs[j]) for j in vs)
            while k > 0:
                i = 0
                while i < max(len(self.xs[j]) for j in vs) and not self.stopped:
                    if not self.cut(vs, i, k, drop):
                        i += k
                k //= 2

    def cut(self, vs, i, k, drop):
        xs = list(self.xs)
        for j in vs:
            x = xs[j]
            run = x[i : i + k]
            if drop and len(x) - len(run) >= self.least[j]:
                xs[j] = x[:i] + x[i + k :]
            elif not drop:
                xs[j] = x[:i] + [0] * len(run) + x[i + k :]
        return xs != self.xs and self.attempt(xs)

    def lower(self, j, i):
        """Halves towards the least number that still fails; cuts has tried 0."""
        low, high = 0, self.xs[j][i]
        while high - low > 1 and not self.stopped:
            mid = low + (high - low) // 2
            x = self.xs[j]
            if self.attempt(self.xs[:j] + [x[:i] + [mid] + x[i + 1 :]] + self.xs[j + 1 :]):
                high = mid
            else:
                low = mid

    def said(self):
        how = "shrunk" if self.kept > 0 else "no smaller input failed the same way"
        return f"{how} (tries: {self.tries}{', the limit' if self.stopped else ''}): "


def _back(gap, v, to):
    """The integer gap away from to, on v's side."""
    return to - gap if v < to else to + gap


def _quoted(s):
    esc = [f"\\\\x{ord(c):02x}" if c < " " else "\\\\" + c if c in '"\\\\' else c for c in s]
    return '"' + "".join(esc) + '"'`

/** The shrinker a Rust test with a property defines. */
export const SHRINK_RS: string = `/// The most inputs one failing sample's shrinking tries.
const _SHRINK_TRIES: u32 = 500;

/// After a failed sample: prints the smaller input \`line\` finds, unless VECTOR_NO_SHRINK is set.
fn _shrunk(t: &mut Suite, line: &dyn Fn() -> String) -> bool {
    if std::env::var_os("VECTOR_NO_SHRINK").map_or(true, |v| v.is_empty()) {
        let more = line();
        t.detail.push_str(&format!("; {}", more));
        println!("      {}", more);
    }
    false
}

/// Makes a failing input smaller while \`same\` holds of it. Each variable is a list of
/// numbers, 0 the simplest, with its shortest length; no clock and no randomness.
struct _Shrink<'a> {
    xs: Vec<Vec<u64>>,
    least: Vec<usize>,
    same: &'a dyn Fn(&[Vec<u64>]) -> bool,
    tries: u32,
    kept: u32,
    stopped: bool,
}

impl<'a> _Shrink<'a> {
    fn run(xs: Vec<Vec<u64>>, least: Vec<usize>, same: &'a dyn Fn(&[Vec<u64>]) -> bool) -> _Shrink<'a> {
        let n = xs.len();
        let mut s = _Shrink { xs, least, same, tries: 0, kept: 0, stopped: false };
        let mut again = true;
        while again && !s.stopped {
            let before = s.kept;
            if n > 1 {
                s.cuts(0, n);
            }
            for j in 0..n {
                s.cuts(j, j + 1);
                for i in 0..s.xs[j].len() {
                    s.lower(j, i);
                }
            }
            again = s.kept != before;
        }
        s
    }

    fn attempt(&mut self, xs: Vec<Vec<u64>>) -> bool {
        if self.tries >= _SHRINK_TRIES {
            self.stopped = true;
            return false;
        }
        self.tries += 1;
        let same = self.same;
        let held = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| same(&xs)));
        if !held.unwrap_or(false) {
            return false;
        }
        self.xs = xs;
        self.kept += 1;
        true
    }

    fn longest(&self, a: usize, b: usize) -> usize {
        self.xs[a..b].iter().map(|x| x.len()).max().unwrap_or(0)
    }

    /// Drops, then zeroes, ever shorter runs of numbers, at the same places in variables \`a..b\`.
    fn cuts(&mut self, a: usize, b: usize) {
        for drop in [true, false] {
            let mut k = self.longest(a, b);
            while k > 0 {
                let mut i = 0;
                while i < self.longest(a, b) && !self.stopped {
                    if !self.cut(a, b, i, k, drop) {
                        i += k;
                    }
                }
                k /= 2;
            }
        }
    }

    fn cut(&mut self, a: usize, b: usize, i: usize, k: usize, drop: bool) -> bool {
        let mut xs = self.xs.clone();
        for j in a..b {
            let x = &mut xs[j];
            let run = i.min(x.len())..(i + k).min(x.len());
            if !drop {
                x[run].fill(0);
            } else if x.len() - run.len() >= self.least[j] {
                x.drain(run);
            }
        }
        xs != self.xs && self.attempt(xs)
    }

    /// Halves towards the least number that still fails; \`cuts\` has tried 0.
    fn lower(&mut self, j: usize, i: usize) {
        let (mut low, mut high) = (0, self.xs[j][i]);
        while high - low > 1 && !self.stopped {
            let mid = low + (high - low) / 2;
            let mut xs = self.xs.clone();
            xs[j][i] = mid;
            if self.attempt(xs) {
                high = mid;
            } else {
                low = mid;
            }
        }
    }

    fn said(&self) -> String {
        let how = if self.kept > 0 { "shrunk" } else { "no smaller input failed the same way" };
        format!("{} (tries: {}{}): ", how, self.tries, if self.stopped { ", the limit" } else { "" })
    }
}

/// An integer's distance from \`to\`, the simplest value of its variable.
fn _gap(v: i128, to: i128) -> Vec<u64> {
    vec![(v - to).unsigned_abs() as u64]
}

/// The integer \`gap\` away from \`to\`, on \`v\`'s side.
fn _back(gap: &[u64], v: i128, to: i128) -> i128 {
    if v < to { to - gap[0] as i128 } else { to + gap[0] as i128 }
}

fn _bytes(x: &[u64]) -> Vec<u8> {
    x.iter().map(|n| *n as u8).collect()
}

/// A string as its characters' places in \`alphabet\`, the simplest first.
fn _places(s: &str, alphabet: &str) -> Vec<u64> {
    s.chars().map(|c| alphabet.find(c).unwrap_or(0) as u64).collect()
}

fn _text(x: &[u64], alphabet: &str) -> String {
    x.iter().map(|n| alphabet.as_bytes()[*n as usize] as char).collect()
}

fn _quoted(s: &str) -> String {
    let mut out = String::from("\\"");
    for c in s.chars() {
        if c < ' ' {
            out.push_str(&format!("\\\\x{:02x}", c as u32));
        } else {
            if c == '"' || c == '\\\\' {
                out.push('\\\\');
            }
            out.push(c);
        }
    }
    out.push('"');
    out
}`

/** The shrinker a Go test with a property defines. */
export const SHRINK_GO: string = `// The most inputs one failing sample's shrinking tries.
const _shrinkTries = 500

// _shrunk, after a failed sample, prints the smaller input line finds, unless VECTOR_NO_SHRINK is set.
func _shrunk(t *Suite, line func() string) bool {
	if os.Getenv("VECTOR_NO_SHRINK") == "" {
		more := line()
		t.detail += "; " + more
		fmt.Printf("      %s\\n", more)
	}
	return false
}

// _Shrink makes a failing input smaller while same holds of it. Each variable is a list of
// numbers, 0 the simplest, with its shortest length; no clock and no randomness.
type _Shrink struct {
	xs      [][]uint64
	least   []int
	same    func(xs [][]uint64) bool
	tries   int
	kept    int
	stopped bool
}

func _shrink(xs [][]uint64, least []int, same func(xs [][]uint64) bool) *_Shrink {
	s := &_Shrink{xs: xs, least: least, same: same}
	for again := true; again && !s.stopped; {
		before := s.kept
		if len(xs) > 1 {
			s.cuts(0, len(xs))
		}
		for j := range xs {
			s.cuts(j, j+1)
			for i := 0; i < len(s.xs[j]); i++ {
				s.lower(j, i)
			}
		}
		again = s.kept != before
	}
	return s
}

func (s *_Shrink) attempt(xs [][]uint64) bool {
	if s.tries >= _shrinkTries {
		s.stopped = true
		return false
	}
	s.tries++
	if !s.held(xs) {
		return false
	}
	s.xs = xs
	s.kept++
	return true
}

func (s *_Shrink) held(xs [][]uint64) (ok bool) {
	defer func() {
		if recover() != nil {
			ok = false
		}
	}()
	return s.same(xs)
}

func (s *_Shrink) longest(a int, b int) int {
	n := 0
	for _, x := range s.xs[a:b] {
		if len(x) > n {
			n = len(x)
		}
	}
	return n
}

// cuts drops, then zeroes, ever shorter runs of numbers, at the same places in variables a up to b.
func (s *_Shrink) cuts(a int, b int) {
	for _, drop := range []bool{true, false} {
		for k := s.longest(a, b); k > 0; k /= 2 {
			for i := 0; i < s.longest(a, b) && !s.stopped; {
				if !s.cut(a, b, i, k, drop) {
					i += k
				}
			}
		}
	}
}

func (s *_Shrink) cut(a int, b int, i int, k int, drop bool) bool {
	xs := append([][]uint64{}, s.xs...)
	changed := false
	for j := a; j < b; j++ {
		x := append([]uint64{}, s.xs[j]...)
		end := i + k
		if end > len(x) {
			end = len(x)
		}
		if i >= end {
			continue
		}
		if drop {
			if len(x)-(end-i) >= s.least[j] {
				xs[j] = append(x[:i], x[end:]...)
				changed = true
			}
			continue
		}
		for n := i; n < end; n++ {
			changed = changed || x[n] != 0
			x[n] = 0
		}
		xs[j] = x
	}
	return changed && s.attempt(xs)
}

// lower halves towards the least number that still fails; cuts has tried 0.
func (s *_Shrink) lower(j int, i int) {
	low, high := uint64(0), s.xs[j][i]
	for high-low > 1 && !s.stopped {
		mid := low + (high-low)/2
		xs := append([][]uint64{}, s.xs...)
		xs[j] = append([]uint64{}, s.xs[j]...)
		xs[j][i] = mid
		if s.attempt(xs) {
			high = mid
		} else {
			low = mid
		}
	}
}

func (s *_Shrink) said() string {
	how, limit := "no smaller input failed the same way", ""
	if s.kept > 0 {
		how = "shrunk"
	}
	if s.stopped {
		limit = ", the limit"
	}
	return fmt.Sprintf("%s (tries: %d%s): ", how, s.tries, limit)
}

// _gap is an integer's distance from to, the simplest value of its variable; down says it is below.
func _gap(down bool, v uint64, to int64) []uint64 {
	if down {
		return []uint64{uint64(to) - v}
	}
	return []uint64{v - uint64(to)}
}

// _back is the integer that _gap gave gap for.
func _back(down bool, gap []uint64, to int64) uint64 {
	if down {
		return uint64(to) - gap[0]
	}
	return uint64(to) + gap[0]
}

func _numbers(b []byte) []uint64 {
	x := make([]uint64, len(b))
	for i, v := range b {
		x[i] = uint64(v)
	}
	return x
}

func _bytes(x []uint64) []byte {
	b := make([]byte, len(x))
	for i, v := range x {
		b[i] = byte(v)
	}
	return b
}

// _places is a string as its characters' places in alphabet, the simplest first.
func _places(s string, alphabet string) []uint64 {
	x := make([]uint64, len(s))
	for i := range x {
		x[i] = uint64(strings.IndexByte(alphabet, s[i]))
	}
	return x
}

func _text(x []uint64, alphabet string) string {
	b := make([]byte, len(x))
	for i, v := range x {
		b[i] = alphabet[v]
	}
	return string(b)
}

func _quoted(s string) string {
	out := "\\""
	for _, c := range s {
		if c < ' ' {
			out += fmt.Sprintf("\\\\x%02x", c)
		} else if c == '"' || c == '\\\\' {
			out += "\\\\" + string(c)
		} else {
			out += string(c)
		}
	}
	return out + "\\""
}`

/** The shrinker a TypeScript test with a property defines. */
export const SHRINK_TS: string = `/** The most inputs one failing sample's shrinking tries. */
const _SHRINK_TRIES = 500

/** After a failed sample: prints the smaller input \`line\` finds, unless VECTOR_NO_SHRINK is set. */
function _shrunk(t: Suite, line: () => string): boolean {
  if (!process.env.VECTOR_NO_SHRINK) {
    const more = line()
    t.detail += "; " + more
    console.log("      " + more)
  }
  return false
}

/**
 * Makes a failing input smaller while \`same\` holds of it. Each variable is a list of
 * numbers, 0 the simplest, with its shortest length; no clock and no randomness.
 */
class _Shrink {
  xs: bigint[][]
  least: number[]
  same: (xs: bigint[][]) => boolean
  tries = 0
  kept = 0
  stopped = false

  constructor(xs: bigint[][], least: number[], same: (xs: bigint[][]) => boolean) {
    this.xs = xs
    this.least = least
    this.same = same
    let again = true
    while (again && !this.stopped) {
      const before = this.kept
      if (xs.length > 1) {
        this.cuts(0, xs.length)
      }
      for (let j = 0; j < xs.length; j++) {
        this.cuts(j, j + 1)
        for (let i = 0; i < this.xs[j].length; i++) {
          this.lower(j, i)
        }
      }
      again = this.kept !== before
    }
  }

  attempt(xs: bigint[][]): boolean {
    if (this.tries >= _SHRINK_TRIES) {
      this.stopped = true
      return false
    }
    this.tries += 1
    try {
      if (!this.same(xs)) {
        return false
      }
    } catch {
      return false
    }
    this.xs = xs
    this.kept += 1
    return true
  }

  longest(a: number, b: number): number {
    return Math.max(...this.xs.slice(a, b).map((x) => x.length))
  }

  /** Drops, then zeroes, ever shorter runs of numbers, at the same places in variables \`a\` up to \`b\`. */
  cuts(a: number, b: number): void {
    for (const drop of [true, false]) {
      for (let k = this.longest(a, b); k > 0; k = Math.floor(k / 2)) {
        let i = 0
        while (i < this.longest(a, b) && !this.stopped) {
          if (!this.cut(a, b, i, k, drop)) {
            i += k
          }
        }
      }
    }
  }

  cut(a: number, b: number, i: number, k: number, drop: boolean): boolean {
    let changed = false
    const xs = this.xs.map((x, j) => {
      const run = x.slice(i, i + k)
      const cut = drop ? run.length > 0 && x.length - run.length >= this.least[j] : run.some((n) => n !== 0n)
      if (j < a || j >= b || !cut) {
        return x
      }
      changed = true
      return [...x.slice(0, i), ...(drop ? [] : run.map(() => 0n)), ...x.slice(i + k)]
    })
    return changed && this.attempt(xs)
  }

  /** Halves towards the least number that still fails; \`cuts\` has tried 0. */
  lower(j: number, i: number): void {
    let low = 0n
    let high = this.xs[j][i]
    while (high - low > 1n && !this.stopped) {
      const mid = low + (high - low) / 2n
      if (this.attempt(this.xs.map((x, m) => (m === j ? x.map((n, at) => (at === i ? mid : n)) : x)))) {
        high = mid
      } else {
        low = mid
      }
    }
  }

  said(): string {
    const how = this.kept > 0 ? "shrunk" : "no smaller input failed the same way"
    return how + " (tries: " + this.tries + (this.stopped ? ", the limit" : "") + "): "
  }
}

/** An integer's distance from \`to\`, the simplest value of its variable. */
function _gap(v: number | bigint, to: bigint): bigint[] {
  return [BigInt(v) < to ? to - BigInt(v) : BigInt(v) - to]
}

/** The integer \`gap\` away from \`to\`, on \`v\`'s side. */
function _back(gap: bigint[], v: number | bigint, to: bigint): bigint {
  return BigInt(v) < to ? to - gap[0] : to + gap[0]
}

/** A string as its characters' places in \`alphabet\`, the simplest first. */
function _places(s: string, alphabet: string): bigint[] {
  return Array.from(s, (c) => BigInt(alphabet.indexOf(c)))
}

function _text(x: bigint[], alphabet: string): string {
  return x.map((n) => alphabet[Number(n)]).join("")
}

function _quoted(s: string): string {
  const esc = (c: string) => (c < " " ? "\\\\x" + c.charCodeAt(0).toString(16).padStart(2, "0") : '"\\\\'.includes(c) ? "\\\\" + c : c)
  return '"' + Array.from(s, esc).join("") + '"'
}`
