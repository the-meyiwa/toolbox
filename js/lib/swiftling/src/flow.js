// The checks swiftc makes on the SIL it generates, after type checking:
// missing returns, guard bodies that fall through, definite initialization of
// locals and stored properties, initializer rules, and integer constants that
// overflow or divide by zero. Like swiftc, they run only on a file that
// type-checks. Wording and positions match swiftc 6.4.
import * as T from './types.js';
import { M } from './messages.js';
import { forEachNode as walk } from './syntax.js';

const INT_TYPES = { Int: [64, true], Int64: [64, true], Int32: [32, true], Int16: [16, true], Int8: [8, true],
  UInt: [64, false], UInt64: [64, false], UInt32: [32, false], UInt16: [16, false], UInt8: [8, false] };
const ARITH = new Set(['+', '-', '*', '/', '%']);
const COMPARE = { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '==': (a, b) => a === b, '!=': (a, b) => a !== b };

const SUPER = { name: 'super.init' };  // slot: the superclass initializer has run
const SELF = { name: 'self' };         // slot: self.init was called or self assigned

const live = (def = new Set(), may = new Set()) => ({ live: true, def, may });
const DEAD = Object.freeze({ live: false });
const copy = (s) => (s.live ? live(new Set(s.def), new Set(s.may)) : DEAD);
const union = (a, b) => new Set([...a, ...b]);

function merge(states) {
  const ls = states.filter((s) => s.live);
  if (!ls.length) return DEAD;
  const out = live(new Set(ls[0].def), new Set());
  for (const s of ls) {
    for (const x of out.def) if (!s.def.has(x)) out.def.delete(x);
    for (const x of s.may) out.may.add(x);
  }
  return out;
}

/** `t.1`, `t.a`, `t.1.0`: the element path below a local, or null for anything else. */
function tuplePath(x) {
  const path = [];
  for (;;) {
    if (x?.type === 'Paren') { x = x.expr; continue; }
    const step = x?.type === 'TupleIndex' ? x.index : x?.type === 'Member' ? x.tupleIndex : undefined;
    if (step === undefined || step === null) break;
    path.unshift(step);
    x = x.base;
  }
  return path.length && x?.type === 'Ident' && x.resolved?.kind === 'local' ? { local: x.resolved.local, path } : null;
}

const under = (leaves, path) => leaves.filter((x) => path.every((step, i) => x.path[i] === step));

function bounds(name) {
  const [bits, signed] = INT_TYPES[name];
  return signed ? [-(1n << BigInt(bits - 1)), (1n << BigInt(bits - 1)) - 1n] : [0n, (1n << BigInt(bits)) - 1n];
}

function arith(op, l, r) {
  switch (op) {
    case '+': return l + r;
    case '-': return l - r;
    case '*': return l * r;
    case '/': return l / r;
    default: return l % r;
  }
}

export function runFlowChecks(checker) {
  const flow = new Flow(checker);
  for (const [block, fn] of checker.flowUnits) flow.unit(block, fn);
  for (const { expr, at } of checker.flowExprs) {
    flow.expr(expr, flow.frame({ kind: 'initializer' }), live());
    if (!at) continue;
    flow.builtinAt = at;
    flow.expr(expr, flow.frame({ kind: 'initializer' }), live());
    flow.builtinAt = null;
  }
}

class Flow {
  constructor(checker) {
    this.c = checker;
    this.w = checker.w;
    this.builtinAt = null;  // set while re-checking a default value as the memberwise init does
  }

  error(loc, message, notes = []) { this.c.error(loc, message, notes); }

  note(loc, message) { return this.c.note(loc, message); }

  frame(fn) {
    return { fn, tracked: new Set(), targets: [], quiet: 0, init: fn.kind === 'init' ? this.initInfo(fn) : null };
  }

  /** A function body from start to its closing brace. */
  unit(block, fn) {
    const f = this.frame(fn);
    const end = this.block(block.body, f, live());
    if (!end.live) return;
    if (f.init) this.initReturn(f, end, block.closeLoc);
    else if (block.closeLoc) this.fellOff(block.body, fn.result, whereOf(fn), block.closeLoc);
  }

  fellOff(stmts, result, where, loc) {
    const r = T.resolve(T.zonk(result));
    if (!where || !r || T.isVoid(r) || T.isError(r) || r.k === 'var' || isExpressionBody(stmts)) return;
    if (this.isNever(r)) this.error(loc, M.neverFallsThrough(where));
    else this.error(loc, M.missingReturn(where, T.typeName(r)));
  }

  isNever(t) {
    const r = T.resolve(t);
    return r?.k === 'nominal' && r.decl === this.w.std.Never;
  }

  // ── statements: each takes the state before it and returns the state after ──

