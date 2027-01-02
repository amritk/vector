/**
 * `prove/ir/types` — LLVM IR as vector reads it, and the three records the
 * stages around it share.
 *
 * `IrModule` is one `.ll` file, whichever compiler printed it: typed and opaque
 * pointers, and both ways of writing debug information, end in the same shape.
 * Everything that can make an execution undefined (a flag on an instruction,
 * an attribute that promises something, metadata that does) is kept, so that a
 * later stage turns it into a check; what the reader does not know it refuses.
 *
 * `IrFacts`, `IrInput` and `IrAnswer` are what is known about a function's
 * parameters, one call of it, and what that call did.
 *
 * Integers are decimal text throughout, because LLVM's go past 64 bits.
 */

/** What sort of type an `IrType` is. */
export enum IrTypeKind {
  /** `void`, a function that returns nothing. */
  Void = "void",
  /** `iN`, an integer of `bits` bits. */
  Int = "integer",
  /** `ptr`, or `T*` with the pointee in `elems[0]`. */
  Ptr = "pointer",
  /** `float`. */
  Float = "float",
  /** `double`. */
  Double = "double",
  /** `[N x T]`. */
  Array = "array",
  /** `<N x T>`. */
  Vector = "vector",
  /** `{ T, … }`, or `<{ T, … }>` when `packed`. */
  Struct = "struct",
  /** `%name`, looked up in the module's `structs`. */
  Named = "named struct",
  /** `T (T, …)`, which only a typed pointer points to. */
  Func = "function",
  /** `metadata`, which only a debug intrinsic's argument has. */
  Metadata = "metadata",
}

/** A type as the IR writes it; a named struct is a name, not its fields. */
export class IrType {
  /** Which sort of type this is. */
  kind: IrTypeKind
  /** An integer's width in bits; 0 for every other type. */
  bits: i32
  /** How many elements an array or a vector has; 0 for every other type. */
  count: i64
  /** A named struct's name, without its `%`; empty for every other type. */
  name: string
  /** Whether a struct is packed, with no padding between its fields. */
  packed: boolean
  /** Whether a function type takes more arguments than it names. */
  varargs: boolean
  /**
   * A struct's fields, an array's or a vector's one element type, a typed
   * pointer's pointee (none for `ptr`), or a function type's return type
   * followed by its parameters' types.
   */
  elems: IrType[]

  /**
   * Makes a type of one kind, with every other field at rest.
   *
   * @param kind which sort of type it is
   */
  constructor(kind: IrTypeKind) {
    this.kind = kind
    this.bits = 0
    this.count = 0
    this.name = ""
    this.packed = false
    this.varargs = false
    this.elems = []
  }
}

/** What sort of value an `IrValue` is. */
export enum IrValueKind {
  /** `%x`: a parameter, or the result of an instruction. */
  Local = "local",
  /** `@x`: the address of a global or a function. */
  Global = "global",
  /** An integer constant; `true` is 1 and `false` is 0. */
  Int = "integer",
  /** A floating-point constant. */
  Real = "real",
  /** `null`. */
  Null = "null",
  /** `undef`, any value at each use. */
  Undef = "undef",
  /** `poison`, whose use is undefined behaviour. */
  Poison = "poison",
  /** `zeroinitializer`. */
  Zero = "zero",
  /** `c"…"`, an array of bytes. */
  Bytes = "bytes",
  /** An array, a vector or a struct written out element by element. */
  Aggregate = "aggregate",
  /** An instruction over constants, such as `getelementptr (…)`. */
  Expr = "constant expression",
}

/** An operand, or a global's initial value. */
export class IrValue {
  /** The value's type. */
  type: IrType
  /**
   * A local's or a global's name without its `%` or `@`, an integer in
   * decimal, or a real number as it is printed; empty for every other kind.
   */
  text: string
  /** The bytes of a `Bytes` value. */
  bytes: u8[]
  /** An aggregate's elements, or a constant expression's operands. */
  elems: IrValue[]
  /** A constant expression's flags, such as `inbounds`. */
  flags: string[]
  /** The type a constant `getelementptr` steps over; null for every other value. */
  over: IrType | null
  /** Which sort of value this is. */
  kind: IrValueKind
  /** What a constant expression does; `IrOp.None` for every other kind. */
  op: IrOp

