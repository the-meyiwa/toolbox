import { describe, expect, it } from 'vitest';
import {
  buildModuleGraph,
  checkModuleGraph,
  lowerToHir,
  MemorySourceHost,
} from '../../packages/lang-core';
import { decodeSourceMap, emitJavaScript } from '../../packages/lang-codegen-js';
import { getStdModuleSignatures } from '../../packages/lang-stdlib';

function compileAndLoad(
  files: Record<string, string>,
  entry = 'main.loom',
  options: { treeShake?: boolean; host?: { print?: (...args: unknown[]) => void; runWorker?: (p: unknown) => Promise<unknown> } } = {},
) {
  const host = new MemorySourceHost(files);
  const ext = getStdModuleSignatures();
  const graph = buildModuleGraph(entry, host, ext);
  const checked = checkModuleGraph(graph, ext);
  expect(checked.diagnostics).toEqual([]);
  const hir = lowerToHir(checked, { treeShake: options.treeShake ?? true });
  const emitted = emitJavaScript(hir, { mode: 'factory', generatedFile: 'bundle.js' });

  // Evaluate emitted factory JS cleanly in Node/Vitest
  const factory = new Function(`return (${emitted.js});`)() as (
    hostObj?: unknown,
  ) => Record<string, (...args: unknown[]) => unknown>;
  const exports = factory(options.host ?? {});
  return { hir, emitted, exports };
}