  block(stmts, f, st) {
    for (const s of stmts) {
      if (!st.live) break;
      st = this.stmt(s, f, st);
    }
    return st;
  }

  stmt(s, f, st) {
    switch (s.type) {
      case 'ExprStmt':
        this.expr(s.expr, f, st);
        return s.expr?.ty && this.isNever(T.zonk(s.expr.ty)) ? DEAD : st;
      case 'Var': return this.varStmt(s, f, st);
      case 'Return':
        if (s.expr) this.expr(s.expr, f, st);
        if (f.init && st.live && s.expr?.type !== 'NilLit') this.initReturn(f, st, s.loc);
        return DEAD;
      case 'Throw': this.expr(s.expr, f, st); return DEAD;
      case 'Break': return this.jump(s, f, st, 'breaks');
      case 'Continue': return this.jump(s, f, st, 'continues');
      case 'Fallthrough': {
        const t = [...f.targets].reverse().find((x) => x.kind === 'switch');
        if (t) t.fall = copy(st);
        return DEAD;
      }
      case 'If': return this.ifStmt(s, f, st);
      case 'Guard': {
        const c = this.condValue(s.conditions);
        this.conditions(s.conditions, f, st);
        if (c !== true && this.block(s.else.body, f, copy(st)).live) this.error(s.else.closeLoc, M.guardFallsThrough());
        return c === false ? DEAD : st;
      }
      case 'While': case 'Repeat': case 'For': return this.loop(s, f, st);
      case 'Switch': return this.switchStmt(s, f, st);
      case 'Do': return this.doStmt(s, f, st);
      case 'Defer':
        f.quiet++;
        this.block(s.body.body, f, copy(st));
        f.quiet--;
        return st;
      case 'Block': return this.block(s.body, f, st);
      default: return st;
    }
  }

  varStmt(s, f, st) {
    if (s.init) { this.expr(s.init, f, st); return st; }
    if (s.computed || s.accessors?.willSet || s.accessors?.didSet) return st;
    // `var x: Int?` starts out nil; everything else must be assigned before use.
    for (const l of s.boundLocals || []) if (s.isLet || !this.w.isOptional(l.type)) f.tracked.add(l);
    return st;
  }

  jump(s, f, st, list) {
    for (let i = f.targets.length - 1; i >= 0; i--) {
      const t = f.targets[i];
      const hit = s.label ? t.label === s.label : list === 'continues' ? t.kind === 'loop' : t.kind === 'loop' || t.kind === 'switch';
      if (hit) { (t[list] ||= []).push(copy(st)); break; }
    }
    return DEAD;
  }

  conditions(conds, f, st) {
    for (const c of conds) {
      if (c.kind === 'expr') this.expr(c.expr, f, st);
      else if (c.init) this.expr(c.init, f, st);
    }
    return st;
  }

  /** A condition list swiftc folds to a constant, so the branch it rules out is dead code. */
  condValue(conds) {
    let all = true;
    for (const c of conds) {
      const v = c.kind === 'expr' ? this.constBool(c.expr) : null;
      if (v === false) return false;
      if (v !== true) all = false;
    }
    return all && conds.length ? true : null;
  }

  constBool(e) {
    switch (e?.type) {
      case 'BoolLit': return e.value;
      case 'Paren': return this.constBool(e.expr);
      case 'Unary': { const v = e.op === '!' ? this.constBool(e.operand) : null; return v === null ? null : !v; }
      case 'Binary': {
        if (e.op === '&&' || e.op === '||') {
          const l = this.constBool(e.lhs), r = this.constBool(e.rhs);
          if (e.op === '&&') return l === false || r === false ? false : l && r ? true : null;
          return l === true || r === true ? true : l === false && r === false ? false : null;
        }
        if (!COMPARE[e.op]) return null;
        const l = this.value(e.lhs), r = this.value(e.rhs);
        return l === null || r === null ? null : COMPARE[e.op](l, r);
      }
      default: return null;
    }
  }

  ifStmt(s, f, st) {
    const target = { kind: 'if', label: s.label, breaks: [] };
    f.targets.push(target);
    const c = this.condValue(s.conditions);
    this.conditions(s.conditions, f, st);
    const a = c === false ? DEAD : this.block(s.then.body, f, copy(st));
    let b = DEAD;
    if (c !== true) {
      if (!s.else) b = copy(st);
      else if (s.else.type === 'If') b = this.ifStmt(s.else, f, copy(st));
      else b = this.block(s.else.body, f, copy(st));
    }
    f.targets.pop();
    return merge([a, b, ...target.breaks]);
  }