  /**
   * Makes a value with no elements.
   *
   * @param kind which sort of value it is
   * @param type the value's type
   * @param text its name or its decimal digits, or nothing
   */
  constructor(kind: IrValueKind, type: IrType, text: string) {
    this.kind = kind
    this.type = type
    this.text = text
    this.bytes = []
    this.elems = []
    this.op = IrOp.None
    this.flags = []
    this.over = null
  }
}

/** An attribute of a parameter, a return value, a call or a function. */
export class IrAttr {
  /**
   * The attribute's name, such as `nonnull` or `align`. One the IR writes as a
   * string, such as `"probe-stack"`, keeps its quotes.
   */
  name: string
  /**
   * What it carries: `align 8` has `8`, `dereferenceable(24)` has `24`,
   * `range(i32 0, 3)` has `i32 0` and `3`, and `memory(argmem: read)` has
   * `argmem: read`. Empty for an attribute that is only a name.
   */
  args: string[]

  /**
   * Makes an attribute.
   *
   * @param name the attribute's name
   * @param args what it carries
   */
  constructor(name: string, args: string[]) {
    this.name = name
    this.args = args
  }
}

/** An instruction's operation, by the name the IR gives it. */
export enum IrOp {
  /** No operation: a value that is not a constant expression. */
  None = "",
  /** Addition. */
  Add = "add",
  /** Subtraction. */
  Sub = "sub",
  /** Multiplication. */
  Mul = "mul",
  /** Unsigned division. */
  Udiv = "udiv",
  /** Signed division. */
  Sdiv = "sdiv",
  /** Unsigned remainder. */
  Urem = "urem",
  /** Signed remainder. */
  Srem = "srem",
  /** Shift left. */
  Shl = "shl",
  /** Shift right, filling with zeros. */
  Lshr = "lshr",
  /** Shift right, filling with the sign. */
  Ashr = "ashr",
  /** Bitwise and. */
  And = "and",
  /** Bitwise or. */
  Or = "or",
  /** Bitwise exclusive or. */
  Xor = "xor",
  /** Integer or pointer comparison, by `pred`. */
  Icmp = "icmp",
  /** The second or the third operand, by the first. */
  Select = "select",
  /** The operand that belongs to the block control came from. */
  Phi = "phi",
  /** The operand, with undefined or poison replaced by some fixed value. */
  Freeze = "freeze",
  /** The low bits of an integer. */
  Trunc = "trunc",
  /** An integer widened with zeros. */
  Zext = "zext",
  /** An integer widened with its sign. */
  Sext = "sext",
  /** The same bits as another type. */
  Bitcast = "bitcast",
  /** A pointer's address as an integer. */
  Ptrtoint = "ptrtoint",
  /** An integer as a pointer. */
  Inttoptr = "inttoptr",
  /** Memory in the function's own frame. */
  Alloca = "alloca",
  /** A read from memory. */
  Load = "load",
  /** A write to memory: the value, then the address. */
  Store = "store",
  /** An address stepped by indexes. */
  Getelementptr = "getelementptr",
  /** One field of an aggregate. */
  Extractvalue = "extractvalue",
  /** An aggregate with one field replaced. */
  Insertvalue = "insertvalue",
  /** A call of a function or an intrinsic. */
  Call = "call",
  /** A return, with the value when there is one. */
  Ret = "ret",
  /** A jump, on a condition when there is one. */
  Br = "br",
  /** A jump by an integer's value. */
  Switch = "switch",
  /** A point control never reaches. */
  Unreachable = "unreachable",
}

