/**
 * `prove/ir/textvocab` — every name of LLVM's IR that vector knows:
 * instructions, flags, attributes, attachments and intrinsics. A name that is
 * not here is refused where it is read, because one that was dropped could be
 * the one that makes an execution undefined.
 */

import { IrOp } from "./types"

/** Every operation, which prints as the word that names it. */
const irVocabOps = (): IrOp[] => [
  IrOp.Add,
  IrOp.Sub,
  IrOp.Mul,
  IrOp.Udiv,
  IrOp.Sdiv,
  IrOp.Urem,
  IrOp.Srem,
  IrOp.Shl,
  IrOp.Lshr,
  IrOp.Ashr,
  IrOp.And,
  IrOp.Or,
  IrOp.Xor,
  IrOp.Icmp,
  IrOp.Select,
  IrOp.Phi,
  IrOp.Freeze,
  IrOp.Trunc,
  IrOp.Zext,
  IrOp.Sext,
  IrOp.Bitcast,
  IrOp.Ptrtoint,
  IrOp.Inttoptr,
  IrOp.Alloca,
  IrOp.Load,
  IrOp.Store,
  IrOp.Getelementptr,
  IrOp.Extractvalue,
  IrOp.Insertvalue,
  IrOp.Call,
  IrOp.Ret,
  IrOp.Br,
  IrOp.Switch,
  IrOp.Unreachable,
]

/** Whether `word` is one of the words of `list`, which has a space at each end. */
const irVocabIn = (list: string, word: string): boolean => word !== "" && list.indexOf(` ${word} `) >= 0

/** Whether one part of an intrinsic's name is a type, as in `.p0.p0i8.v4i32`. */
const irVocabIsType = (part: string): boolean => {
  let digits = false
  for (let i = 0; i < part.length; i++) {
    const c = part.charCodeAt(i)
    if (c >= 48 && c <= 57) {
      digits = true
    } else if ((c !== 105 && c !== 112 && c !== 118) || (i > 0 && !digits)) {
      return false
    } else {
      digits = false
    }
  }
  return digits
}

/**
 * Finds the instruction a word names.
 *
 * @param word the word at the head of an instruction
 * @returns the operation, or `IrOp.None` for one vector does not know
 */
export const irVocabOp = (word: string): IrOp => {
  if (irVocabIn(" tail musttail notail ", word)) {
    return IrOp.Call
  }
  for (const op of irVocabOps()) {
    if (String(op) === word) {
      return op
    }
  }
  return IrOp.None
}

/**
 * Says whether an instruction can carry a flag.
 *
 * @param op the instruction
 * @param flag the flag's word
 * @returns whether vector knows the flag on that instruction
 */
export const irVocabFlag = (op: IrOp, flag: string): boolean => {
  switch (op) {
    case IrOp.Add:
    case IrOp.Sub:
    case IrOp.Mul:
    case IrOp.Shl:
    case IrOp.Trunc:
      return irVocabIn(" nsw nuw ", flag)
    case IrOp.Udiv:
    case IrOp.Sdiv:
    case IrOp.Lshr:
    case IrOp.Ashr:
      return flag === "exact"
    case IrOp.Or:
      return flag === "disjoint"
    case IrOp.Zext:
      return flag === "nneg"
    case IrOp.Icmp:
      return flag === "samesign"
    case IrOp.Getelementptr:
      return irVocabIn(" inbounds nusw nuw ", flag)
    case IrOp.Call:
      return irVocabIn(" tail musttail notail ", flag)
    default:
      return false
  }
}

/**
 * Says whether a word is a type of LLVM's that vector does not read, so that
 * it is refused as a type and not as a flag.
 *
 * @param word the word
 * @returns whether it is one
 */
export const irVocabOtherType = (word: string): boolean =>
  irVocabIn(" half bfloat fp128 x86_fp80 ppc_fp128 x86_amx token label target ", word)

/**
 * Says whether a word is an integer comparison's predicate.
 *
 * @param word the word
 * @returns whether it is one
 */
export const irVocabPredicate = (word: string): boolean => irVocabIn(" eq ne slt sle sgt sge ult ule ugt uge ", word)

/**
 * Says whether a word is a parameter's or a return value's attribute.
 *
 * @param word the attribute's name, without what it carries
 * @returns whether vector knows it
 */
