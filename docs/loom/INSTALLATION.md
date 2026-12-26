# Installing Loom

The standalone `loom` CLI is distributed as a **zero-dependency ES module bundle** that runs on **Node.js ≥ 20.0.0 LTS** across macOS, Windows, and Linux.

> **Runtime note:** `loom` requires Node.js 20 LTS or newer (tested on Node.js 20 LTS and 22 LTS). It is not a native ahead-of-time binary — it is a single self-contained JavaScript module with zero external npm runtime dependencies.

---

## Prerequisites

Verify Node.js 20+ is installed:

```bash
node --version
# Expected: v20.x.x or newer (e.g. v22.x.x)
```

If you need Node.js, install an LTS release from [nodejs.org](https://nodejs.org/) or your OS package manager (`brew install node@22`, `winget install OpenJS.NodeJS.LTS`, or your Linux distribution's Node 20/22 package).

---

## Primary Installation (macOS, Windows, Linux)

### Option 1: Install Globally via npm

```bash
npm install -g @madselkie/loom
loom --version
```

Or run without installing globally:

```bash
npx @madselkie/loom --version
```

### Option 2: Direct Release Tarball (Verified via SHA-256)

Every `loom-v*` GitHub Release attaches `madselkie-loom-<version>.tgz`, standalone `loom.mjs`, and `SHA256SUMS.txt`:

#### macOS / Linux

```bash
curl -LO https://github.com/the-meyiwa/toolbox/releases/download/loom-v0.7.0/madselkie-loom-0.7.0.tgz
curl -LO https://github.com/the-meyiwa/toolbox/releases/download/loom-v0.7.0/SHA256SUMS.txt
shasum -a 256 -c SHA256SUMS.txt --ignore-missing
npm install -g ./madselkie-loom-0.7.0.tgz
loom --version
```

#### Windows (PowerShell)

```powershell
Invoke-WebRequest -Uri "https://github.com/the-meyiwa/toolbox/releases/download/loom-v0.7.0/madselkie-loom-0.7.0.tgz" -OutFile "madselkie-loom-0.7.0.tgz"
Invoke-WebRequest -Uri "https://github.com/the-meyiwa/toolbox/releases/download/loom-v0.7.0/SHA256SUMS.txt" -OutFile "SHA256SUMS.txt"
Get-FileHash .\madselkie-loom-0.7.0.tgz -Algorithm SHA256
# Compare the hash against SHA256SUMS.txt, then install:
npm install -g .\madselkie-loom-0.7.0.tgz
loom --version
```

### Option 3: OS Package Manager Templates

Maintainer-ready templates are provided under `distribution/` for tap/bucket distribution:

* **macOS (Homebrew)**: `distribution/homebrew/loom.rb` (depends on `node@22`)
* **Windows (Scoop)**: `distribution/scoop/loom.json` (depends on `nodejs-lts`)

---

## User Configuration Directory

Loom stores user-level configuration, credentials, Ed25519 signing keys, and caches separately from your projects:

| OS | Default Location | Override |
| --- | --- | --- |
| macOS | `~/.loom` | `LOOM_HOME=/custom/path` |
| Linux | `~/.loom` (or `$XDG_CONFIG_HOME/loom` if `~/.loom` does not exist) | `LOOM_HOME=/custom/path` |
| Windows | `%USERPROFILE%\.loom` (or `%APPDATA%\loom` if `.loom` does not exist) | `LOOM_HOME=C:\custom\path` |

Inside the configuration directory:

* `config.json` — Non-secret settings (default registry URL, trust policy)
* `credentials.json` — Registry session tokens (POSIX mode `0600`)
* `keys/<publisher>/` — Local Ed25519 private signing keys (POSIX mode `0700` dir, `0600` files)
* `cache/` — Cached downloaded archives

Inspect your active paths and default registry without revealing secrets:

```bash
loom config get
```

---

## Uninstalling Loom

```bash
npm uninstall -g @madselkie/loom
```

To also remove local Loom config, cached packages, and credentials (back up any Ed25519 signing keys in `keys/` first if you publish packages):

```bash
rm -rf "$(loom config path)"
```