/** Metadata attached to an instruction, such as `!range !4`. */
export class IrAttach {
  /** The attachment's name without its `!`. */
  name: string
  /** The number of the metadata node it names. */
  node: i32
  /**
   * The node's constants, for an attachment that says what a value can be:
   * `!range !4` with `!4 = !{i8 0, i8 2}` has `i8 0` and `i8 2`. Empty for
   * every other attachment.
   */
  args: string[]

  /**
   * Makes an attachment.
   *
   * @param name the attachment's name
   * @param node the number of the node it names
   * @param args the node's constants, when they bound a value
   */
  constructor(name: string, node: i32, args: string[]) {
    this.name = name
    this.node = node
    this.args = args
  }
}

/** One argument of a call. */
export class IrArg {
  /** The value passed. */
  value: IrValue
  /** What the call promises about it, beside what the callee's declaration does. */
  attrs: IrAttr[]

  /**
   * Makes an argument.
   *
   * @param value the value passed
   * @param attrs the attributes the call puts on it
   */
  constructor(value: IrValue, attrs: IrAttr[]) {
    this.value = value
    this.attrs = attrs
  }
}

/** One instruction of a function's body. */
export class IrInst {
  /** The name of its result without the `%`; empty when it has none. */
  name: string
  /**
   * The type of its result; `void` when it has none. An `alloca`'s and a
   * `getelementptr`'s is a pointer that names no pointee, in every module.
   */
  type: IrType
  /**
   * Its flags as written, such as `nsw`, `exact`, `inbounds` or `disjoint`. A
   * stage that meets one it does not handle must refuse the instruction.
   */
  flags: string[]
  /**
   * What it works on, in the order the IR writes it: a store's value then its
   * address, a `getelementptr`'s base then its indexes, a `switch`'s value then
   * each case, a `phi`'s value for each of `labels`, an `alloca`'s count when
   * one is written. A call's are in `args`.
   */
  operands: IrValue[]
  /**
   * The blocks it names: a jump's targets, true before false; a `phi`'s
   * predecessors; or a `switch`'s default, then each case's target, so that
   * case `operands[i]` goes to `labels[i]` and `labels[0]` is the default.
   */
  labels: string[]
  /** An `icmp`'s predicate, such as `slt`; empty for every other instruction. */
  pred: string
  /** The type an `alloca` reserves or a `getelementptr` steps over, else null. */
  over: IrType | null
  /** The fields an `extractvalue` or an `insertvalue` goes through. */
  indexes: i32[]
  /** What a call calls; null for every other instruction. */
  callee: IrValue | null
  /**
   * The intrinsic a call calls, without the types in its name, such as
   * `llvm.sadd.with.overflow`; empty when the callee is not one.
   */
  intrinsic: string
  /** A call's arguments. A debug intrinsic's are not kept: see `IrBody.debug`. */
  args: IrArg[]
  /** What a call promises about its result. */
  resultAttrs: IrAttr[]
  /** What a call promises about itself, its attribute group included. */
  attrs: IrAttr[]
  /** The metadata attached to it. */
  attached: IrAttach[]
  /** What it does. */
  op: IrOp
  /** The alignment written on a memory instruction, or 0 when none is. */
  align: i32
  /** The line of the IR it is on, from 1. */
  line: i32

  /**
   * Makes an instruction with nothing but its operation and its place.
   *
   * @param op what it does
   * @param name the name of its result, or nothing
   * @param type the type of its result
   * @param line the line of the IR it is on
   */
  constructor(op: IrOp, name: string, type: IrType, line: i32) {
    this.op = op
    this.name = name
    this.type = type
    this.flags = []
    this.operands = []
    this.labels = []
    this.pred = ""
    this.over = null
    this.align = 0
    this.indexes = []
    this.callee = null
    this.intrinsic = ""
    this.args = []
    this.resultAttrs = []
    this.attrs = []
    this.attached = []
    this.line = line
  }
}