export const irVocabParamAttr = (word: string): boolean =>
  irVocabIn(
    " noundef nonnull noalias nocapture readonly readnone writeonly writable dead_on_unwind zeroext signext immarg returned nofree allocalign allocptr align dereferenceable dereferenceable_or_null range captures initializes sret byval ",
    word,
  )

/**
 * Says whether a word is a function's attribute.
 *
 * @param word the attribute's name, without what it carries
 * @returns whether vector knows it
 */
export const irVocabFunctionAttr = (word: string): boolean =>
  irVocabIn(
    " nounwind willreturn mustprogress noreturn readnone readonly writeonly memory speculatable nofree nosync nocallback norecurse nocreateundeforpoison cold hot noinline alwaysinline inlinehint minsize optsize optnone nonlazybind ssp sspstrong sspreq uwtable allocsize allockind ",
    word,
  )

/**
 * Says what an attribute carries.
 *
 * @param name an attribute's name
 * @returns how many things it carries between its parentheses: 0 for a name
 *   alone, -1 for any number from one, -2 for one that may be a name alone
 */
export const irVocabAttrArgs = (name: string): i32 => {
  if (irVocabIn(" align dereferenceable dereferenceable_or_null sret byval ", name)) {
    return 1
  }
  if (name === "range") {
    return 2
  }
  if (name === "uwtable") {
    return -2
  }
  return irVocabIn(" captures initializes memory allocsize allockind ", name) ? -1 : 0
}

/**
 * Says whether a word is a global's or a function's linkage.
 *
 * @param word the word
 * @returns whether it is one
 */
export const irVocabLinkage = (word: string): boolean =>
  irVocabIn(
    " private internal external available_externally linkonce linkonce_odr weak weak_odr extern_weak common ",
    word,
  )

/**
 * Says whether a word is about a symbol's place in the program, which changes
 * nothing that a run of the code can observe.
 *
 * @param word the word
 * @returns whether it is one
 */
export const irVocabPlacing = (word: string): boolean =>
  irVocabIn(" dso_local default hidden protected unnamed_addr local_unnamed_addr ", word)

/**
 * Says whether a name is that of metadata an instruction can have attached.
 *
 * @param name the name without its `!`
 * @returns whether vector knows it
 */
export const irVocabAttach = (name: string): boolean => name === "dbg" || irVocabPromise(name) || irVocabOther(name)

/** Whether an attachment is one whose node says nothing an instruction needs. */
const irVocabOther = (name: string): boolean =>
  irVocabIn(
    " tbaa tbaa.struct alias.scope noalias nosanitize DIAssignID nonnull noundef invariant.load llvm.loop prof ",
    name,
  )

/**
 * Says whether an attachment's node holds constants that bound a value.
 *
 * @param name the attachment's name without its `!`
 * @returns whether its node is to be read with the instruction
 */
export const irVocabPromise = (name: string): boolean =>
  irVocabIn(" range align dereferenceable dereferenceable_or_null ", name)

/**
 * Finds the intrinsic a symbol names.
 *
 * @param symbol a function's symbol, such as `llvm.smax.i64`
 * @returns the intrinsic without its types, such as `llvm.smax`, or empty for
 *   one vector does not know
 */
export const irVocabIntrinsic = (symbol: string): string => {
  let end = symbol.length
  while (end > 0 && end <= symbol.length) {
    let dot = end - 1
    while (dot > 0 && dot < symbol.length && symbol.charCodeAt(dot) !== 46) {
      dot--
    }
    if (!irVocabIsType(symbol.substring(dot < symbol.length ? dot + 1 : dot, end))) {
      break
    }
    end = dot
  }
  const base = symbol.substring(0, end)
  const known = irVocabIn(
    " llvm.sadd.with.overflow llvm.uadd.with.overflow llvm.ssub.with.overflow llvm.usub.with.overflow llvm.smul.with.overflow llvm.umul.with.overflow llvm.sadd.sat llvm.uadd.sat llvm.ssub.sat llvm.usub.sat llvm.smax llvm.smin llvm.umax llvm.umin llvm.scmp llvm.ucmp llvm.abs llvm.bswap llvm.bitreverse llvm.ctpop llvm.ctlz llvm.cttz llvm.fshl llvm.fshr llvm.memcpy llvm.memmove llvm.memset llvm.lifetime.start llvm.lifetime.end llvm.assume llvm.expect llvm.trap llvm.experimental.noalias.scope.decl llvm.dbg.declare llvm.dbg.value llvm.dbg.assign llvm.dbg.label ",
    base,
  )
  return known ? base : ""
}