describe('Loom Phase 1.4 & 1.5 — HIR Lowering, Tree Shaking, Hygienic Codegen & Stdlib', () => {
  it('lowers ? to explicit early-return without thrown sentinels and runs defer in strict LIFO order', () => {
    const logs: unknown[] = [];
    const { exports, emitted } = compileAndLoad(
      {
        'main.loom': `
fn fail_if_neg(x: Int) -> Result<Int, Error> {
  if x < 0 {
    return Err("negative")
  }
  return Ok(x * 10)
}

pub fn run_case(x: Int) -> Result<Int, Error> {
  defer print("defer-1")
  let a = fail_if_neg(x)?
  defer print("defer-2")
  if a == 20 {
    return Ok(999)
  }
  defer print("defer-3")
  return Ok(a + 1)
}
`,
      },
      'main.loom',
      { host: { print: (m) => logs.push(m) } },
    );

    // No fragile sentinel throw used for `?`
    expect(emitted.js).not.toContain('__LOOM_TRY__');

    // Case 1: Normal return -> all 3 defers run in LIFO order: 3, 2, 1
    logs.length = 0;
    const r1 = exports.run_case!(3) as { __tag: string; value: number };
    expect(r1).toEqual({ __tag: 'Ok', value: 31 });
    expect(logs).toEqual(['defer-3', 'defer-2', 'defer-1']);

    // Case 2: Early return before defer-3 -> only defer-2, defer-1 run in LIFO order
    logs.length = 0;
    const r2 = exports.run_case!(2) as { __tag: string; value: number };
    expect(r2).toEqual({ __tag: 'Ok', value: 999 });
    expect(logs).toEqual(['defer-2', 'defer-1']);

    // Case 3: ? early Err propagation before defer-2 -> only defer-1 runs!
    logs.length = 0;
    const r3 = exports.run_case!(-5) as { __tag: string; value: { message: string } };
    expect(r3.__tag).toBe('Err');
    expect(r3.value.message).toBe('negative');
    expect(logs).toEqual(['defer-1']);
  });

  it('implements strict truncating Int division, IEEE-754 Float division, and zero-division trap (ADR-003)', () => {
    const { exports } = compileAndLoad({
      'main.loom': `
pub fn int_div(a: Int, b: Int) -> Int { return a / b }
pub fn float_div(a: Float, b: Float) -> Float { return a / b }
pub fn safe_div(a: Int, b: Int) -> Int? { return Int.checked_div(a, b) }
pub fn parse_nums(s: Text) -> Result<Int, Error> { return Int.parse(s) }
`,
    });

    expect(exports.int_div!(7, 2)).toBe(3);
    expect(exports.int_div!(-7, 2)).toBe(-3);
    expect(exports.float_div!(7.0, 2.0)).toBe(3.5);
    expect(() => exports.int_div!(7, 0)).toThrow(/division by zero/i);
    expect(exports.safe_div!(7, 0)).toEqual({ __tag: 'None' });
    expect(exports.safe_div!(7, 2)).toEqual({ __tag: 'Some', value: 3 });
    expect(exports.parse_nums!('42')).toEqual({ __tag: 'Ok', value: 42 });
    expect((exports.parse_nums!('abc') as { __tag: string }).__tag).toBe('Err');
  });

  it('traps integer overflow at runtime and supports ? inside match arms with nested defer scopes', () => {
    const logs: unknown[] = [];
    const { exports } = compileAndLoad(
      {
        'main.loom': `
fn maybe_fail(ok: Bool) -> Result<Int, Error> {
  if ok { return Ok(10) }
  return Err("boom")
}

pub fn add_ints(a: Int, b: Int) -> Int {
  return a + b
}

pub fn nested_defer_match(flag: Bool) -> Result<Int, Error> {
  defer print("outer")
  let res = match flag {
    true => {
      defer print("inner")
      let v = maybe_fail(false)?
      v
    },
    false => 42,
  }
  return Ok(res)
}
`,
      },
      'main.loom',
      { host: { print: (m) => logs.push(m) } },
    );

    expect(() => exports.add_ints!(Number.MAX_SAFE_INTEGER, 1)).toThrow(/integer overflow/i);

    logs.length = 0;
    const errRes = exports.nested_defer_match!(true) as { __tag: string; value: { message: string } };
    expect(errRes.__tag).toBe('Err');
    expect(errRes.value.message).toBe('boom');
    expect(logs).toEqual(['inner', 'outer']);
  });

  it('keeps `with` record copy-update immutable and executes trait methods cleanly', () => {
    const { exports } = compileAndLoad({
      'main.loom': `
record Point {
  x: Int,
  y: Int = 10,
}

trait Norm {
  fn manhattan(self) -> Int
}

implement Norm for Point {
  fn manhattan(self) -> Int {
    return self.x + self.y
  }
}

pub fn test_records() -> List<Int> {
  let p1 = Point { x: 3 }
  let p2 = p1 with { x: 7 }
  return [p1.x, p1.y, p2.x, p2.y, p1.manhattan(), p2.manhattan()]
}
`,
    });

    expect(exports.test_records!()).toEqual([3, 10, 7, 10, 13, 17]);
  });

  it('mangles user identifiers colliding with JS globals (window, Object, Error, Promise, Map, Set, Array)', () => {
    const { exports, emitted } = compileAndLoad({
      'main.loom': `
pub fn shadow_test(window: Int, Object: Int, Error: Text) -> Text {
  let Promise = window + Object
  let Map = #{ "k": Promise }
  let Array = [1, 2, 3]
  let val = Map.get("k") ?? 0
  return "\${Error}:\${val}:\${Array.len()}"
}
`,
    });

    // Must never emit `const window =` or `(window, Object, Error)`
    expect(emitted.js).not.toMatch(/\bconst\s+window\b/);
    expect(emitted.js).toContain('__u_window');
    expect(emitted.js).toContain('__u_Object');
    expect(emitted.js).toContain('__u_Error');
    expect(exports.shadow_test!(10, 25, 'ok')).toBe('ok:35:3');
  });

  it('tree-shakes unreachable user functions and unused stdlib functions', () => {
    const { hir, emitted } = compileAndLoad({
      'main.loom': `
use "std/math" as math
use "std/text" as text

fn dead_helper() -> Float {
  return math.pow(2.0, 8.0)
}

fn dead_text(s: Text) -> Text {
  return text.to_upper(s)
}

fn main() -> Int {
  return math.abs_int(-42)
}
`,
    });

    expect(hir.treeShakeStats.removedFns).toBe(2);
    expect(hir.treeShakeStats.keptStdSymbols).toEqual(['std/math.abs_int']);
    expect(emitted.js).toContain('__ext_std_math_abs_int');
    expect(emitted.js).not.toContain('__ext_std_math_pow');
    expect(emitted.js).not.toContain('__ext_std_text_to_upper');
    expect(emitted.js).not.toContain('dead_helper');
  });

  it('emits accurate multi-file Base64-VLQ Source Map v3 covering all imported modules', () => {
    const { emitted } = compileAndLoad({
      'src/util.loom': `
pub fn double(n: Int) -> Int {
  return n * 2
}
`,
      'src/main.loom': `
use "./util" as util
pub fn main() -> Int {
  let x = util.double(21)
  return x
}
`,
    }, 'src/main.loom');

    expect(emitted.sourceMap.version).toBe(3);
    expect(emitted.sourceMap.sources).toEqual(['src/util.loom', 'src/main.loom']);
    expect(emitted.sourceMap.sourcesContent.length).toBe(2);

    const decoded = decodeSourceMap(emitted.sourceMap);
    expect(decoded.some((m) => m.source === 'src/util.loom' && m.srcLine === 3)).toBe(true);
    expect(decoded.some((m) => m.source === 'src/main.loom' && m.srcLine === 4)).toBe(true);
  });

  it('executes Tier 1 stdlib modules (std/text, std/collections, std/math, std/json, std/task, std/path)', async () => {
    const { exports } = compileAndLoad({
      'main.loom': `
use "std/text" as text
use "std/collections" as cols
use "std/math" as math
use "std/json" as json
use "std/task" as task
use "std/path" as path

pub async fn run_all() -> Result<Text, Error> {
  let cleaned = text.trim("  Hello Loom  ")
  let parts = text.split(cleaned, " ")
  let joined = text.join(parts, "-")
  let sliced = text.slice(joined, 0, 5)?

  let nums = [5, 2, 8, 1]
  let sorted = cols.sort_by(nums, fn(x: Int) => x)
  let evens = cols.filter(sorted, fn(x: Int) => x % 2 == 0)
  let doubled = cols.map(evens, fn(x: Int) => x * 2)
  let total = math.sum_int(doubled)

  let parsed = json.parse("{\\"user\\":{\\"name\\":\\"Ada\\",\\"score\\":99}}")?
  let uname = json.get_text(parsed, "user.name")?
  let score = json.get_int(parsed, "user.score")?

  let norm = path.join(["/docs", "guides", "..", "loom.md"])
  let ext = path.extname(norm)

  await task.sleep(1)
  return Ok("\${sliced}|\${total}|\${uname}:\${score}|\${norm}|\${ext}")
}
`,
    });

    const res = (await exports.run_all!()) as { __tag: string; value: string };
    expect(res).toEqual({
      __tag: 'Ok',
      value: 'Hello|20|Ada:99|/docs/loom.md|.md',
    });
  });

  it('generates a single executable workerJs dispatcher including pure helper functions', async () => {
    let workerCode = '';
    const { emitted, exports } = compileAndLoad(
      {
        'main.loom': `
use "std/math" as math

fn pure_square(n: Int) -> Int {
  return n * n
}

worker fn sum_squares(xs: List<Int>) -> Int {
  var acc = 0
  for x in xs {
    acc = acc + pure_square(math.abs_int(x))
  }
  return acc
}

pub async fn main() -> Result<Int, Error> {
  let res = await sum_squares([-2, 3, 4])?
  return Ok(res)
}
`,
      },
      'main.loom',
      {
        host: {
          runWorker: async (payload: unknown) => {
            // Execute emitted workerJs using the exact AppWorkerRunner contract:
            // `var userFn = (${workerJs}); return await userFn(payload);`
            const runner = new Function('payload', `var userFn = (${workerCode}); return userFn(payload);`);
            return await runner(payload);
          },
        },
      },
    );

    expect(emitted.workerJs).toBeDefined();
    workerCode = emitted.workerJs!;
    const out = (await exports.main!()) as { __tag: string; value: number };
    expect(out).toEqual({ __tag: 'Ok', value: 29 }); // 4 + 9 + 16
  });
});