  loop(s, f, st) {
    const target = { kind: 'loop', label: s.label, breaks: [], continues: [] };
    if (s.type === 'For') this.expr(s.sequence, f, st);
    // Entering the body again after a pass, anything the body assigns may already be set.
    const head = live(new Set(st.def), union(st.may, this.assignedIn(s, f)));
    f.targets.push(target);
    let exit;
    if (s.type === 'While') {
      const c = this.condValue(s.conditions);
      this.conditions(s.conditions, f, head);
      if (c !== false) this.block(s.body.body, f, copy(head));
      exit = c === true ? DEAD : head;
    } else if (s.type === 'Repeat') {
      const end = merge([this.block(s.body.body, f, copy(head)), ...target.continues]);
      if (end.live && s.condition) this.expr(s.condition, f, end);
      exit = this.constBool(s.condition) === true ? DEAD : end;
    } else {
      const body = copy(head);
      if (s.where) this.expr(s.where, f, body);
      this.block(s.body.body, f, body);
      exit = head;
    }
    f.targets.pop();
    return merge([exit, ...target.breaks]);
  }

  switchStmt(s, f, st) {
    this.expr(s.subject, f, st);
    const target = { kind: 'switch', label: s.label, breaks: [], fall: null };
    f.targets.push(target);
    const outs = [];
    let carry = DEAD;
    for (const c of s.cases) {
      const entry = merge([copy(st), carry]);
      walk(c.patterns, (n) => { if (n.type === 'ExprPattern') this.expr(n.expr, f, entry); });
      if (c.where) this.expr(c.where, f, entry);
      target.fall = null;
      outs.push(this.block(c.body, f, entry));
      carry = target.fall || DEAD;
    }
    f.targets.pop();
    return merge([...outs, ...target.breaks]);
  }

  doStmt(s, f, st) {
    const target = { kind: 'do', label: s.label, breaks: [] };
    f.targets.push(target);
    const outs = [this.block(s.body.body, f, copy(st))];
    const caught = live(new Set(st.def), union(st.may, this.assignedIn(s.body, f)));
    for (const c of s.catches) {
      const entry = copy(caught);
      if (c.where) this.expr(c.where, f, entry);
      outs.push(this.block(c.body.body, f, entry));
    }
    f.targets.pop();
    return merge([...outs, ...target.breaks]);
  }

  /** Every slot a statement could assign: tracked locals, stored properties, super.init and self. */
  assignedIn(node, f) {
    const out = new Set();
    const add = (t) => {
      if (!t) return;
      if (t.type === 'Paren') add(t.expr);
      else if (t.type === 'Tuple') t.elems.forEach((el) => add(el.expr));
      else if (t.type === 'Ident' && t.resolved?.kind === 'local') out.add(t.resolved.local);
      else if (t.type === 'Ident' && t.resolved?.kind === 'member' && t.resolvedMember) out.add(t.resolvedMember.decl);
      else if (t.type === 'Ident' && t.resolved?.kind === 'self') { out.add(SELF); f.init?.props.forEach((p) => out.add(p)); }
      else if (t.type === 'Member' && isSelf(t.base) && t.resolvedMember) out.add(t.resolvedMember.decl);
    };
    walk(node, (n) => {
      if (n.type === 'Assign' && n.op === '=') add(n.target);
      else if (n.type === 'Call' && n.delegation) out.add(n.delegation === 'super' ? SUPER : SELF);
    });
    return out;
  }

  // ── expressions: reads and writes in evaluation order, updating `st` in place ──

  expr(e, f, st) {
    if (!e || !st.live) return;
    switch (e.type) {
      case 'IntLit': this.literalFits(e); return;
      case 'Ident': this.read(e, f, st); return;
      case 'Member':
        if (f.init && isSelf(e.base)) this.selfMember(e.resolvedMember?.decl, e.nameLoc, f, st, e.base.loc);
        else if (!this.element(e, f, st)) this.expr(e.base, f, st);
        return;
      case 'TupleIndex':
        if (!this.element(e, f, st)) this.expr(e.base, f, st);
        return;
      case 'Call': this.call(e, f, st); return;
      case 'Assign': this.assign(e, f, st); return;
      case 'Binary':
        this.expr(e.lhs, f, st);
        if (e.op === '&&' || e.op === '||' || e.op === '??') this.branch(st, [(s) => this.expr(e.rhs, f, s)], false);
        else this.expr(e.rhs, f, st);
        this.constant(e);
        return;
      case 'Unary': this.expr(e.operand, f, st); this.negation(e); return;
      case 'Ternary':
        this.expr(e.cond, f, st);
        this.branch(st, [(s) => this.expr(e.then, f, s), (s) => this.expr(e.else, f, s)], true);
        return;
      case 'Closure': this.closure(e, f, st); return;
      case 'InOut': this.byRef(e.expr, e.loc, f, st); return;
      case 'IfExpr': case 'SwitchExpr': {
        const out = this.stmt(e.stmt, f, copy(st));
        if (out.live) { st.def = out.def; st.may = out.may; }
        return;
      }
      default: for (const c of children(e)) this.expr(c, f, st);
    }
  }

