import { describe, expect, it } from 'vitest';
import {
  buildModuleGraph,
  checkModuleGraph,
  lex,
  MemorySourceHost,
  parse,
} from '../../packages/lang-core';
import { getStdModuleSignatures } from '../../packages/lang-stdlib';
import { getToolboxModuleSignatures } from '../../packages/lang-target-toolbox';

function combinedExternals() {
  const m = getStdModuleSignatures();
  for (const [k, v] of getToolboxModuleSignatures()) m.set(k, v);
  return m;
}

function checkSingle(source: string, file = 'main.loom') {
  const host = new MemorySourceHost({ [file]: source });
  const ext = combinedExternals();
  const graph = buildModuleGraph(file, host, ext);
  return checkModuleGraph(graph, ext);
}

describe('Loom Phase 1.1 — Lexer & Parser', () => {
  it('lexes and parses ${expr} interpolation, nested expressions, plain braces, and escapes (ADR-004)', () => {
    const src = `
fn greet(name: Text, n: Int) -> Text {
  let json = "{\\"a\\": 1, \\"b\\": 2}"
  let escaped = "cost is \\$5"
  let nested = "hi \${name}, next is \${n + 1}, inner=\${"ok:\${n}"}"
  return json + escaped + nested
}
`;
    const lexed = lex(src, 'test.loom');
    expect(lexed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const parsed = parse(src, 'test.loom');
    expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const checked = checkSingle(src);
    expect(checked.diagnostics).toEqual([]);
  });

  it('reports E004 for invalid string escape sequences with accurate line/col span', () => {
    const src = 'fn f() -> Text {\n  return "bad \\q escape"\n}\n';
    const lexed = lex(src, 'esc.loom');
    expect(lexed.diagnostics.some((d) => d.code === 'E004' && d.span.line === 2)).toBe(true);
  });

  it('parses choice, trait, implement, with, defer, worker fn, Ok(), Map.new(), and #{} maps', () => {
    const src = `
choice Shape {
  Circle(radius: Float),
  Point,
}

trait Area {
  fn area(self) -> Float
}

record Box {
  w: Int,
  h: Int,
}

implement Area for Shape {
  fn area(self) -> Float {
    return match self {
      Circle(r) => 3.14 * r * r,
      Point => 0.0,
    }
  }
}

worker fn double_it(x: Int) -> Int {
  return x * 2
}

async fn run() -> Result<Void, Error> {
  let empty = Map.new()
  let filled = #{ "a": 1, "b": 2 }
  let b1 = Box { w: 10, h: 20 }
  let b2 = b1 with { w: 30 }
  defer {
    let _done = b2.w + filled.len() + empty.len()
  }
  let res = await double_it(5)?
  let _ = res
  return Ok()
}
`;
    const parsed = parse(src, 'full.loom');
    expect(parsed.diagnostics).toEqual([]);
    const checked = checkSingle(src, 'full.loom');
    expect(checked.diagnostics).toEqual([]);
  });

  it('rejects {} as a map literal with E104 (ADR-006)', () => {
    const src = `
fn bad() -> Void {
  let m = {}
}
`;
    const parsed = parse(src, 'badmap.loom');
    expect(parsed.diagnostics.some((d) => d.code === 'E104')).toBe(true);
  });

  it('lifts ? outside await so await foo()? parses as (await foo())?', () => {
    const src = `
async fn inner() -> Result<Int, Error> {
  return Ok(42)
}
async fn outer() -> Result<Int, Error> {
  let v = await inner()?
  return Ok(v)
}
`;
    const parsed = parse(src, 'await_try.loom');
    expect(parsed.diagnostics).toEqual([]);
    const checked = checkSingle(src, 'await_try.loom');
    expect(checked.diagnostics).toEqual([]);
  });

  it('recovers from syntax errors without crashing the compiler', () => {
    const src = `
fn broken(x: Int {
  let = 123
}
fn valid() -> Int {
  return 7
}
`;
    const parsed = parse(src, 'recover.loom');
    expect(parsed.diagnostics.length).toBeGreaterThan(0);
    expect(parsed.program.declarations.some((d) => d.kind === 'FnDecl' && d.name === 'valid')).toBe(true);
  });
});

describe('Loom Phase 1.2 — Multi-File Module Graph', () => {
  it('resolves diamond multi-file imports in deterministic topological order with pub visibility', () => {
    const host = new MemorySourceHost({
      'src/shared.loom': `
pub record Money {
  cents: Int,
}
pub fn add_cents(a: Money, b: Money) -> Money {
  return Money { cents: a.cents + b.cents }
}
fn secret_helper() -> Int { return 99 }
`,
      'src/a.loom': `
use "./shared" as shared
pub fn make_ten() -> shared.Money {
  return shared.Money { cents: 10 }
}
`,
      'src/b.loom': `
use "./shared" as shared
pub fn make_twenty() -> shared.Money {
  return shared.Money { cents: 20 }
}
`,
      'src/main.loom': `
use "./a" as a
use "./b" as b
use "./shared" as shared
pub fn total() -> Int {
  let sum = shared.add_cents(a.make_ten(), b.make_twenty())
  return sum.cents
}
`,
    });

    const ext = combinedExternals();
    const graph = buildModuleGraph('src/main.loom', host, ext);
    expect(graph.diagnostics).toEqual([]);
    expect(graph.orderedIds).toEqual([
      'src/shared.loom',
      'src/a.loom',
      'src/b.loom',
      'src/main.loom',
    ]);

    const checked = checkModuleGraph(graph, ext);
    expect(checked.diagnostics).toEqual([]);
  });

  it('rejects importing private symbols with E207 and missing modules with E206', () => {
    const host = new MemorySourceHost({
      'lib.loom': `fn hidden() -> Int { return 1 }`,
      'main.loom': `
use "./lib" as lib
use "./nonexistent" as nope
fn main() -> Int {
  return lib.hidden()
}
`,
    });
    const ext = combinedExternals();
    const graph = buildModuleGraph('main.loom', host, ext);
    const checked = checkModuleGraph(graph, ext);
    expect(checked.diagnostics.some((d) => d.code === 'E206')).toBe(true);
    expect(checked.diagnostics.some((d) => d.code === 'E207')).toBe(true);
  });

  it('detects circular dependencies with E204 and full cycle trace', () => {
    const host = new MemorySourceHost({
      'a.loom': `use "./b" as b\npub fn fa() -> Int { return 1 }`,
      'b.loom': `use "./c" as c\npub fn fb() -> Int { return 2 }`,
      'c.loom': `use "./a" as a\npub fn fc() -> Int { return 3 }`,
    });
    const graph = buildModuleGraph('a.loom', host, combinedExternals());
    const cycleDiag = graph.diagnostics.find((d) => d.code === 'E204');
    expect(cycleDiag).toBeDefined();
    expect(cycleDiag!.message).toContain('a.loom -> b.loom -> c.loom -> a.loom');
  });

  it('detects duplicate top-level declarations (E201 / E202)', () => {
    const checked = checkSingle(`
record Foo { x: Int }
record Foo { y: Int }
fn dup() -> Int { return 1 }
fn dup() -> Int { return 2 }
`);
    expect(checked.diagnostics.some((d) => d.code === 'E201')).toBe(true);
    expect(checked.diagnostics.some((d) => d.code === 'E202')).toBe(true);
  });
});

describe('Loom Phase 1.3 — Structured Type System', () => {
  it('enforces strict Int/Float separation without implicit coercion (ADR-003)', () => {
    const bad = checkSingle(`
fn mix() -> Float {
  let a: Int = 5
  let b: Float = 2.5
  return a + b
}
`);
    expect(bad.diagnostics.some((d) => d.code === 'E301')).toBe(true);

    const badCmp = checkSingle(`
fn cmp() -> Bool {
  return 5 < 5.5
}
`);
    expect(badCmp.diagnostics.some((d) => d.code === 'E301')).toBe(true);

    const good = checkSingle(`
fn convert() -> Float {
  let a: Int = 5
  let b: Float = 2.5
  let c: Int = Int.truncate(b)
  return Float.from_int(a + c) + b
}
`);
    expect(good.diagnostics).toEqual([]);
  });

  it('enforces read-only collections by default vs explicit mutable collections (ADR-005)', () => {
    const badList = checkSingle(`
fn mutate_readonly() -> Void {
  var items = [1, 2, 3]
  items.push(4)
}
`);
    expect(badList.diagnostics.some((d) => d.code === 'E314')).toBe(true);

    const badMap = checkSingle(`
fn mutate_map() -> Void {
  let m = #{ "a": 1 }
  m.set("b", 2)
}
`);
    expect(badMap.diagnostics.some((d) => d.code === 'E314')).toBe(true);

    const badParam = checkSingle(`
fn takes_mut(xs: MutList<Int>) -> Void {
  xs.push(1)
}
fn caller() -> Void {
  let ro = [1, 2]
  takes_mut(ro)
}
`);
    expect(badParam.diagnostics.some((d) => d.code === 'E304')).toBe(true);

    const goodMut = checkSingle(`
fn takes_ro(xs: List<Int>) -> Int {
  return xs.len()
}
fn works() -> Int {
  let m = MutList.new()
  let mut_copy = [1, 2].to_mutable()
  mut_copy.push(3)
  let mm = MutMap.new()
  mm.set("k", 10)
  return takes_ro(mut_copy) + mm.len() + m.len()
}
`);
    expect(goodMut.diagnostics).toEqual([]);
  });

  it('enforces exhaustive pattern matching on choice, Result, Option, and Bool (E311)', () => {
    const nonExhaustive = checkSingle(`
choice Color { Red, Green, Blue }
fn label(c: Color) -> Text {
  return match c {
    Red => "r",
    Green => "g",
  }
}
`);
    const e311 = nonExhaustive.diagnostics.find((d) => d.code === 'E311');
    expect(e311).toBeDefined();
    expect(e311!.message).toContain('Blue');
  });

  it('validates trait implementations (E315 missing method, E316 wrong return type, E317 trait bound)', () => {
    const badImpl = checkSingle(`
use "std/collections" as cols
trait Show {
  fn show(self) -> Text
  fn size(self) -> Int
}
record Item { name: Text }
implement Show for Item {
  fn show(self) -> Int { return 1 }
}
fn sort_items(xs: List<Item>) -> List<Item> {
  return cols.sort_by(xs, fn(i: Item) => i)
}
`);
    expect(badImpl.diagnostics.some((d) => d.code === 'E315')).toBe(true);
    expect(badImpl.diagnostics.some((d) => d.code === 'E316')).toBe(true);
    expect(badImpl.diagnostics.some((d) => d.code === 'E317')).toBe(true);
  });

  it('rejects non-serializable worker fn types (E313) and toolbox/* access inside worker fn (E310)', () => {
    const badWorker = checkSingle(`
use "toolbox/storage" as storage
use "toolbox/ui" as ui

worker fn bad_ui(node: ui.UiNode) -> Int {
  return 1
}

worker fn bad_host(key: Text) -> Int {
  let _ = await storage.get(key)
  return 0
}
`);
    expect(badWorker.diagnostics.some((d) => d.code === 'E313')).toBe(true);
    expect(badWorker.diagnostics.some((d) => d.code === 'E310')).toBe(true);
  });

  it('catches missing record fields (E307), invalid ? (E308), invalid await (E309), and unsafe Int literals (E318)', () => {
    const res = checkSingle(`
record User {
  id: Int,
  name: Text,
}
fn broken() -> Int {
  let u = User { id: 1 }
  let big = 99999999999999999999
  let r: Result<Int, Error> = Ok(1)
  let v = r?
  let w = await r
  return u.id + big + v
}
`);
    expect(res.diagnostics.some((d) => d.code === 'E307')).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'E308')).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'E309')).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'E318')).toBe(true);
  });
});
