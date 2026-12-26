import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildModuleGraph,
  checkModuleGraph,
  lowerToHir,
  MemorySourceHost,
} from '../../packages/lang-core';
import { emitJavaScript } from '../../packages/lang-codegen-js';
import { getStdModuleSignatures } from '../../packages/lang-stdlib';
import { compileLoomFile } from '../../packages/lang-target-toolbox';

function checkOnly(source: string) {
  const host = new MemorySourceHost({ 'main.loom': source });
  const ext = getStdModuleSignatures();
  const graph = buildModuleGraph('main.loom', host, ext);
  return checkModuleGraph(graph, ext);
}

function compileAndRun(source: string) {
  const checked = checkOnly(source);
  expect(checked.diagnostics).toEqual([]);
  const hir = lowerToHir(checked, { treeShake: true });
  const emitted = emitJavaScript(hir, { mode: 'factory' });
  const factory = new Function(`return (${emitted.js});`)() as () => Record<
    string,
    (...args: unknown[]) => unknown
  >;
  return factory();
}

describe('Loom Phase 2.5 — Independent Audit Regressions', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
  });

  it('DEFECT-1 regression: Derived<T> keeps updating across multiple reactive mount_app re-renders and nested derived chains', async () => {
    const exports = compileAndRun(`
use std/ui as ui

pub fn boot() -> ui.Subscription {
  let count = ui.state(1)
  let doubled = ui.derived(count, fn(n: Int) => n * 2)
  return ui.mount_app(fn() => ui.column([
    ui.heading("\${count.get()}:\${doubled.get()}"),
    ui.button("Inc", fn() => count.update(fn(n: Int) => n + 1)),
  ]))
}
`);
    const sub = exports.boot!() as { dispose: () => void };
    const app = document.getElementById('app')!;
    expect(app.querySelector('h1')?.textContent).toBe('1:2');

    // Click 3 consecutive times — previously Derived broke after click 1 when mount_app cleared subs!
    for (const expected of ['2:4', '3:6', '4:8']) {
      (app.querySelector('button') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
      expect(app.querySelector('h1')?.textContent).toBe(expected);
    }

    sub.dispose();
  });

  it('DEFECT-2 regression: rejects mutating fields on immutable records (E302) and index assignment on read-only lists (E314)', () => {
    const recMut = checkOnly(`
record User { name: Text }
fn bad() -> Void {
  let u = User { name: "Ada" }
  u.name = "Grace"
}
`);
    expect(recMut.diagnostics.some((d) => d.code === 'E302')).toBe(true);

    const listMut = checkOnly(`
fn bad_list() -> Void {
  let xs = [1, 2, 3]
  xs[0] = 99
}
`);
    expect(listMut.diagnostics.some((d) => d.code === 'E314')).toBe(true);

    const mutListOk = checkOnly(`
fn good_list() -> Void {
  let xs = [1, 2, 3].to_mutable()
  xs[0] = 99
}
`);
    expect(mutListOk.diagnostics).toEqual([]);
  });

  it('DEFECT-3 regression: rejects non-Void functions missing a return path (E305)', () => {
    const missingRet = checkOnly(`
fn compute(x: Int) -> Int {
  let y = x + 1
}
`);
    expect(missingRet.diagnostics.some((d) => d.code === 'E305')).toBe(true);

    const emptyBody = checkOnly(`
fn empty() -> Text {}
`);
    expect(emptyBody.diagnostics.some((d) => d.code === 'E305')).toBe(true);

    const partialIf = checkOnly(`
fn maybe(flag: Bool) -> Int {
  if flag {
    return 1
  }
}
`);
    expect(partialIf.diagnostics.some((d) => d.code === 'E305')).toBe(true);

    const completeIf = checkOnly(`
fn both(flag: Bool) -> Int {
  if flag {
    return 1
  } else {
    return 2
  }
}
`);
    expect(completeIf.diagnostics).toEqual([]);
  });

  it('DEFECT-4 regression (DF-06): supports bidirectional empty-list inference for `let items: ui.State<List<Item>> = ui.state([])`', () => {
    const res = checkOnly(`
use std/ui as ui

record Item { id: Int, label: Text }

fn test_empty_state() -> List<Item> {
  let items: ui.State<List<Item>> = ui.state([])
  items.set([Item { id: 1, label: "first" }])
  return items.get()
}
`);
    expect(res.diagnostics).toEqual([]);
  });

  it('DEFECT-5 regression: catches unlisted HTTPS origin inside interpolated net.get template URLs at compile time (E408)', async () => {
    const res = await compileLoomFile(`
app {
  id: "dev.loom.netcheck",
  name: "Net Template Check",
  version: "1.0.0",
  description: "Checks interpolated template URL origins.",
  allow_origins: ["https://allowed.example.org"],
}
use toolbox/net as net

async fn fetch_user(id: Text) -> Result<Void, Error> {
  let _ = await net.get("https://evil.example.org/users/\${id}")?
  return Ok()
}
async fn main() -> Result<Void, Error> {
  return await fetch_user("42")
}
`);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.some((d) => d.code === 'E408')).toBe(true);
  });

  it('DEFECT-6 regression: std/text.truncate respects maxLen <= 0 and maxLen < suffix length', () => {
    const exports = compileAndRun(`
use std/text as text
pub fn t0() -> Text { return text.truncate("hello", 0) }
pub fn t2() -> Text { return text.truncate("hello", 2) }
pub fn t5() -> Text { return text.truncate("hello", 5) }
`);
    expect(exports.t0!()).toBe('');
    expect(exports.t2!()).toBe('..');
    expect(exports.t5!()).toBe('hello');
  });

  it('UI stress check: renders and updates 500-item list within reasonable interactive latency', async () => {
    const exports = compileAndRun(`
use std/ui as ui
use std/collections as cols

pub fn boot() -> ui.Subscription {
  let count = ui.state(500)
  return ui.mount_app(fn() => {
    let nums = cols.range(0, count.get())
    ui.column([
      ui.heading("Items: \${nums.len()}"),
      ui.button("Add", fn() => count.update(fn(n: Int) => n + 1)),
      ui.each(nums, fn(n: Int) => ui.text("Row \${n}")),
    ])
  })
}
`);
    const t0 = performance.now();
    const sub = exports.boot!() as { dispose: () => void };
    const initialMs = performance.now() - t0;
    const app = document.getElementById('app')!;
    expect(app.querySelectorAll('p').length).toBe(500);

    const t1 = performance.now();
    (app.querySelector('button') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    const updateMs = performance.now() - t1;

    expect(app.querySelectorAll('p').length).toBe(501);
    expect(initialMs).toBeLessThan(500);
    expect(updateMs).toBeLessThan(500);
    sub.dispose();
  });
});
