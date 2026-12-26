# Loom CLI & Tooling Reference

Every capability of the Loom toolchain is exposed through one standalone `loom` executable.

---

## Global Options

| Flag | Purpose |
| --- | --- |
| `--version`, `-v` | Show Loom CLI, language spec, Node runtime, and platform info (supports `--json`) |
| `--help`, `-h` | Show global help, or per-command help (`loom <command> --help`) |
| `--json` | Emit machine-readable JSON (`loom.diagnostics.v1` for compiler commands) |
| `--no-color` | Disable ANSI terminal colors (also respects `NO_COLOR` and non-TTY pipes) |
| `--registry <url\|dir>` | Override the target package registry (HTTPS URL or local filesystem directory) |

---

## Project Commands

| Command | Description |
| --- | --- |
| `loom new [name] [--template cli\|library\|app]` | Create a new Loom project (default: standalone runnable `cli` script). Prompts interactively if `name` is omitted in a TTY. |
| `loom init [--template cli\|library\|app]` | Initialize Loom in the current directory without overwriting existing files. |
| `loom check [path] [--target ...] [--verify-lock] [--json]` | Typecheck and validate a project or single `.loom` file offline. |
| `loom build [path] [--target ...] [--out <dir>] [--mode dev\|prod] [--verify-lock] [--json]` | Compile to ES2022 JS + Source Map v3 (`script`/`library`) or `.tbapp` (`toolbox`). |
| `loom run [path] [--verify-lock] [--json] [-- <args...>]` | Compile and execute a standalone Loom program or single `.loom` file on Node.js. |
| `loom test [files...] [--verify-lock] [--json]` | Discover (`tests/**/*.loom`, `**/*.test.loom`) and execute sync/async `std/test` suites. |
| `loom fmt [paths...] [--check \| --write]` | Format `.loom` files canonically (parser-gated, comment-preserving, idempotent). |
| `loom clean [path]` | Remove generated build output (`dist/`). |
| `loom config <get\|set\|path> [key] [value]` | Inspect or update non-secret user configuration (`defaultRegistry`, `trustPolicy`). |

---

## Package & Registry Commands

| Command | Description |
| --- | --- |
| `loom search <query>` | Search published packages in the registry. |
| `loom info <package>` | Inspect package metadata, versions, publisher status, and advisories. |
| `loom add <package>[@range]` | Add dependency to `project.loom`, verify SHA-256 + Ed25519 signature, and update `project.lock`. |
| `loom remove <package>` | Remove dependency from `project.loom` and prune `project.lock`. |
| `loom install [--verify-lock]` | Resolve, verify, and extract dependencies into `.loom-cache/`. `--verify-lock` strictly enforces pinned versions and SHA-256 hashes. |
| `loom update` | Upgrade dependencies to the latest versions satisfying `project.loom` SemVer ranges. |
| `loom list` | List installed packages recorded in `project.lock`. |
| `loom outdated` | Compare locked versions against latest compatible and overall registry versions. |
| `loom audit` | Check installed packages for security advisories, yanked versions, and revoked signing keys. |
| `loom login --handle <h> --secret <s>` | Authenticate and store an opaque bearer token in `<LOOM_HOME>/credentials.json` (`0600`). |
| `loom logout` | Revoke the active session on the registry and delete the local token. |
| `loom whoami` | Display the currently authenticated publisher for the active registry. |
| `loom publish [--license MIT] [--key <fp>]` | Run `check` and `test`, pack a deterministic archive, sign with Ed25519, and publish. |
| `loom unpublish <pkg>@<ver> [--reason ...]` | Yank a published version so fresh installs skip it while preserving audit metadata. |
| `loom deprecate <pkg> [--message ...]` | Mark a package as deprecated. |
| `loom publisher <create\|keygen\|keys\|revoke-key>` | Create a publisher account and manage Ed25519 signing keys. |

---

## Project Manifest (`project.loom`)

```loom
project {
  id: "dev.local.helloworld",
  name: "hello-world",
  version: "0.1.0",
  description: "Standalone Loom application.",
  target: "script",
  entry: "src/main.loom",
  dependencies: {
    "@madselkie/money": "^1.0.0",
  },
}
```

Supported fields: `id`, `name`, `version`, `description`, `target` (`script` | `library` | `toolbox`), `entry`, `out_dir`, `license`, `dependencies`, `assets`, plus optional Toolbox UI metadata (`category`, `window`, `allow_origins`).

---

## Structured Diagnostics (`loom.diagnostics.v1`)

Passing `--json` to `check`, `build`, `run`, or `test` emits structured JSON suitable for editors and CI:

```json
{
  "schema": "loom.diagnostics.v1",
  "command": "check",
  "ok": false,
  "errorCount": 1,
  "warningCount": 0,
  "diagnostics": [
    {
      "code": "E301",
      "severity": "error",
      "message": "Type mismatch: expected Int, got Text.",
      "file": "src/main.loom",
      "line": 2,
      "col": 10,
      "endLine": 2,
      "endCol": 16
    }
  ]
}
```

### Exit Codes

* `0` — Success (or explicit `return 0` from `main() -> Int`)
* `1` — Compilation error, failed test, validation failure, or runtime `Err(...)`
* `130` — Interrupted by `SIGINT` (Ctrl+C)
* `0..255` — Propagated directly when `main() -> Int` returns an integer status code