  /** Runs each alternative from the same state; `exhaustive` when one of them always runs. */
  branch(st, alternatives, exhaustive) {
    const outs = alternatives.map((run) => { const s = copy(st); run(s); return s; });
    const m = merge(exhaustive ? outs : [...outs, copy(st)]);
    if (m.live) { st.def = m.def; st.may = m.may; }
  }

  /** Reading `t.0` needs only that element set. True when `e` was such a read. */
  element(e, f, st) {
    const tp = tuplePath(e);
    if (!tp || !f.tracked.has(tp.local) || !this.leavesOf(tp.local)) return false;
    const name = this.missing(tp.local, st, tp.path);
    if (name && !f.quiet) this.error(e.nameLoc, M.usedBeforeInit(tp.local.isLet, name), [this.note(tp.local.loc, M.noteDefinedHere(tp.local.isLet))]);
    return true;
  }

  /** A tuple local's elements, each its own slot as in swiftc's SIL, named `t.1.0` or by label. */
  leavesOf(l) {
    if (l.leaves !== undefined) return l.leaves;
    const out = [];
    const visit = (t, path, name) => {
      const r = T.resolve(t);
      if (r?.k === 'tuple' && r.elems.length) r.elems.forEach((el, i) => visit(el.type, [...path, i], `${name}.${el.label ?? i}`));
      else if (path.length) out.push({ name, path });
    };
    visit(l.type, [], l.name);
    l.leaves = out.length ? out : null;
    return l.leaves;
  }

  /** What swiftc names when `l` (or its elements under `path`) is read too early: the first unset element. */
  missing(l, st, path = []) {
    if (st.def.has(l)) return null;
    const leaves = this.leavesOf(l);
    if (!leaves) return l.name;
    return under(leaves, path).find((x) => !st.def.has(x))?.name ?? null;
  }

  /**
   * `a.b[i].c` down to the local it writes into, when every step is into a value: the tuple elements
   * next to the local, whether every step is a stored property, and the outermost step that is not.
   */
  storeRoot(t) {
    let x = t;
    let path = [];
    let stored = true;
    let via = null;
    const args = [];
    for (;;) {
      if (x?.type === 'Paren') { x = x.expr; continue; }
      const step = x?.type === 'TupleIndex' ? x.index : x?.type === 'Member' ? x.tupleIndex : undefined;
      if (step !== undefined && step !== null) path.unshift(step);
      else if (x?.type === 'Subscript') { path = []; stored = false; via ??= M.ofSubscript(); args.unshift(...x.args.map((a) => a.expr)); }
      else if (x?.type === 'Member') {
        const d = x.resolvedMember?.decl;
        path = [];
        if (!d || d.kind !== 'var' || d.computed) { stored = false; via ??= M.ofProperty(x.name); }
      } else break;
      if (!x.base?.ty || !this.c.isValueType(T.resolve(x.base.ty))) return null;
      x = x.base;
    }
    return x?.type === 'Ident' && x.resolved?.kind === 'local' ? { local: x.resolved.local, path, stored, via, args } : null;
  }

  /**
   * A write through `root` before the local is set: a stored path builds the value, anything else reads
   * it first. After it is set, a `let` assigned later than its declaration cannot be written again.
   */
  storeInto({ local: l, path, stored, via }, e, f, st) {
    const name = this.missing(l, st, path);
    const notes = [this.note(l.loc, M.noteDefinedHere(l.isLet))];
    if (name) {
      if (!f.quiet) this.error(e.opLoc, stored ? M.structMemberStore(name) : M.usedBeforeInit(l.isLet, name), notes);
      if (path.length) for (const x of under(this.leavesOf(l), path)) { st.def.add(x); st.may.add(x); }
      else this.written(l, st);
      return;
    }
    if (!l.isLet || l.initialized !== false || f.quiet) return;
    const letToVar = [this.note(l.decl?.loc || l.loc, M.noteLetToVar())];
    this.error(e.opLoc, stored ? M.letInitTwice(l.name) : M.mutateOfImmutable(via, l.name), letToVar);
  }

  /** Elements written one by one; once all are set the whole local is. */
  setElements(l, path, e, f, st) {
    if (!f.tracked.has(l)) return;
    const leaves = this.leavesOf(l);
    if (!leaves) { this.setLocal(l, e, f, st); return; }
    const targets = under(leaves, path);
    const twice = l.isLet && targets.find((x) => st.may.has(x));
    if (twice && !f.quiet) this.error(e.opLoc, M.letInitTwice(twice.name), [this.note(l.decl?.loc || l.loc, M.noteLetToVar())]);
    for (const x of targets) { st.def.add(x); st.may.add(x); }
    if (leaves.every((x) => st.def.has(x))) { st.def.add(l); st.may.add(l); }
  }

