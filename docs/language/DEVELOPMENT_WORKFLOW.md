# Loom Development Workflow

## Zero-Configuration Quickstart

```bash
# 1. Create a new Toolbox app (or --template cli / --template library)
loom new hello
cd hello

# 2. Typecheck & audit permissions
loom check

# 3. Format canonically
loom fmt --write

# 4. Run tests
loom test

# 5. Build deterministic output (.tbapp for Toolbox, ES2022 JS for scripts/libraries)
loom build

# 6. Run locally (executes scripts directly; prepares sandboxed preview.html + .tbapp for Toolbox apps)
loom run

# 7. Clean generated artifacts (dist/ only)
loom clean
```

## Progression Without Ceremony

| Stage | Files Needed | Commands Used |
| --- | --- | --- |
| **1. Single-file script** | `hello.loom` | `loom run hello.loom`, `loom fmt --write hello.loom` |
| **2. Multi-file project** | `project.loom`, `src/*.loom` | `loom check`, `loom build`, `loom run` |
| **3. Reusable library + tests** | `project.loom`, `src/lib.loom`, `tests/*.test.loom` | `loom test`, `loom fmt --check` |
| **4. App with dependencies** | Add `dependencies: { ... }` to `project.loom` | `loom build` (generates `project.lock`), `loom check --verify-lock` |
| **5. Toolbox desktop app** | Set `target: "toolbox"` (or import `toolbox/*`) | `loom build` -> `dist/<id>.tbapp` ready for Tools Manager / Developer Studio |

## Working Examples in This Repository
* Single-file script: [packages/lang-examples/phase3/single-file/hello.loom](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-examples/phase3/single-file/hello.loom)
* Multi-file script: [packages/lang-examples/phase3/multi-file/](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-examples/phase3/multi-file/project.loom)
* Reusable library with tests: [packages/lang-examples/phase3/money-lib/](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-examples/phase3/money-lib/project.loom)
* Project with local path dependency + tests: [packages/lang-examples/phase3/invoice-app/](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-examples/phase3/invoice-app/project.loom)
* Four complete Toolbox apps: `packages/lang-examples/{task-manager,data-dashboard,api-explorer,budget-studio}`
