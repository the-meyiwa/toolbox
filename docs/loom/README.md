# Loom Developer Documentation

**Loom** is a general-purpose, statically typed, expression-oriented programming language designed to make software development feel natural: minimal project configuration, explicit error handling, a batteries-included standard library, and one cohesive command-line toolchain.

> You do **not** need Toolbox or the Toolbox repository to install, write, test, build, run, or publish Loom software. Toolbox is an optional compilation target, not a requirement of the language.

---

## What Loom Solves

Conventional JavaScript and TypeScript workflows often force developers to assemble a compiler, bundler, formatter, linter, test runner, and package manager before writing their first line of code. Loom provides all of these in one standalone CLI (`loom`):

* **One manifest**: `project.loom`
* **One lockfile**: `project.lock` (deterministic, SHA-256 + Ed25519 verified)
* **One compiler**: static type inference, exhaustive `match`, explicit `Int`/`Float`, read-only collections by default
* **One formatter & test runner**: `loom fmt` and `loom test`
* **One batteries-included standard library**: 13 `std/*` modules with zero third-party installs required for everyday tasks

---

## Documentation Index

| Section | Guide | What You Will Learn |
| --- | --- | --- |
| **Getting Started** | [Installation](./INSTALLATION.md) | Install `loom` on macOS, Windows, or Linux (Node.js ≥ 20 LTS) and verify your setup |
| **Getting Started** | [Your First Program](./FIRST_PROGRAM.md) | Go from install to running, testing, and building your first Loom app in 5 minutes |
| **Language** | [Language & Standard Library Guide](./LANGUAGE_GUIDE.md) | Types, variables, functions, pattern matching, `Result`/`Option`, modules, concurrency, and `std/*` |
| **Tooling** | [CLI & Tooling Reference](./TOOLING.md) | Every `loom` command, `project.loom`, formatter, test runner, and `loom.diagnostics.v1` JSON output |
| **Packages** | [Packages & Registry](./PACKAGES.md) | Installing packages, SemVer, `project.lock`, Ed25519 signing, and publishing to the Loom Registry |
| **Targets** | [Build Targets & Execution](./TARGETS.md) | Portable ES2022 JS (`script`, `library`), optional Toolbox `.tbapp` target, and planned future targets |

---

## Official Links

* **Loom Package Registry Website**: https://tlbox.app/registry
* **Loom Package Registry API**: https://tlbox.app/api/loom-registry
* **Current Standalone CLI Package**: `@madselkie/loom` (`v0.7.0`, zero runtime dependencies)