/** A basic block. */
export class IrBlock {
  /** Its label, with the number LLVM gives a block that writes none. */
  label: string
  /** Its instructions; the last one leaves the block. */
  insts: IrInst[]
  /** The line of the IR it starts on, from 1. */
  line: i32

  /**
   * Makes an empty block.
   *
   * @param label its label
   * @param line the line it starts on
   */
  constructor(label: string, line: i32) {
    this.label = label
    this.insts = []
    this.line = line
  }
}

/** One statement that a source variable lives somewhere, in either spelling. */
export class IrDebug {
  /**
   * The value or the address, or null when the debug information only says how
   * to compute the variable from one.
   */
  value: IrValue | null
  /** The variable's name in the source. */
  name: string
  /**
   * Which of its function's parameters the variable is, from 1, or 0 for a
   * local variable. A variable of a function inlined here is 0 as well.
   */
  arg: i32
  /** The line of the IR the statement is on, from 1. */
  line: i32
  /** Whether `value` is the variable's address, not the variable itself. */
  address: boolean
  /** Whether `value` is only a part of the variable, such as a slice's length. */
  part: boolean

  /**
   * Makes a statement about a whole variable.
   *
   * @param address whether `value` is the variable's address
   * @param value the value or the address, when there is one
   * @param name the variable's name in the source
   * @param arg which parameter it is, from 1, or 0
   * @param line the line of the IR the statement is on
   */
  constructor(address: boolean, value: IrValue | null, name: string, arg: i32, line: i32) {
    this.address = address
    this.value = value
    this.name = name
    this.arg = arg
    this.line = line
    this.part = false
  }
}

/** A function's body, read when it is asked for. */
export class IrBody {
  /** Its blocks in the order the IR writes them; the first is the entry. */
  blocks: IrBlock[]
  /** What the debug information says about its variables. */
  debug: IrDebug[]
  /**
   * For each of the function's parameters, the source parameter it is or is
   * part of, or empty where the debug information does not prove which. An
   * `sret` one has none. A Rust slice `buf` is two parameters, its address and
   * its length, both named `buf`. An optimised function has names only when it
   * is not `internal` or `private`, and each of its parameters is one number,
   * enumeration or pointer of the source: one that takes a struct has none.
   */
  params: string[]

  /** Makes a body with no blocks. */
  constructor() {
    this.blocks = []
    this.debug = []
    this.params = []
  }
}

/** One parameter of a function in the IR. */
export class IrParam {
  /** Its name without the `%`; the number LLVM gives it when it has none. */
  name: string
  /** Its type. */
  type: IrType
  /** What every caller must keep to, such as `nonnull` or `noundef`. */
  attrs: IrAttr[]

  /**
   * Makes a parameter.
   *
   * @param name its name without the `%`
   * @param type its type
   * @param attrs its attributes
   */
  constructor(name: string, type: IrType, attrs: IrAttr[]) {
    this.name = name
    this.type = type
    this.attrs = attrs
  }
}

/** A function the module defines or declares. */
export class IrFunction {
  /** Its symbol without the `@`. */
  name: string
  /** Its linkage as written, such as `internal`; empty for an exported one. */
  linkage: string
  /** What it returns. */
  returns: IrType
  /** What it promises about its result. */
  resultAttrs: IrAttr[]
  /** Its parameters. */
  params: IrParam[]
  /** What it promises about itself, its attribute group included. */
  attrs: IrAttr[]
  /** Its name in the source; empty without debug information. */
  sourceName: string
  /** The source file that declares it; empty without debug information. */
  file: string
  /** The number of its `DISubprogram`, or -1 without debug information. */
  subprogram: i32
  /** The line of the IR it starts on, from 1. */
  line: i32
  /** Where its body starts in the module's text, for the reader. */
  bodyAt: i32
  /** Whether the module holds its body. */
  defined: boolean
  /** Whether it takes more arguments than it names. */
  varargs: boolean

