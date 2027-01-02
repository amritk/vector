/**
 * `prove/ir/modeltag` — what calls promise about memory and about the pointers
 * they are passed, checked at each access: `readonly`, `writeonly`, `noalias`,
 * `nocapture`, and the `memory` a function may touch.
 */

import {
  IrModelCtx,
  IrModelObject,
  IrModelPlace,
  IrModelRole,
  IrModelScope,
  IrModelTag,
  IrModelUse,
  IrModelVal,
  irModelFault,
  irModelRefusal,
} from "./modelctx"

/**
 * Adds a promise to a pointer.
 *
 * @param c the evaluation
 * @param val the pointer
 * @param say what is promised; its `parent` is filled in for each place
 * @returns the pointer that the call is given
 */
export const irModelTagged = (c: IrModelCtx, val: IrModelVal, say: IrModelTag): IrModelVal => {
  const places: IrModelPlace[] = []
  const parents: i32[] = []
  const first = c.tags.length
  for (const p of val.places) {
    let at = parents.indexOf(p.tag)
    if (at < 0) {
      at = parents.length
      parents.push(p.tag)
      const tag = new IrModelTag(p.tag, say.frame)
      tag.noalias = say.noalias
      tag.noread = say.noread
      tag.nowrite = say.nowrite
      tag.noescape = say.noescape
      tag.noaddress = say.noaddress
      if (say.noalias) {
        c.alone.push(c.tags.length)
      }
      c.tags.push(tag)
    }
    places.push(new IrModelPlace(p.when, p.object, p.off, toI32(toU32(first) + toU32(at))))
  }
  return new IrModelVal(val.kind, val.bits, val.poison, places, val.fields)
}

/**
 * Says whether a pointer was derived from one that a promise is about.
 *
 * @param c the evaluation
 * @param from the promise the pointer is under, or -1
 * @param tag the promise looked for
 * @returns whether it was
 */
export const irModelUnder = (c: IrModelCtx, from: i32, tag: i32): boolean => {
  let at = from
  while (at >= 0 && at < c.tags.length) {
    if (at === tag) {
      return true
    }
    at = c.tags[at].parent
  }
  return false
}

const irModelOfFrame = (c: IrModelCtx, from: i32, frame: i32): boolean => {
  let at = from
  while (at >= 0 && at < c.tags.length) {
    if (c.tags[at].frame === frame) {
      return true
    }
    at = c.tags[at].parent
  }
  return false
}

const irModelAlone = (c: IrModelCtx, place: IrModelPlace, write: boolean): Result<boolean, string> => {
  for (const t of c.alone) {
    if (t < 0 || t >= c.tags.length) {
      continue
    }
    const uses = c.tags[t].uses
    let at = uses.findIndex((u: IrModelUse): boolean => u.object === place.object)
    if (at < 0) {
      at = uses.length
      uses.push(new IrModelUse(place.object))
    }
    if (at < 0 || at >= uses.length) {
      continue
    }
    const use = uses[at]
    if (irModelUnder(c, place.tag, t)) {
      use.through = true
    } else {
      use.around = true
    }
    use.wrote = use.wrote || write
    if (use.through && use.around && use.wrote) {
      return Err(irModelRefusal(c, "memory reached both through a noalias pointer and around it, with a write"))
    }
  }
  return Ok(true)
}

/**
 * Checks one access against every promise of a call that is running.
 *
 * @param c the evaluation
 * @param place where the access is, in an object
 * @param object that object
 * @param write whether it writes
 * @returns nothing of note, or why the access cannot be modelled
 */
export const irModelTouch = (
  c: IrModelCtx,
  place: IrModelPlace,
  object: IrModelObject,
  write: boolean,
): Result<boolean, string> => {
  const verb = write ? "a write" : "a read"
  let at = place.tag
  while (at >= 0 && at < c.tags.length) {
    const tag = c.tags[at]
    if (tag.frame >= 0 && (write ? tag.nowrite : tag.noread)) {
      irModelFault(c, place.when, `${verb} of ${object.name} through a pointer promised to make none`)
    }
    at = tag.parent
  }
  for (const s of c.scopes) {
    if (s.tail >= 0 && place.object >= s.tail && place.object < s.first && object.role === IrModelRole.Local) {
      irModelFault(c, place.when, `${verb} of ${object.name}, a local of the function that made the tail call`)
    }
    if (place.object >= s.first || object.role === IrModelRole.Constant) {
      continue
    }
    const arg = irModelOfFrame(c, place.tag, s.frame)
    const may = write ? (arg ? s.argWrite : s.write) : arg ? s.argRead : s.read
    if (!may) {
      irModelFault(c, place.when, `${verb} of ${object.name} in a function promised to make none`)
    }
  }
  return irModelAlone(c, place, write)
}

/**
 * Refuses to look at the address of a pointer whose address a running call
 * promised not to look at.
 *
 * @param c the evaluation
 * @param val the pointer
 * @returns nothing of note, or the refusal
 */
export const irModelLooked = (c: IrModelCtx, val: IrModelVal): Result<boolean, string> => {
  for (const p of val.places) {
    let at = p.tag
    while (at >= 0 && at < c.tags.length) {
      if (c.tags[at].frame >= 0 && c.tags[at].noaddress) {
        return Err(irModelRefusal(c, "the address of a pointer promised not to be captured"))
      }
      at = c.tags[at].parent
    }
  }
  return Ok(true)
}

/**
 * Says whether a value holds a pointer that a call promised not to keep.
 *
 * @param c the evaluation
 * @param val the value
 * @param frame the call
 * @returns whether it does
 */
export const irModelKept = (c: IrModelCtx, val: IrModelVal, frame: i32): boolean => {
  for (const p of val.places) {
    let at = p.tag
    while (at >= 0 && at < c.tags.length) {
      if (c.tags[at].frame === frame && c.tags[at].noescape) {
        return true
      }
      at = c.tags[at].parent
    }
  }
  for (const f of val.fields) {
    if (irModelKept(c, f, frame)) {
      return true
    }
  }
  return false
}

/**
 * Begins a call.
 *
 * @param c the evaluation
 * @returns what it may do, everything until something forbids it
 */
export const irModelEnter = (c: IrModelCtx): IrModelScope => {
  const scope = new IrModelScope(c.frames, c.objects.length)
  c.frames = toI32(toU32(c.frames) + 1)
  c.scopes.push(scope)
  return scope
}

/**
 * Ends the innermost call, and with it every promise it made, once the memory
 * it leaves behind has been seen to keep no pointer it promised not to.
 *
 * @param c the evaluation, its memory already without the call's own locals
 * @param scope the call
 * @param result what it returned
 * @returns nothing of note, or the refusal
 */
export const irModelLeave = (c: IrModelCtx, scope: IrModelScope, result: IrModelVal): Result<boolean, string> => {
  const mine = c.tags.some((t: IrModelTag): boolean => t.frame === scope.frame && t.noescape)
  if (mine) {
    let kept = irModelKept(c, result, scope.frame)
    for (const m of c.mem) {
      for (const cell of m.cells) {
        kept = kept || irModelKept(c, cell.val, scope.frame)
      }
    }
    if (kept) {
      return Err(irModelRefusal(c, "a pointer kept by a call that promised not to capture it"))
    }
  }
  for (const t of c.tags) {
    if (t.frame === scope.frame) {
      t.frame = -1
    }
  }
  c.alone = c.alone.filter((t: i32): boolean => t >= 0 && t < c.tags.length && c.tags[t].frame >= 0)
  if (c.scopes.length > 0) {
    c.scopes.pop()
  }
  return Ok(true)
}