  read(e, f, st) {
    const r = e.resolved;
    if (r?.kind === 'local') {
      if (f.tracked.has(r.local) && !st.def.has(r.local)) this.uninit(e.loc, r.local, f, st);
    } else if (f.init && r?.kind === 'member' && r.implicitSelf) {
      this.selfMember(e.resolvedMember?.decl, e.loc, f, st, e.loc);
    } else if (f.init && r?.kind === 'self') {
      this.selfUse(e.loc, f, st, null);
    }
  }

  uninit(loc, l, f, st, message = M.usedBeforeInit) {
    if (!f.quiet) this.error(loc, message(l.isLet, this.missing(l, st) ?? l.name), [this.note(l.loc, M.noteDefinedHere(l.isLet))]);
  }

  call(e, f, st) {
    const c = e.callee;
    const d = e.resolvedCall?.decl;
    if (e.delegation) { this.args(e, f, st); this.delegate(e, f, st); return; }
    if (f.init && c.type === 'Member' && isSelf(c.base)) {
      this.args(e, f, st);
      if (d?.kind === 'func') this.selfUse(c.base.loc, f, st, d.name);
      else this.selfMember(c.resolvedMember?.decl, c.nameLoc, f, st, c.base.loc);
      return;
    }
    if (f.init && c.type === 'Ident' && c.resolved?.kind === 'member' && c.resolved.implicitSelf && d?.kind === 'func') {
      this.args(e, f, st);
      this.selfUse(c.loc, f, st, d.name);
      return;
    }
    const l = c.type === 'Member' && c.base?.type === 'Ident' && c.base.resolved?.kind === 'local' ? c.base.resolved.local : null;
    if (l && f.tracked.has(l) && !st.def.has(l)) {
      // A mutating method takes its receiver inout; swiftc points at the method.
      const inout = d?.syntax?.mutating && this.c.isValueType(l.type);
      this.uninit(inout ? c.nameLoc : c.base.loc, l, f, st);
      if (inout) this.written(l, st);
      this.args(e, f, st);
      return;
    }
    this.expr(c, f, st);
    this.args(e, f, st);
  }

  args(e, f, st) {
    for (const a of e.args) {
      const x = a.expr;
      if (x?.type === 'InOut') this.byRef(x.expr, e.loc, f, st);
      else if (f.init && isSelf(x)) this.selfArg(e, x, f, st);
      else this.expr(x, f, st);
    }
  }

  byRef(x, loc, f, st) {
    const l = x?.type === 'Ident' && x.resolved?.kind === 'local' ? x.resolved.local : null;
    if (l && f.tracked.has(l) && !st.def.has(l)) { this.uninit(loc, l, f, st, M.passedByRef); this.written(l, st); } else this.expr(x, f, st);
  }

  /** After an inout write swiftc treats the variable as set, and reports no further uses of it. */
  written(l, st) {
    for (const x of [l, ...(this.leavesOf(l) || [])]) { st.def.add(x); st.may.add(x); }
  }

  assign(e, f, st) {
    this.expr(e.value, f, st);
    if (e.op === '=') { this.store(e.target, e, f, st); return; }
    const t = e.target;
    const l = t.type === 'Ident' && t.resolved?.kind === 'local' ? t.resolved.local : null;
    if (l && f.tracked.has(l) && !st.def.has(l)) { this.uninit(e.opLoc, l, f, st, M.passedByRef); this.written(l, st); } else this.expr(t, f, st);
  }

  store(t, e, f, st) {
    switch (t.type) {
      case 'Paren': this.store(t.expr, e, f, st); return;
      case 'Tuple': for (const el of t.elems) this.store(el.expr, e, f, st); return;
      case 'Ident': {
        const r = t.resolved;
        if (r?.kind === 'local') this.setLocal(r.local, e, f, st);
        else if (f.init && r?.kind === 'member' && r.implicitSelf) this.setProperty(t.resolvedMember?.decl, e, f, st, t.loc);
        else if (f.init && r?.kind === 'self') this.setSelf(f, st);
        return;
      }
      case 'TupleIndex': case 'Member': case 'Subscript': {
        if (t.type === 'Member' && f.init && isSelf(t.base)) { this.setProperty(t.resolvedMember?.decl, e, f, st, t.base.loc); return; }
        const tp = tuplePath(t);
        if (tp && f.tracked.has(tp.local)) { this.setElements(tp.local, tp.path, e, f, st); return; }
        const root = this.storeRoot(t);
        if (!root || !f.tracked.has(root.local)) { this.expr(t.type === 'Subscript' ? t : t.base, f, st); return; }
        for (const a of root.args) this.expr(a, f, st);
        this.storeInto(root, e, f, st);
        return;
      }
      default: this.expr(t, f, st);
    }
  }

