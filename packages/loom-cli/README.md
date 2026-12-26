# Loom (`@madselkie/loom`)

Loom is a general-purpose, statically typed, expression-oriented programming language with a built-in compiler, formatter, test runner, and cryptographically verified package manager.

This package provides the standalone `loom` command-line toolchain with **zero external runtime dependencies**.

## Requirements

* **Node.js ≥ 20.0.0 LTS** (macOS, Windows, or Linux)

## Install

```bash
npm install -g @madselkie/loom
loom --version
```

Or run without global installation:

```bash
npx @madselkie/loom --version
```

## Quick Start

```bash
loom new hello-world
cd hello-world
loom check
loom test
loom run
```

## Commands

* **Project**: `new`, `init`, `check`, `build`, `run`, `test`, `fmt`, `clean`
* **Packages**: `search`, `info`, `add`, `remove`, `install`, `update`, `list`, `outdated`, `audit`
* **Publishing**: `login`, `logout`, `whoami`, `publish`, `unpublish`, `deprecate`, `publisher`
* **Config**: `config get`, `config set`, `config path`

## Official Registry

* Website: https://tlbox.app/registry
* API: https://tlbox.app/api/loom-registry

## Documentation

See the full public Loom developer documentation in `docs/loom/` on GitHub.
