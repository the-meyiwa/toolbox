# Loom UI Programming Model (`std/ui`)

> **Status:** **Implemented** in `packages/lang-stdlib/ui-signatures.ts` and `packages/lang-stdlib/ui-runtime.ts`.
> **ADR Alignment:** Strictly honors `ADR-002` (pure typed library — zero `view` keyword or UI grammar in `lang-core`) and `ADR-005` (immutable values by default, explicit state mutation boundaries).

---

## 1. Architecture Choice: Typed Component Trees + Fine-Grained Reactive State

Phase 2 evaluated both pure static component trees (Approach A) and reactive state rendering (Approach B) and unified them cleanly without introducing a heavy Virtual DOM:

* **Typed Component Functions**: Components are ordinary Loom functions returning `ui.UiNode` (e.g. `pub fn entry_card(entry: models.BudgetEntry, ...) -> ui.UiNode`). They compose freely across modules.
* **Explicit Reactive State (`State<T>` & `Derived<T>`)**:
  * `let count = ui.state(0)` creates a typed `State<Int>` container.
  * State values remain immutable (`List<T>`, frozen `record`s). Updates happen explicitly through `state.set(next)` or `state.update(fn(prev) => next)`.
  * `ui.derived(source, compute)` memoizes derived values and notifies subscribers only when the computed value changes (`Object.is`).
* **Automatic Dependency Tracking (`ui.mount_app`)**:
  * `ui.mount_app(fn() => UiNode)` executes the render function inside a dependency-tracking observer context (`globalThis.__loom_ui_observer`).
  * Any `State.get()` or `Derived.get()` read during render automatically subscribes the mount to that state.
  * Multiple `.set()` calls in a single event handler batch into a single microtask re-render (`Promise.resolve().then(renderNow)`).
  * **Focus & Caret Preservation**: Before replacing DOM nodes, `mount_app` records `document.activeElement.id`, `selectionStart`, and `selectionEnd`, and restores focus/caret after mounting so typing into `ui.input("id", ...)` stays smooth without a Virtual DOM diff engine.

---

## 2. Lifecycle, Disposal & Memory Safety

* `ui.mount(node)` and `ui.mount_app(render)` return a `ui.Subscription` handle with `.dispose()`.
* Calling `sub.dispose()`:
  1. Marks the mount disposed (canceling any pending microtask renders).
  2. Unsubscribes every tracked `State` and `Derived` listener.
  3. Empties the mount container so DOM event listeners attached to child nodes are eligible for GC.
* `state.subscribe(cb)` and `derived.subscribe(cb)` likewise return `ui.Subscription` handles.

---

## 3. Portable Component Catalog

| Category | Primitives |
| --- | --- |
| **State & Mount** | `state<T>`, `derived<A, B>`, `mount`, `mount_app` |
| **Layout** | `column`, `row`, `grid(cols, children)`, `card`, `section(title, children)`, `divider`, `spacer`, `empty`, `styled(classes, styles, child)` |
| **Typography & Metrics** | `heading`, `subheading`, `text`, `muted`, `badge(text, tone?)`, `stat(label, value, sub?)` |
| **Feedback & Viz** | `empty_state`, `loading_state`, `error_banner`, `progress_bar`, `bar_chart(List<ChartBar>)` |
| **Controls & Forms** | `button`, `button_variant`, `button_disabled`, `input`, `textarea`, `checkbox`, `select`, `form`, `tabs` |
| **Data & Flow** | `table(headers, rows)`, `list_view`, `when(cond, fn)`, `each(items, fn)`, `modal(open, title, body, on_close)` |

---

## 4. Accessibility, Security & Styling

* **Zero `innerHTML` Injection**: Every component builds DOM nodes via `document.createElement` and sets user text exclusively via `.textContent` (immune to XSS).
* **Built-In Semantics**: `<button type="button">`, `<th scope="col">`, `<ul>`/`<li>`, `role="alert"` on error banners, `role="status"` + `aria-live="polite"` on loading states, `role="tablist"`/`role="tab"`/`aria-selected` on tabs, `role="progressbar"` + `aria-valuenow`, and `role="dialog"` + `aria-modal="true"` + Escape key dismissal on modals.
* **Portability & Theming**: `std/ui` emits neutral `.loom-*` classes with zero Toolbox imports. `lang-target-toolbox` bundles an adaptive CSS layer bound to Toolbox's `--tb-*` design tokens (`--tb-bg`, `--tb-fg`, `--tb-surface`, `--tb-border`, `--tb-accent`) with responsive `@media (max-width: 600px)` grid collapsing. Applications can also declare custom `styles: "assets/app.css"` in `project.loom`.

---

## 5. Known Phase 2 Performance Limits
* Full-subtree re-rendering on state change is fast for typical productivity apps (5–200 items, sub-millisecond in benchmarks), but very large tables (>1,000 live rows) or canvas-heavy animations would benefit from keyed DOM reconciliation in a future phase.
