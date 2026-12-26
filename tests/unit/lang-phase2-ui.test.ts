import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildModuleGraph,
  checkModuleGraph,
  lowerToHir,
  MemorySourceHost,
} from '../../packages/lang-core';
import { emitJavaScript } from '../../packages/lang-codegen-js';
import { getStdModuleSignatures } from '../../packages/lang-stdlib';

function compileUiApp(source: string) {
  const host = new MemorySourceHost({ 'main.loom': source });
  const ext = getStdModuleSignatures();
  const graph = buildModuleGraph('main.loom', host, ext);
  const checked = checkModuleGraph(graph, ext);
  expect(checked.diagnostics).toEqual([]);
  const hir = lowerToHir(checked, { treeShake: true });
  const emitted = emitJavaScript(hir, { mode: 'factory' });
  const factory = new Function(`return (${emitted.js});`)() as () => Record<
    string,
    (...args: unknown[]) => unknown
  >;
  return factory();
}

describe('Loom Phase 2 — Portable std/ui Reactive Programming Model', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
  });

  it('renders reactive State<T> and Derived<T>, updates DOM on click, and stops updating after dispose()', async () => {
    const exports = compileUiApp(`
use std/ui as ui

pub fn boot() -> ui.Subscription {
  let count = ui.state(0)
  let doubled = ui.derived(count, fn(n: Int) => n * 2)
  return ui.mount_app(fn() => ui.column([
    ui.heading("Counter: \${count.get()}"),
    ui.text("Doubled: \${doubled.get()}"),
    ui.button("Increment", fn() => count.update(fn(n: Int) => n + 1)),
    ui.when(count.get() > 0, fn() => ui.badge("Positive", "success")),
  ]))
}
`);

    const sub = exports.boot!() as { dispose: () => void };
    const appEl = document.getElementById('app')!;
    expect(appEl.querySelector('h1')?.textContent).toBe('Counter: 0');
    expect(appEl.querySelector('p')?.textContent).toBe('Doubled: 0');
    expect(appEl.querySelector('.loom-badge')).toBeNull();

    // Click button -> microtask reactive re-render
    (appEl.querySelector('button') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(appEl.querySelector('h1')?.textContent).toBe('Counter: 1');
    expect(appEl.querySelector('p')?.textContent).toBe('Doubled: 2');
    expect(appEl.querySelector('.loom-badge')?.textContent).toBe('Positive');

    // Dispose cleans up subscriptions and empties root
    sub.dispose();
    expect(appEl.innerHTML).toBe('');
  });

  it('preserves active input focus across reactive updates and renders tables, charts, tabs, and modals accessibly', async () => {
    const exports = compileUiApp(`
use std/ui as ui

pub fn boot() -> ui.Subscription {
  let text_val = ui.state("")
  let tab = ui.state("overview")
  let modal_open = ui.state(false)

  return ui.mount_app(fn() => ui.column([
    ui.input("search-box", text_val.get(), "Type query...", fn(v: Text) => text_val.set(v)),
    ui.tabs(tab.get(), [
      ui.TabItem { id: "overview", label: "Overview" },
      ui.TabItem { id: "details", label: "Details" },
    ], fn(id: Text) => tab.set(id)),
    ui.bar_chart([
      ui.ChartBar { label: "Alpha", value: 80.0, display: "80" },
      ui.ChartBar { label: "Beta", value: 40.0, display: "40" },
    ]),
    ui.table(["Col A", "Col B"], [["R1", text_val.get()]]),
    ui.button("Open Dialog", fn() => modal_open.set(true)),
    ui.modal(modal_open.get(), "Confirm Action", ui.text("Inside modal"), fn() => modal_open.set(false)),
  ]))
}
`);

    const sub = exports.boot!() as { dispose: () => void };
    const appEl = document.getElementById('app')!;

    // Focus input and type
    const input = document.getElementById('search-box') as HTMLInputElement;
    input.focus();
    input.value = 'hello';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();

    const inputAfter = document.getElementById('search-box') as HTMLInputElement;
    expect(document.activeElement).toBe(inputAfter);
    expect(appEl.querySelectorAll('table th').length).toBe(2);
    expect(appEl.querySelectorAll('table td')[1]?.textContent).toBe('hello');
    expect(appEl.querySelectorAll('.loom-chart-row').length).toBe(2);

    // Tabs accessibility
    const tabs = appEl.querySelectorAll('[role="tab"]');
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    (tabs[1] as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(appEl.querySelectorAll('[role="tab"]')[1]?.getAttribute('aria-selected')).toBe('true');

    // Modal open & Escape close
    const openBtn = Array.from(appEl.querySelectorAll('button')).find((b) => b.textContent === 'Open Dialog')!;
    openBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    const dialog = appEl.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');

    const backdrop = appEl.querySelector('.loom-modal-backdrop')!;
    backdrop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(appEl.querySelector('[role="dialog"]')).toBeNull();

    sub.dispose();
  });
});