  /**
   * Makes a function that takes and returns nothing.
   *
   * @param name its symbol
   * @param line the line of the IR it starts on
   */
  constructor(name: string, line: i32) {
    this.name = name
    this.defined = false
    this.linkage = ""
    this.returns = new IrType(IrTypeKind.Void)
    this.resultAttrs = []
    this.params = []
    this.varargs = false
    this.attrs = []
    this.sourceName = ""
    this.file = ""
    this.subprogram = -1
    this.line = line
    this.bodyAt = 0
  }
}

/** A global variable or constant. */
export class IrGlobal {
  /** Its symbol without the `@`. */
  name: string
  /** Its linkage as written, such as `private`; empty for an exported one. */
  linkage: string
  /** Whether nothing may write to it. */
  constant: boolean
  /** The type of what it holds; the symbol itself is a pointer to it. */
  type: IrType
  /** What it starts as, or null when another module defines it. */
  init: IrValue | null
  /** Its alignment in bytes, or 0 when none is written. */
  align: i32
  /** The line of the IR it is on, from 1. */
  line: i32

  /**
   * Makes a global with no initial value.
   *
   * @param name its symbol
   * @param type the type of what it holds
   * @param line the line of the IR it is on
   */
  constructor(name: string, type: IrType, line: i32) {
    this.name = name
    this.linkage = ""
    this.constant = false
    this.type = type
    this.init = null
    this.align = 0
    this.line = line
  }
}

/** A named struct type. */
export class IrStruct {
  /** Its name without the `%`. */
  name: string
  /** Its fields, or null for a type whose fields no module gives. */
  body: IrType | null

  /**
   * Makes a named struct.
   *
   * @param name its name
   * @param body its fields, when they are given
   */
  constructor(name: string, body: IrType | null) {
    this.name = name
    this.body = body
  }
}

/** One `.ll` file, with its functions' bodies still unread. */
export class IrModule {
  /** What to call the file in a message. */
  path: string
  /** The file's text, which bodies and metadata are read from on demand. */
  text: string
  /** The data layout as written: byte order, and each type's alignment. */
  layout: string
  /** The machine it is for, such as `x86_64-unknown-linux-gnu`. */
  triple: string
  /** Its named struct types. */
  structs: IrStruct[]
  /** Its global variables and constants. */
  globals: IrGlobal[]
  /** Its functions, defined and declared, in the order the IR writes them. */
  functions: IrFunction[]
  /** Where each struct is in `structs`, by name. */
  structAt: Map<string, i32>
  /** Where each global is in `globals`, by symbol. */
  globalAt: Map<string, i32>
  /** Where each function is in `functions`, by symbol. */
  functionAt: Map<string, i32>
  /** Each attribute group, by its number: `attributes #3 = { … }` is at 3. */
  groups: Map<i32, IrAttr[]>
  /** Where each numbered metadata node starts in `text`. */
  nodeAt: Map<i32, i32>
  /** The line each numbered metadata node is on. */
  nodeLine: Map<i32, i32>

  /**
   * Makes a module with nothing read yet.
   *
   * @param path what to call the file in a message
   * @param text the file's text
   */
  constructor(path: string, text: string) {
    this.path = path
    this.text = text
    this.layout = ""
    this.triple = ""
    this.structs = []
    this.globals = []
    this.functions = []
    this.structAt = new Map<string, i32>()
    this.globalAt = new Map<string, i32>()
    this.functionAt = new Map<string, i32>()
    this.groups = new Map<i32, IrAttr[]>()
    this.nodeAt = new Map<i32, i32>()
    this.nodeLine = new Map<i32, i32>()
  }
}

/** What sort of source parameter an `IrFact` is about. */
export enum IrFactKind {
  /** An integer between `min` and `max`. */
  Int = "integer",
  /** A boolean. */
  Bool = "boolean",
  /** An integer that is one of `members`. */
  Enum = "enum",
  /** An array of integers. */
  Array = "array",
}

/** Where an array parameter's length comes from. */
export enum IrLength {
  /** The parameter is not an array. */
  None = "none",
  /** The array carries it: a Nish array, or a Rust slice. */
  Own = "own",
  /** Another parameter of the function gives it, as in C. */
  Param = "parameter",
}

