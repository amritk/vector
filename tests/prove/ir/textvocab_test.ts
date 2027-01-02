import { Suite } from "nish/testing"
import {
  irVocabAttach,
  irVocabAttrArgs,
  irVocabFlag,
  irVocabFunctionAttr,
  irVocabIntrinsic,
  irVocabLinkage,
  irVocabOp,
  irVocabOtherType,
  irVocabParamAttr,
  irVocabPlacing,
  irVocabPredicate,
  irVocabPromise,
} from "../../../src/prove/ir/textvocab"
import { IrOp } from "../../../src/prove/ir/types"

const OPS: string =
  "add sub mul udiv sdiv urem srem shl lshr ashr and or xor icmp select phi freeze trunc zext sext bitcast ptrtoint inttoptr alloca load store getelementptr extractvalue insertvalue call ret br switch unreachable"
const FLAGS: string = "nsw nuw exact disjoint nneg samesign inbounds nusw tail musttail notail volatile atomic fast"

/** The words of `list`, which spaces part. */
const vocabWords = (list: string): string[] => {
  const words: string[] = []
  let rest = list
  let at = rest.indexOf(" ")
  while (at >= 0) {
    words.push(rest.substring(0, at))
    rest = rest.substring(at + 1, rest.length)
    at = rest.indexOf(" ")
  }
  words.push(rest)
  return words
}

/** The flags of `FLAGS` that `op` can carry, as one line. */
const vocabFlags = (op: IrOp): string =>
  vocabWords(FLAGS)
    .filter((flag) => irVocabFlag(op, flag))
    .join(" ")

