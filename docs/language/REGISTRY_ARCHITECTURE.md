# Loom Package Registry Architecture & Trust Model (Phase 5)

## 1. Architectural Audit Summary

Inspection of the existing Loom & Toolbox codebase established the following grounded baseline:

* **`packages/lang-cli/packages.ts`**: Already defines `PackageRegistry`, `LocalFsRegistry`, `LoomLockfile` (`loom.lock.v1`), SHA-256 directory integrity (`computePackageDirectoryIntegrity`), traversal/symlink rejection, size/file caps (`2 MiB`, `256` files), and transitive local dependency resolution (`resolveProjectDependencies`).
* **`packages/lang-cli/host.ts`**: `NodeSourceHost` maps `@pkg/<name>/...` roots and enforces strict package-boundary confinement. Extending it to recognize scoped `@scope/name` package names requires zero changes to `packages/lang-core/`.
* **`packages/lang-core/`**: Completely registry-independent. `parseUse()` already parses quoted scoped paths (`use "@madselkie/collections" as cols`) cleanly, and `SourceHost` abstracts all module loading.
* **Toolbox Cloud Infrastructure**:
  * **Cloudflare Workers (`worker/index.js`, `wrangler.jsonc`)**: Edge API routing with bound R2 bucket `FILES` (`toolbox-files`).
  * **Supabase PostgreSQL (`supabase/*.sql`)**: Relational metadata store with Row-Level Security policies.
  * **Toolbox Client (`src/shell/ToolboxApp.tsx`, `src/apps/developer-studio/`)**: Vite + React 19 SPA with native CodeMirror 6 Loom IDE (`LoomWorkspacePanel.tsx`).

---

## 2. Package & Layer Boundaries

```mermaid
flowchart TB
  subgraph Compiler["Compiler Core (Registry-Independent)"]
    Core["packages/lang-core"]
    Stdlib["packages/lang-stdlib"]
    Codegen["packages/lang-codegen-js"]
    ToolboxTarget["packages/lang-target-toolbox"]
  end

  subgraph RegistryPkg["packages/lang-registry (Portable Node + Browser + Worker)"]
    Identity["identity.ts\nNaming, Scopes, Reserved Namespaces"]
    Semver["semver.ts\nSemVer 2.0.0 Parser & Ranges"]
    Archive["archive.ts\nDeterministic loom.archive.v1"]
    Crypto["crypto.ts\nEd25519 Keys, Signing, Verification"]
    Provider["provider.ts\nRegistryProvider & HttpRegistryProvider"]
    Server["server.ts\nVersioned /v1 Registry API + Rate Limits + Audit"]
  end

  subgraph Consumers["Toolchain & UI Consumers"]
    CLI["packages/lang-cli\nResolver, Lockfile, Auth, Publish, Audit"]
    Studio["src/apps/developer-studio\nLoomPackageManagerPanel"]
    Website["src/registry\nPublic Loom Registry UI (/registry)"]
    Edge["worker/loom-registry.js + supabase/loom-registry.sql"]
  end

  CLI --> RegistryPkg
  CLI --> Compiler
  Studio --> RegistryPkg
  Website --> RegistryPkg
  Edge --> RegistryPkg
```

### Non-Negotiable Isolation Invariants
1. `lang-core`, `lang-stdlib`, `lang-codegen-js`, and `lang-target-toolbox` NEVER import `lang-registry` or perform network I/O.
2. Local `path:` dependencies and `LocalFsRegistry` remain 100% functional offline without any remote registry configured.
3. No separate manifest format is introduced: `project.loom` remains the single authoritative manifest.
4. `project.lock` remains deterministic and backwards-compatible with existing `loom.lock.v1` files.

---

## 3. Package Identity & Naming Rules

* **Unscoped**: `^[a-z][a-z0-9-]{1,62}[a-z0-9]$` (no consecutive `--`, lowercase ASCII only).
* **Scoped**: `^@[a-z][a-z0-9-]{1,30}[a-z0-9]/[a-z][a-z0-9-]{1,62}[a-z0-9]$`.
* **Anti-Spoofing Protections**:
  * Strictly ASCII lowercase prevents Unicode homoglyph/confusable attacks and case-sensitivity collisions.
  * Reserved scopes & names (`std`, `toolbox`, `loom`, `core`, `system`, `admin`, `official`, `@std`, `@toolbox`, `@loom`, `@system`) cannot be claimed by third-party publishers.
  * Package identity (`name`) is immutable once registered; ownership transfers require explicit administrative action and are never silent.

---

## 4. Trust Model & Ed25519 Cryptographic Signing

### Explicit Separation of Guarantees
1. **Archive Integrity (SHA-256)**: Proves downloaded bytes match the deterministic `loom.archive.v1` digest recorded in the registry and `project.lock`.
2. **Publisher Authenticity (Ed25519)**: Proves a registered publisher holding the private key corresponding to `keyFingerprint` signed the canonical publication statement (`loom.sig.v1`):
   ```json
   {
     "schema": "loom.sig.v1",
     "package": "@madselkie/collections",
     "version": "1.2.0",
     "publisher": "madselkie",
     "keyFingerprint": "ed25519:<sha256-hex-of-spki-pubkey>",
     "integrity": "sha256-<hex>",
     "publishedAt": "2026-12-26T12:00:00.000Z",
     "dependencies": {}
   }
   ```
3. **Zero Install Scripts**: Loom packages contain only source files, docs, and static assets—never post-install hooks or arbitrary shell scripts. (This eliminates install-time code execution; it is **not** claimed as malware scanning of library logic.)
4. **Toolbox Permission Propagation**: Installing a dependency never grants elevated Toolbox permissions; `lang-target-toolbox` statically infers permissions across all dependency modules and enforces `deny_permissions` (`E409`) and `allow_origins` (`E408`).

### Key Storage & Lifecycle
* **Private Keys**: Generated locally via Web Crypto Ed25519 (`crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])`), stored ONLY locally (CLI: `~/.loom/keys/<fingerprint>.key.json` with `0600` permissions; never in project directories, Git, archives, lockfiles, or backend databases).
* **Public Keys**: Registered with the registry alongside SHA-256 SPKI fingerprint. Multiple active keys support zero-downtime key rotation; revoking a key marks `revoked_at` and blocks installation of packages whose active verification fails the revocation policy.
* **Trust Policies**:
  * `strict` (default for remote registries): Rejects missing signatures, invalid signatures, revoked keys, and publisher mismatches.
  * `allow-unsigned-local`: Permits unsigned local `path:` / `LocalFsRegistry` packages while still enforcing SHA-256 integrity and explicitly marking `verified: false` (never silently treating unsigned packages as verified).

---

## 5. Deterministic Archive Format (`loom.archive.v1`)

* Canonical JSON envelope with UTF-8/base64 file entries sorted strictly by POSIX relative path (`code-point` order).
* Excludes `.git`, `node_modules`, `dist`, `.env*`, `*.pem`, `*.key`, `.loom-cache`, `project.lock`, and editor swap files automatically.
* Enforces at both pack and extract time:
  * No absolute paths, no `..` traversal, no null bytes, no symlinks.
  * Max individual file size: `512 KiB`.
  * Max total extracted size: `2 MiB`.
  * Max file count: `256`.
* Identical source trees always produce byte-for-byte identical archives and identical `sha256-<hex>` digests.
