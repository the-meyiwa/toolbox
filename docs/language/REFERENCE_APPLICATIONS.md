# Loom Phase 2 Reference Applications

> **Location:** `packages/lang-examples/`
> **Validation Rule:** 100% of application logic is written in `.loom` source files (0 lines of handwritten JavaScript glue, 0 `package.json` / bundler / Webpack / Vite config files, 0 npm dependencies).
> **Verification:** All four applications are compiled, packaged to canonical SHA-256 `.tbapp` bundles, installed and launched through Toolbox's real `AppRuntime`, and exercised end-to-end in [lang-phase2-apps.test.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/tests/integration/lang-phase2-apps.test.ts).

---

## 1. Measured Metrics Summary

*(Measured directly from `compileLoomProject()` in Vitest on Node v26 / macOS; zero estimated numbers.)*

| Application | Loom Files | Config Files | Total Loom LOC | JS Glue | Inferred Permissions | Compile + Pack Time | Main JS | Worker JS | Total `.tbapp` | % of 1 MiB Limit |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| **1. `task-manager`** | 1 (`src/main.loom`) | 1 (`project.loom`, 10 LOC) | 256 | 0 | `storage`, `window:manage` | **4.06 ms** | 26.99 KB | — | **35.64 KB** | 3.4% |
| **2. `data-dashboard`** | 1 (`src/main.loom`) | 1 (`project.loom`, 10 LOC) | 199 | 0 | *(none)* | **3.00 ms** | 28.30 KB | 5.62 KB | **42.98 KB** | 4.1% |
| **3. `api-explorer`** | 1 (`src/main.loom`) | 1 (`project.loom`, 11 LOC) | 139 | 0 | `network` (`https://api.example.org`) | **2.09 ms** | 21.19 KB | — | **29.62 KB** | 2.8% |
| **4. `budget-studio`** | 4 (`models`, `analytics`, `components`, `main`) | 1 (`project.loom`, 11 LOC) + 1 asset | 398 | 0 | `clipboard:write`, `notifications`, `storage`, `window:manage` | **3.82 ms** | 36.89 KB | — | **46.20 KB** | 4.4% |

---

## 2. Application Breakdown

### App 1 — Personal Task Manager (`packages/lang-examples/task-manager/`)
* **Capabilities Validated:** Reactive `std/ui` (`state`, `mount_app`, `form`, `input`, `select`, `checkbox`, `tabs`, `progress_bar`, `empty_state`, `error_banner`), immutable record updates (`t with { done: next_done }`), `std/validate` rules, `std/crypto.random_uuid`, `std/time.format_date`, `toolbox/storage` persistence, `toolbox/window` dynamic title & badge synchronization, `toolbox/lifecycle.on_before_close`.
* **Runtime Verified:** Hydrates initial state, rejects blank titles with accessible `role="alert"` banner, creates & persists tasks, updates window title (`Tasks (2 active)`) and badge (`2`).

### App 2 — Metrics & Revenue Dashboard (`packages/lang-examples/data-dashboard/`)
* **Capabilities Validated:** `std/json` structured decoding, `std/validate.collect` multi-rule validation, `std/math` (`sum_float`, `mean`, `median`, `sum_int`, `round_to`), `worker fn compute_summary` isolated background execution, category tabs, search input, multi-mode sorting (`revenue`, `growth`, `name`), accessible `ui.table` + `ui.bar_chart`, explicit loading & error states.
* **Bundle-Size Discovery:** Measuring `data-dashboard` exposed that Phase 1 emitted main-bundle `std/ui` helpers into `workerJs` (`19.7 KB`). Adding worker-scoped reachability in `hir.ts` reduced `workerJs` by **71.5%** to **5.62 KB**.

### App 3 — API-Powered Release Explorer (`packages/lang-examples/api-explorer/`)
* **Capabilities Validated:** `toolbox/net.get_json` against Toolbox's verified `{ status, ok, headers, text }` bridge, `std/task.timeout(5000, ...)` timeout protection, `std/json` response extraction, `std/time.parse_iso` + `format_date`, `std/log.create("api-explorer", "info")`, HTTPS `allow_origins` static & manifest enforcement, explicit loading / error / retry / empty UI states.
* **Runtime Verified:** Decodes live 200 JSON responses, renders formatted publish dates, and renders accessible `role="alert"` + Retry control on HTTP 503 failure.

### App 4 — Multi-Module Budget Studio (`packages/lang-examples/budget-studio/`)
* **Capabilities Validated:** Four-module project layout (`models.loom` → `analytics.loom` + `components.loom` → `main.loom`), cross-module `pub choice` variants (`models.Income`, `models.Expense`), reusable UI component library (`components.summary_grid`, `components.entry_card`), bundled static asset (`assets/guide.txt` via `toolbox/app.asset`), persistent storage for entries & settings, `toolbox/menus` + `on_action`, `toolbox/clipboard.write_text`, `toolbox/notifications.send`, accessible `ui.modal` for settings.
* **Runtime Verified:** Multi-file Source Map v3 tracks all 4 `.loom` modules, bundled asset loads cleanly, net balance (`$2779.5`) renders accurately, and menu actions copy summaries and trigger notifications.

---

## 3. Honest Comparison vs Conventional TypeScript / React Workflow

| Dimension | Loom (Phase 2) | Conventional React + TypeScript + Vite |
| --- | --- | --- |
| **Config & Dependencies** | 1 `project.loom` (10–11 lines), 0 npm packages | `package.json`, `tsconfig.json`, `vite.config.ts`, `manifest.json`, `node_modules` |
| **Compile Speed** | **2–4 ms** per complete app including SHA-256 `.tbapp` | Hundreds of ms to several seconds |
| **Permissions & Security** | Automatically inferred from code; verified at compile time | Manually authored in `manifest.json`; easy to drift or over-privilege |
| **Debugging & Editor Ergonomics** | Multi-file VLQ source maps work, **but no IDE/LSP/CodeMirror integration yet** (Phase 4) | Mature TypeScript LS, breakpoints, hot reload |
| **UI Ecosystem & Performance** | Clean built-in `std/ui` handles productivity apps well; **no keyed DOM diffing yet** for >1,000-row lists | Massive ecosystem + fine-grained reconciliation |
| **Verbosity Weaknesses Observed** | Nested `match` on multiple `Result`s and typing empty `ui.state([])` needed boilerplate (see `DEVELOPER_FRICTION.md`) | Concise generic inference (`useState<Item[]>([])`) |