  setLocal(l, e, f, st) {
    if (!f.tracked.has(l)) return;
    const twice = st.may.has(l) ? l : (this.leavesOf(l) || []).find((x) => st.may.has(x));
    if (l.isLet && twice && !f.quiet) this.error(e.opLoc, M.letInitTwice(twice.name), [this.note(l.decl?.loc || l.loc, M.noteLetToVar())]);
    this.written(l, st);
  }

  // ── initializers ──

  initInfo(fn) {
    const d = fn.owner;
    const s = fn.decl?.syntax;
    const delegating = d.kind === 'enum' || !!s?.convenience || this.callsSelfInit(s?.body);
    const superDecl = d.isClass ? this.w.superclassDecl(d) : null;
    return {
      owner: d, isClass: d.isClass, delegating, superDecl, declLoc: s?.loc,
      props: delegating ? [] : this.storedNeedingInit(d),
      implicitSuper: !!superDecl && this.implicitSuperInit(superDecl),
    };
  }

  callsSelfInit(body) {
    let found = false;
    walk(body, (n) => { if (n.type === 'Call' && n.callee?.type === 'Member' && n.callee.name === 'init' && n.callee.base?.type === 'Ident' && n.callee.base.name === 'self') found = true; });
    return found;
  }

  /** Stored properties an initializer must assign: no initial value, not an implicitly-nil `var x: T?`. */
  storedNeedingInit(d) {
    return [...d.members.values()].flat()
      .filter((m) => m.kind === 'var' && !m.static && m.syntax && !m.syntax.computed && !m.syntax.init && !m.syntax.lazy && !m.syntax.attributed
        && !(!m.syntax.isLet && this.w.isOptional(this.w.varType(m))))
      .sort((a, b) => a.syntax.loc.line - b.syntax.loc.line || a.syntax.loc.col - b.syntax.loc.col);
  }

  /** swiftc calls `super.init()` itself when that is the superclass's only designated initializer. */
  implicitSuperInit(sup) {
    const inits = [...sup.members.values()].flat().filter((m) => m.kind === 'init' && !m.syntax?.convenience);
    if (!inits.length) return true;
    return inits.length === 1 && (inits[0].syntax?.params || []).every((p) => p.default);
  }

  missingNotes(f, st) {
    return f.init.props.filter((p) => !st.def.has(p)).map((p) => this.note(p.syntax.nameLoc, M.noteNotInitialized(p.name)));
  }

  selfMember(decl, loc, f, st, selfLoc) {
    const I = f.init;
    if (!decl || f.quiet) return;
    if (I.delegating) {
      if (!st.def.has(SELF)) this.error(loc, M.selfBeforeSelfInit());
      return;
    }
    if (I.props.includes(decl)) {
      if (st.def.has(decl)) return;
      if (I.isClass) this.error(loc, M.usedBeforeInit(decl.isLet, `self.${decl.name}`));
      else this.error(loc, M.selfBeforeAllInit(), [this.note(decl.syntax.nameLoc, M.noteNotInitialized(decl.name))]);
      return;
    }
    if (decl.kind === 'var' && !decl.static && decl.syntax && !decl.syntax.computed) return;
    if (decl.kind === 'var' || decl.kind === 'func') this.selfUse(selfLoc, f, st, decl.kind === 'func' ? decl.name : null);
  }

  /** `self` handed to a call: swiftc reports a struct's at `self`, a class's at the call unless it is boxed as Any. */
  selfArg(e, x, f, st) {
    const I = f.init;
    if (!I.isClass || I.delegating) { this.selfUse(x.loc, f, st, null); return; }
    if (T.resolve(x.convertTo)?.k !== 'exist') { this.selfUse(e.callee.nameLoc || e.callee.loc, f, st, calleeName(e.callee)); return; }
    const miss = I.props.find((p) => !st.def.has(p));
    if (miss && !f.quiet) this.error(x.loc, M.usedBeforeInit(miss.isLet, `self.${miss.name}`));
  }

  /** `self` itself escapes: a method call, or self passed along, before it is fully built. */
  selfUse(loc, f, st, method) {
    const I = f.init;
    if (f.quiet) return;
    if (I.delegating) {
      if (!st.def.has(SELF)) this.error(loc, M.selfBeforeSelfInit());
      return;
    }
    if (I.superDecl && !st.def.has(SUPER) && method) { this.error(loc, M.selfMethodBeforeSuper(method)); return; }
    if (I.props.every((p) => st.def.has(p))) return;
    if (I.isClass && method) this.error(loc, M.selfMethodBeforeAllInit(method), this.missingNotes(f, st));
    else this.error(loc, M.selfBeforeAllInit(), this.missingNotes(f, st));
  }

