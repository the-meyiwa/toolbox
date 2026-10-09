// Rebuilds msf's syntax tree from msf_dump_tree_string() JSON into plain
// objects, and answers the questions every later stage asks of a node: its
// text, its name token, its modifiers, where it sits in the source.
import { TREE_FIELDS, KIND, TOKEN, KEYWORD, OP, MOD_BIT, ACCESSOR } from './msfTables.js';

const KIND_NAME = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [v, k]));
const KEYWORD_NAME = Object.fromEntries(Object.entries(KEYWORD).map(([k, v]) => [v, k]));
const OP_NAME = Object.fromEntries(Object.entries(OP).map(([k, v]) => [v, k]));
const ACCESSOR_NAME = Object.fromEntries(Object.entries(ACCESSOR).map(([k, v]) => [v, k]));
const TOKEN_FIELDS = 8;

/** Token offsets are UTF-8 bytes; JS strings index UTF-16 units. */
function byteToCharMap(source) {
  let ascii = true;
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) > 0x7f) { ascii = false; break; }
  if (ascii) return null;
  const bytes = new TextEncoder().encode(source);
  const map = new Uint32Array(bytes.length + 1);
  let b = 0;
  for (let c = 0; c < source.length; c++) {
    const cp = source.codePointAt(c);
    const width = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    for (let k = 0; k < width; k++) map[b + k] = c;
    b += width;
    if (cp >= 0x10000) c++;
  }
  map[b] = source.length;
  return map;
}

export class Node {
  constructor(tree, id, f) {
    this.tree = tree;
    this.id = id;
    this.k = f[0];
    this.kind = KIND_NAME[f[0]] || `KIND_${f[0]}`;
    this.tok = f[1];
    this.end = f[2];
    this.parentId = f[3];
    this.modLo = f[4] >>> 0;
    this.modHi = f[5] >>> 0;
    this.labelTok = f[6];
    this.a = f[7]; this.b = f[8]; this.c = f[9]; this.d = f[10]; this.e = f[11]; this.f = f[12];
    this.refs = [f[13], f[14], f[15], f[16], f[17]];
    this.children = [];
    this.parent = null;
  }

  mod(name) {
    const bit = MOD_BIT[name];
    if (bit === undefined) throw new Error(`unknown modifier ${name}`);
    if (bit < 0) return false;
    return bit < 32 ? (this.modLo & (1 << bit)) !== 0 : (this.modHi & (1 << (bit - 32))) !== 0;
  }

  /** Raw modifier bit — for the parser's node-specific flags (range prefix/postfix, …). */
  flag(bit) {
    return bit < 32 ? (this.modLo & (2 ** bit)) !== 0 : (this.modHi & (2 ** (bit - 32))) !== 0;
  }

  ref(i) { return this.refs[i] >= 0 ? this.tree.nodes[this.refs[i]] : null; }
  /** First token's text — the node's "head". */
  get head() { return this.tree.tokenText(this.tok); }
  /** Whole source text the node spans. */
  get text() { return this.tree.spanText(this.tok, this.end); }
  /** Name token (decls, member exprs) or operator token (binary, unary, cast). */
  get nameTok() { return this.a > 0 ? this.a : 0; }
  get name() { return this.a > 0 ? this.tree.tokenText(this.a) : null; }
  get label() { return this.labelTok > 0 ? this.tree.tokenText(this.labelTok) : null; }
  get accessor() { return this.kind === 'ACCESSOR_DECL' ? ACCESSOR_NAME[this.b] : null; }
  get line() { return this.tree.token(this.tok)?.line ?? 0; }
  get col() { return this.tree.token(this.tok)?.col ?? 0; }
  child(kind) { return this.children.find((c) => c.kind === kind) || null; }
  all(kind) { return this.children.filter((c) => c.kind === kind); }
}

export class Tree {
  constructor(json, source) {
    const data = typeof json === 'string' ? JSON.parse(json) : json;
    if (data.fields !== TREE_FIELDS) {
      throw new Error(`msf tree has ${data.fields} fields per node; this build reads ${TREE_FIELDS}. Regenerate msfTables.js.`);
    }
    this.source = source;
    this.charAt = byteToCharMap(source);
    this.tok = data.tokens;
    this.tokenCount = data.tokens.length / TOKEN_FIELDS;
    this.nodes = [];
    for (let i = 0, n = data.nodes.length / TREE_FIELDS; i < n; i++) {
      this.nodes.push(new Node(this, i, data.nodes.slice(i * TREE_FIELDS, (i + 1) * TREE_FIELDS)));
    }
    for (const node of this.nodes) {
      if (node.parentId >= 0) {
        node.parent = this.nodes[node.parentId];
        node.parent.children.push(node);
      }
    }
    this.root = this.nodes[0] || null;
    this.parseErrors = data.errors.map(([line, col, start, end, message]) => ({
      line, col, start: this.char(start), end: this.char(end), message,
    }));
  }

  char(byte) { return this.charAt ? this.charAt[Math.min(byte, this.charAt.length - 1)] : byte; }

  token(i) {
    if (i < 0 || i >= this.tokenCount) return null;
    const o = i * TOKEN_FIELDS, t = this.tok;
    return {
      type: t[o], pos: t[o + 1], len: t[o + 2], line: t[o + 3], col: t[o + 4],
      keyword: KEYWORD_NAME[t[o + 5]] || 'NONE', op: OP_NAME[t[o + 6]] || 'NONE', newlineBefore: t[o + 7] === 1,
    };
  }


  tokenText(i) {
    if (i < 0 || i >= this.tokenCount) return '';
    const o = i * TOKEN_FIELDS;
    return this.source.slice(this.char(this.tok[o + 1]), this.char(this.tok[o + 1] + this.tok[o + 2]));
  }

  /** Source text for the token range [from, to). */
  spanText(from, to) {
    if (from >= to || from < 0) return '';
    const first = from * TOKEN_FIELDS, last = (Math.min(to, this.tokenCount) - 1) * TOKEN_FIELDS;
    return this.source.slice(this.char(this.tok[first + 1]), this.char(this.tok[last + 1] + this.tok[last + 2]));
  }
}

/** Indented outline for learning msf's tree shapes and debugging. */
export function outline(node, depth = 0, out = []) {
  const bits = [node.kind];
  if (node.name) bits.push(`name=${JSON.stringify(node.name)}`);
  if (node.label) bits.push(`label=${node.label}`);
  if (node.accessor) bits.push(node.accessor);
  const mods = Object.keys(MOD_BIT).filter((m) => MOD_BIT[m] >= 0 && node.mod(m));
  if (mods.length) bits.push(`mods=${mods.join('|')}`);
  const refs = node.refs.map((r, i) => (r >= 0 ? `r${i}=#${r}` : '')).filter(Boolean);
  if (refs.length) bits.push(refs.join(' '));
  const text = node.text.replace(/\s+/g, ' ');
  out.push(`${'  '.repeat(depth)}#${node.id} ${bits.join(' ')}  «${text.length > 60 ? `${text.slice(0, 57)}…` : text}»`);
  for (const c of node.children) outline(c, depth + 1, out);
  return out;
}

export { TOKEN, KIND };
