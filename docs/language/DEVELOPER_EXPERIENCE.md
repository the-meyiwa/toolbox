# Developer Experience, Project Structure & Standard Library (Workstream D)

## 1. Project Structure: Zero Config to Scalable Cohesive Layout (`ADR-009`)

### Tier 1 — Single-File Program or Toolbox App (Zero Config Files)
A beginner or script author needs **one file**:
```text
quick-notes.loom
```
Running `loom run quick-notes.loom` or `loom pack quick-notes.loom` infers the entry point, reads optional `app { ... }` metadata directly from the file, bundles reachable `std/*` helpers, infers Toolbox permissions, and emits a runnable `.tbapp`.

### Tier 2 — Standard Multi-File Project (One Manifest, One Lockfile)
When a project grows beyond one file, it uses a single, clean layout—no `tsconfig.json`, no bundler config, no linter config, no `.prettierrc`, no `node_modules/` folder:

```text
budget-tracker/
├── project.loom        # Unified project manifest (metadata, target, deps, permissions)
├── project.lock        # Deterministic SHA-256 lockfile (auto-managed)
├── src/
│   ├── main.loom       # Conventional entry point
│   ├── ledger.loom     # Domain logic module (`use ./ledger`)
│   └── charts.loom     # Visualization helper (`use ./charts`)
├── assets/             # Static assets auto-bundled into `source.files`
├── tests/              # Co-located or dedicated `*_test.loom` test suites
└── dist/               # Generated output (gitignored: `.tbapp`, `.js`, `.js.map`)
```

Example unified `project.loom`:
```loom
project {
  id: "dev.local.budget",
  name: "Budget Tracker",
  version: "1.0.0",
  description: "Track monthly spending locally.",
  category: "productivity",
  target: "toolbox",
  allow_origins: [],
  dependencies: {
    // External packages (Phase 5 registry or local path)
    // "csv": "^1.2.0",
    // "shared-math": { path: "../shared-math" }
  },
}
```

---

## 2. Batteries-Included Standard Library (`lang-stdlib`)

Organized into clean, orthogonal `std/*` modules—tree-shaken by the compiler so apps only pay for functions they actually call:

| Module | Core Capabilities |
| --- | --- |
| `std/text` | UTF-8 safe slicing, `trim`, `split`, `join`, `replace`, `starts_with`, `pad`, case transforms |
| `std/collections` | `List`, `Map`, `Set` operations (`map`, `filter`, `fold`, `sort_by`, `group_by`, `chunk`, `zip`) |
| `std/math` | Rounding, clamping, trig, statistics (`sum`, `mean`, `median`, `min`, `max`), seeded PRNG |
| `std/time` | `Date`, `DateTime`, `Duration`, ISO-8601 parsing/formatting, timezone-safe arithmetic |
| `std/json` | Type-safe `parse`, `stringify`, typed path getters (`get_text`, `get_int`, `get_list`) returning `Result` |
| `std/regex` | Safe regular expression matching, captures, and replacement |
| `std/validate` | Composable schema/input validators returning structured field errors |
| `std/task` | Structured async (`all`, `race`, `timeout`, `sleep`, `CancelToken`) |
| `std/crypto` | WebCrypto-backed `sha256`, `hmac`, `random_uuid`, `random_bytes` |
| `std/test` | Built-in `test("...", fn() { ... })`, `expect_eq`, `expect_ok`, `expect_err` |
| `std/http` | Portable HTTP client interface (backed by `toolbox/net` on Toolbox target, `fetch` on web/server targets) |
| `std/fs` | Portable filesystem interface (backed by `toolbox/fs` on Toolbox target) |
| `std/db` | Portable structured document/table query interface (backed by `toolbox/storage` / IndexedDB on Toolbox target, SQL drivers on future server targets) |
| `std/ui` | Lightweight reactive UI primitives (`column`, `row`, `text`, `heading`, `button`, `input`, `list`, `card`, `badge`) themed with `--tb-*` tokens |

---

## 3. Unified CLI Toolchain (`lang-cli`)

One binary (`loom`), eight memorable subcommands—zero competing tools:

| Command | Purpose |
| --- | --- |
| `loom new <name> [--lib\|--app]` | Scaffold a minimal single-file app or multi-file project |
| `loom check [file]` | Fast parse + typecheck + permission analysis with rich diagnostics |
| `loom build [file]` | Compile to target output (`dist/app.js`, `dist/app.js.map`, `dist/manifest.json`) |
| `loom pack [file]` | Compile and emit SHA-256 verified `dist/<id>-<version>.tbapp` |
| `loom run [file]` | Compile and execute locally (or preview in Toolbox) |
| `loom test [filter]` | Discover and run all `test` blocks (zero external test runner setup) |
| `loom fmt [--check]` | Opinionated canonical code formatter (one style, zero bikeshedding) |
| `loom doc` | Extract `///` doc comments into clean Markdown/HTML API documentation |
| `loom add / remove / update` | Manage `project.loom` dependencies and `project.lock` (local path deps in Phase 3; remote registry in Phase 5) |

---

## 4. Package Management Architecture (Designed for Phase 5, Ready Locally Now)

* **Declarative & Locked**: Dependencies live in `project.loom` with SemVer ranges; exact resolved versions and SHA-256 digests live in `project.lock`.
* **Global Content-Addressed Cache**: Packages cache once per machine/VFS (`~/.loom/cache/<sha256>`) rather than duplicating `node_modules` in every project.
* **No Remote Registry in Prototype**: Phase 1–4 supports `std/*`, `toolbox/*`, `./local`, and `{ path: "..." }` local packages cleanly. The `PackageResolver` interface is abstracted so a remote R2 + Supabase registry plugs in during Phase 5 without changing syntax or project layout.