/** What the source language guarantees about one parameter. */
export class IrFact {
  /** The parameter's name in the source. */
  name: string
  /** The least value an integer, or each element of an array, can have. */
  min: string
  /** The greatest value an integer, or each element of an array, can have. */
  max: string
  /** The values an enum can have; empty for every other kind. */
  members: string[]
  /** The parameter that gives the length, when `length` is `Param`. */
  lengthParam: string
  /** The most elements an array can have; 0 for every other kind. */
  maxLength: i64
  /** The other array parameters that one call may pass this same array for. */
  mayBe: string[]
  /** Which sort of parameter it is. */
  kind: IrFactKind
  /** An integer's width in bits, or the width of each element of an array. */
  bits: i32
  /** Where an array's length comes from. */
  length: IrLength
  /** Whether the integer, or each element of the array, is signed. */
  signed: boolean
  /** Whether the function may only read the array. */
  readonly: boolean

  /**
   * Makes a fact that guarantees nothing but the parameter's kind.
   *
   * @param name the parameter's name in the source
   * @param kind which sort of parameter it is
   */
  constructor(name: string, kind: IrFactKind) {
    this.name = name
    this.kind = kind
    this.bits = 0
    this.signed = false
    this.min = "0"
    this.max = "0"
    this.members = []
    this.length = IrLength.None
    this.lengthParam = ""
    this.maxLength = 0
    this.readonly = false
    this.mayBe = []
  }
}

/** What the source language guarantees about a function's parameters. */
export class IrFacts {
  /** One fact for each parameter of the source function, in its order. */
  params: IrFact[]

  /**
   * Makes the facts of a function.
   *
   * @param params one fact for each parameter, in order
   */
  constructor(params: IrFact[]) {
    this.params = params
  }
}

/** What one call passes for one parameter. */
export class IrInputArg {
  /** The parameter's name in the source. */
  name: string
  /** The integer, enum or boolean (0 or 1) passed; empty for an array. */
  value: string
  /** The array's memory, each element little-endian; empty for a scalar. */
  bytes: u8[]
  /** The earlier parameter this one is the same array as, or empty. */
  sameAs: string

  /**
   * Makes an argument that is no other parameter's array.
   *
   * @param name the parameter's name in the source
   * @param value the scalar passed, or nothing
   * @param bytes the array's memory, or nothing
   */
  constructor(name: string, value: string, bytes: u8[]) {
    this.name = name
    this.value = value
    this.bytes = bytes
    this.sameAs = ""
  }
}

/** One call of a function. */
export class IrInput {
  /** What it passes for each parameter of the source function, in its order. */
  args: IrInputArg[]

  /**
   * Makes a call.
   *
   * @param args what it passes for each parameter, in order
   */
  constructor(args: IrInputArg[]) {
    this.args = args
  }
}

/** How a call ended. */
export enum IrEnd {
  /** It returned. */
  Returned = "returned",
  /** It stopped the program on purpose, as a failed bounds check does. */
  Panicked = "panicked",
  /** It did something undefined, or the machine stopped it. */
  Faulted = "faulted",
}

/** What one call of a function did. */
export class IrAnswer {
  /** How the call ended. */
  end: IrEnd
  /** What it returned, a boolean as 0 or 1; empty unless it returned a value. */
  result: string
  /** What the panic or the fault said; empty when the call returned. */
  message: string
  /**
   * The memory of each array parameter afterwards, in the source function's
   * order. Two parameters that are one array have the same bytes.
   */
  arrays: u8[][]

  /**
   * Makes an answer with no arrays.
   *
   * @param end how the call ended
   * @param result what it returned, or nothing
   * @param message what the panic or the fault said, or nothing
   */
  constructor(end: IrEnd, result: string, message: string) {
    this.end = end
    this.result = result
    this.message = message
    this.arrays = []
  }
}