export const main = (): i32 => {
  const t = new Suite("prove/ir/textvocab")
  for (const word of vocabWords(OPS)) {
    t.eqStr(`the instruction ${word}`, String(irVocabOp(word)), word)
    // What each can carry, from LLVM's language reference.
    let flags = ""
    if (word === "add" || word === "sub" || word === "mul" || word === "shl" || word === "trunc") {
      flags = "nsw nuw"
    } else if (word === "udiv" || word === "sdiv" || word === "lshr" || word === "ashr") {
      flags = "exact"
    } else if (word === "or") {
      flags = "disjoint"
    } else if (word === "zext") {
      flags = "nneg"
    } else if (word === "icmp") {
      flags = "samesign"
    } else if (word === "getelementptr") {
      flags = "nuw inbounds nusw"
    } else if (word === "call") {
      flags = "tail musttail notail"
    }
    t.eqStr(`the flags of ${word}`, vocabFlags(irVocabOp(word)), flags)
  }
  t.eqStr("a tail call is a call", String(irVocabOp("tail")), "call")
  t.eqStr("a musttail call is a call", String(irVocabOp("musttail")), "call")
  t.eqStr("a notail call is a call", String(irVocabOp("notail")), "call")
  for (const word of ["", "fadd", "invoke", "ad", "addd", "ADD", "cmpxchg", "add sub"]) {
    t.eqStr(`no instruction "${word}"`, String(irVocabOp(word)), "")
  }
  t.ok("no empty flag", !irVocabFlag(IrOp.Add, ""))

  for (const word of ["half", "bfloat", "x86_fp80", "fp128", "ppc_fp128", "x86_amx", "token", "label", "target"]) {
    t.ok(`another type, ${word}`, irVocabOtherType(word))
  }
  t.ok("a known type is not another", !irVocabOtherType("double") && !irVocabOtherType("i32"))

  for (const word of ["eq", "ne", "slt", "sle", "sgt", "sge", "ult", "ule", "ugt", "uge"]) {
    t.ok(`the predicate ${word}`, irVocabPredicate(word))
  }
  for (const word of ["oeq", "lt", "samesign", ""]) {
    t.ok(`no predicate "${word}"`, !irVocabPredicate(word))
  }

  const params =
    "noundef nonnull noalias nocapture readonly readnone writeonly writable dead_on_unwind zeroext signext immarg returned nofree allocalign allocptr align dereferenceable dereferenceable_or_null range captures sret byval initializes"
  for (const word of vocabWords(params)) {
    t.ok(`the parameter's attribute ${word}`, irVocabParamAttr(word))
  }
  const ofFunctions =
    "nounwind willreturn mustprogress noreturn readnone readonly writeonly memory speculatable nofree nosync nocallback norecurse nocreateundeforpoison cold hot noinline alwaysinline inlinehint minsize optsize optnone nonlazybind ssp sspstrong sspreq uwtable allocsize allockind"
  for (const word of vocabWords(ofFunctions)) {
    t.ok(`the function's attribute ${word}`, irVocabFunctionAttr(word))
  }
  for (const word of ["inalloca", "swiftself", "nest", "nofpclass", ""]) {
    t.ok(`no attribute "${word}"`, !irVocabParamAttr(word) && !irVocabFunctionAttr(word))
  }
  t.ok("a parameter's attribute is not a function's", !irVocabFunctionAttr("noundef"))
  t.ok("a function's attribute is not a parameter's", !irVocabParamAttr("nounwind"))

  for (const word of ["align", "dereferenceable", "dereferenceable_or_null", "sret", "byval"]) {
    t.eqI32(`${word} carries one thing`, irVocabAttrArgs(word), 1)
  }
  for (const word of ["captures", "memory", "allocsize", "allockind", "initializes"]) {
    t.eqI32(`${word} carries some`, irVocabAttrArgs(word), -1)
  }
  t.eqI32("range carries two", irVocabAttrArgs("range"), 2)
  t.eqI32("uwtable may carry one", irVocabAttrArgs("uwtable"), -2)
  t.eqI32("noundef carries nothing", irVocabAttrArgs("noundef"), 0)

  for (const word of [
    "private",
    "internal",
    "external",
    "available_externally",
    "linkonce",
    "linkonce_odr",
    "weak",
    "weak_odr",
    "extern_weak",
    "common",
  ]) {
    t.ok(`the linkage ${word}`, irVocabLinkage(word))
  }
  t.ok("no other linkage", !irVocabLinkage("appending") && !irVocabLinkage("dso_local"))
  for (const word of ["dso_local", "hidden", "protected", "unnamed_addr", "local_unnamed_addr"]) {
    t.ok(`${word} places a symbol`, irVocabPlacing(word))
  }
  t.ok("thread_local does more", !irVocabPlacing("thread_local") && !irVocabPlacing("private"))

  for (const word of ["range", "align", "dereferenceable", "dereferenceable_or_null"]) {
    t.ok(`!${word} bounds a value`, irVocabPromise(word) && irVocabAttach(word))
  }
  for (const word of [
    "dbg",
    "tbaa",
    "alias.scope",
    "noalias",
    "nonnull",
    "noundef",
    "invariant.load",
    "llvm.loop",
    "prof",
  ]) {
    t.ok(`!${word} bounds none`, irVocabAttach(word) && !irVocabPromise(word))
  }
  t.ok("no other attachment", !irVocabAttach("nontemporal") && !irVocabAttach(""))

  const intrinsics: string[][] = [
    ["llvm.sadd.with.overflow.i32", "llvm.sadd.with.overflow"],
    ["llvm.usub.sat.i8", "llvm.usub.sat"],
    ["llvm.smax.v4i32", "llvm.smax"],
    ["llvm.memcpy.p0.p0.i64", "llvm.memcpy"],
    ["llvm.memcpy.p0i8.p0i8.i64", "llvm.memcpy"],
    ["llvm.trap", "llvm.trap"],
    ["llvm.dbg.declare", "llvm.dbg.declare"],
    ["llvm.memcpy.inline.p0.p0.i64", ""],
    ["llvm.coro.size.i64", ""],
    ["llvm.smax.i", ""],
    ["llvm.smax.ii8", ""],
    ["llvm.smax.x8", ""],
    ["llvm.smax.", ""],
    ["llvm.sma", ""],
    ["i32", ""],
    ["", ""],
  ]
  for (const row of intrinsics) {
    t.eqStr(`the intrinsic of "${row[0]}"`, irVocabIntrinsic(row[0]), row[1])
  }
  return t.done()
}
