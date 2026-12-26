# Loom Project Structure & Manifest (`project.loom`)

## Canonical Progression

Loom scales smoothly from a single file to a multi-module project with dependencies and tests:

### 1. Single-File Program (Zero Configuration)
```text
hello.loom
```
Run directly with `loom run hello.loom` or `loom check hello.loom`.

### 2. Standard Project Layout
```text
my-project/
├── project.loom        # Single source of truth for project & Toolbox app metadata
├── project.lock        # Deterministic dependency lockfile (created only when dependencies exist)
├── src/
│   └── main.loom       # Entry module (or src/lib.loom for libraries)
├── assets/             # Optional static text/CSS assets
├── tests/              # Optional *.test.loom suites
└── dist/               # Generated artifacts (removed by `loom clean`)
```

---

## `project.loom` Schema

`project.loom` uses Loom's own declarative block syntax — no `package.json`, `tsconfig.json`, or separate `manifest.json`:

```loom
project {
  id: "dev.local.myapp",
  name: "My App",
  version: "0.1.0",
  description: "Concise project description.",
  target: "toolbox",            // "toolbox" | "script" | "library" (auto-detected if omitted)
  category: "utilities",        // Toolbox target category
  entry: "src/main.loom",       // Default: src/main.loom -> src/lib.loom -> main.loom
  out_dir: "dist",              // Default: "dist"
  assets: ["assets/guide.txt"], // Optional bundled assets
  styles: "assets/custom.css",  // Optional custom CSS appended to Toolbox tokens
  allow_origins: ["https://api.example.org"],
  deny_permissions: ["fs:write"],
  window: { width: 720, height: 520 },
  dependencies: {
    money: "path:../money-lib",
    calc: "1.0.0",
  },
}
```

### Single Source of Truth Rule (`E405`)
* Multi-file projects declare metadata in `project.loom`.
* Single-file Toolbox apps may declare an inline `app { ... }` block instead.
* Having **both** `project.loom` and an inline `app { ... }` block is rejected with `E405`.