  setProperty(d, e, f, st, loc) {
    const I = f.init;
    if (!d || d.kind !== 'var') return;
    if (I.delegating) {
      if (!st.def.has(SELF) && !f.quiet) this.error(loc, M.selfBeforeSelfInit());
      return;
    }
    if (I.props.includes(d)) {
      if (d.isLet && st.may.has(d) && !f.quiet) this.error(e.opLoc, M.letInitTwice(`self.${d.name}`), [this.note(d.syntax.loc, M.noteLetToVar())]);
      st.def.add(d);
      st.may.add(d);
    } else if (d.isLet && d.syntax?.init && d.owner === I.owner && !f.quiet) {
      this.error(e.opLoc, M.letInitTwice(`self.${d.name}`), [this.note(d.syntax.loc, M.noteLetToVar()), this.note(d.syntax.nameLoc, M.noteInitialValue())]);
    }
  }

  setSelf(f, st) {
    for (const p of f.init.props) { st.def.add(p); st.may.add(p); }
    st.def.add(SELF);
    st.may.add(SELF);
  }

  delegate(e, f, st) {
    const I = f.init;
    if (!I) return;
    if (e.delegation === 'self') { this.setSelf(f, st); return; }
    const loc = e.callee.nameLoc;
    if (st.may.has(SUPER)) { if (!f.quiet) this.error(loc, M.superInitTwice()); } else {
      const miss = I.props.find((p) => !st.def.has(p));
      if (miss && !f.quiet) this.error(loc, M.propNotInitAtSuper(miss.name));
    }
    st.def.add(SUPER);
    st.may.add(SUPER);
  }

  /** Leaving an initializer, by `return` or by its closing brace. */
  initReturn(f, st, loc) {
    const I = f.init;
    if (f.quiet) return;
    if (I.delegating) {
      if (!st.def.has(SELF)) this.error(loc, M.selfInitNotAllPaths());
      return;
    }
    if (I.superDecl && !st.def.has(SUPER)) {
      if (!I.implicitSuper) { this.error(loc, M.superInitNotAllPaths()); return; }
      const miss = I.props.find((p) => !st.def.has(p));
      if (miss) this.error(I.declLoc, M.propNotInitAtImplicitSuper(miss.name));
      return;
    }
    if (I.superDecl) return;
    const missing = this.missingNotes(f, st);
    if (missing.length) this.error(loc, M.initIncomplete(), missing);
  }

  // ── closures ──

  closure(e, f, st) {
    if (!f.quiet) {
      const seen = new Set();
      let selfSeen = false;
      walk(e.body, (n) => {
        if (n.type !== 'Ident') return;
        const r = n.resolved;
        const l = r?.kind === 'local' ? r.local : null;
        if (l && f.tracked.has(l) && !st.def.has(l) && !seen.has(l)) {
          seen.add(l);
          this.uninit(e.loc, l, f, st, M.capturedBeforeInit);
        } else if (f.init && !f.init.delegating && !selfSeen && (r?.kind === 'self' || (r?.kind === 'member' && r.implicitSelf))) {
          selfSeen = true;
          if (f.init.props.some((p) => !st.def.has(p))) this.error(e.loc, M.selfCaptured(), this.missingNotes(f, st));
        }
      });
    }
    const g = this.frame({ kind: 'closure', result: e.closureResult });
    const end = this.block(e.body.body, g, live());
    if (end.live && e.closureResult) this.fellOff(e.body.body, e.closureResult, 'closure', e.body.closeLoc);
  }

  // ── integer constants ──

  intType(t) {
    const r = t && T.resolve(T.zonk(t));
    return r?.k === 'nominal' && INT_TYPES[r.decl.name] && r.decl === this.w.std[r.decl.name] ? r.decl.name : null;
  }

  literalFits(e) {
    const t = this.intType(e.ty);
    if (!t || e.value === undefined) return;
    const [lo, hi] = bounds(t);
    if (e.value >= lo && e.value <= hi) return;
    const [bits, signed] = INT_TYPES[t];
    if (this.builtinAt) this.error(this.builtinAt, M.literalOverflowBuiltin(String(e.value), signed, bits));
    else if (e.value < 0n && lo === 0n) this.error(e.loc, M.negativeUnsigned(String(e.value), t));
    else this.error(e.loc, M.literalOverflow(String(e.value), t));
  }

  constant(e) {
    if (!ARITH.has(e.op) || !e.operatorDecl?.stdlib) return;
    const t = this.intType(e.ty);
    if (!t) return;
    const loc = this.builtinAt || e.opLoc;
    const r = this.value(e.rhs);
    const division = e.op === '/' || e.op === '%';
    if (division && r === 0n) { this.error(loc, M.divisionByZero()); return; }
    const l = this.value(e.lhs);
    if (l === null || r === null) return;
    const [lo, hi] = bounds(t);
    const [bits, signed] = INT_TYPES[t];
    const text = `${l} ${e.op} ${r}`;
    if (division) { if (signed && l === lo && r === -1n) this.error(loc, M.divisionOverflow(text)); return; }
    const v = arith(e.op, l, r);
    if (v >= lo && v <= hi) return;
    this.error(loc, this.builtinAt ? M.arithmeticOverflowBuiltin(text, signed, bits) : M.arithmeticOverflow(text, t));
  }

  negation(e) {
    if (e.op !== '-' || e.postfix || !e.operatorDecl?.stdlib) return;
    const t = this.intType(e.ty);
    const v = t && INT_TYPES[t][1] ? this.value(e.operand) : null;
    if (v !== null && -v > bounds(t)[1]) this.error(this.builtinAt || e.opLoc, M.arithmeticOverflowBuiltin(`0 - ${v}`, true, INT_TYPES[t][0]));
  }

  /** The value of an integer expression swiftc can fold, or null. */
  value(e) {
    const t = this.intType(e?.ty);
    if (!t) return null;
    const fits = (v) => (v !== null && v >= bounds(t)[0] && v <= bounds(t)[1] ? v : null);
    switch (e.type) {
      case 'IntLit': return fits(e.value ?? null);
      case 'Paren': return this.value(e.expr);
      case 'Cast': return e.kind === 'as' ? this.value(e.expr) : null;
      case 'Binary': {
        if (!ARITH.has(e.op) || !e.operatorDecl?.stdlib) return null;
        const l = this.value(e.lhs), r = this.value(e.rhs);
        if (l === null || r === null || ((e.op === '/' || e.op === '%') && (r === 0n || (r === -1n && l === bounds(t)[0] && l < 0n)))) return null;
        return fits(arith(e.op, l, r));
      }
      case 'Unary': {
        if (e.postfix || !e.operatorDecl?.stdlib || (e.op !== '-' && e.op !== '+')) return null;
        const v = this.value(e.operand);
        return v === null ? null : fits(e.op === '-' ? -v : v);
      }
      case 'Member': {
        const d = e.resolvedMember?.decl;
        if (!d?.stdlib || !d.static || (e.name !== 'max' && e.name !== 'min')) return null;
        return bounds(t)[e.name === 'max' ? 1 : 0];
      }
      case 'Call': return e.literalInit ? this.value(e.args[0].expr) : null;
      default: return null;
    }
  }
}

function whereOf(fn) {
  switch (fn.kind) {
    case 'global function': case 'local function': case 'instance method': return fn.kind;
    case 'static method': return fn.decl?.syntax?.classMember ? 'class method' : 'static method';
    case 'getter': case 'subscript getter': return 'getter';
    default: return null;
  }
}

/** A body that is one expression, or one `if`/`switch` whose branches are single expressions, returns its value. */
function isExpressionBody(stmts) {
  if (stmts.length !== 1) return false;
  const s = stmts[0];
  if (s.implicitReturn) return true;
  const single = (body) => body.length === 1 && (body[0].type === 'ExprStmt' || body[0].type === 'Throw' || isExpressionBody(body));
  if (s.type === 'If') return single(s.then.body) && !!s.else && (s.else.type === 'If' ? isExpressionBody([s.else]) : single(s.else.body));
  if (s.type === 'Switch') return s.cases.every((c) => single(c.body));
  return false;
}

function isSelf(e) {
  return e?.type === 'Ident' && e.name === 'self' && e.resolved?.kind === 'self';
}

function calleeName(c) {
  return c.type === 'Ident' || c.type === 'Member' ? c.name : null;
}

function children(e) {
  switch (e.type) {
    case 'Paren': case 'Try': case 'Await': case 'ForceUnwrap': case 'OptionalChain': case 'Cast': return [e.expr];
    case 'TupleIndex': return [e.base];
    case 'Subscript': return [e.base, ...e.args.map((a) => a.expr)];
    case 'ArrayLit': return e.elems;
    case 'DictLit': return e.pairs.flatMap((p) => [p.key, p.value]);
    case 'Tuple': return e.elems.map((x) => x.expr);
    case 'StringLit': return e.parts.filter((p) => typeof p !== 'string');
    case 'Range': return [e.lower, e.upper];
    default: return [];
  }
}
