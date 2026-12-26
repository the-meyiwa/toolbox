# Loom Packages & Registry

Loom ships with a registry-neutral package manager backed by deterministic archives, SemVer 2.0.0 resolution, SHA-256 content integrity, and Ed25519 publisher signatures.

* **Official Registry Website**: https://tlbox.app/registry
* **Official Registry API (default)**: https://tlbox.app/api/loom-registry

You can also use local filesystem registries (`--registry ./my-registry`), local path dependencies (`"my-lib": "path:../my-lib"`), or private HTTPS registries (`loom config set defaultRegistry https://...` or `LOOM_REGISTRY_URL`).

---

## 1. Discovering & Installing Packages

```bash
loom search json
loom info @madselkie/money
loom add @madselkie/money@^1.0.0
loom list
loom audit
```

When you run `loom add` or `loom install`:

1. Loom resolves the highest non-yanked version satisfying your SemVer constraint (`^`, `~`, `>=`, exact, etc.).
2. Downloads the deterministic `loom.archive.v1` payload.
3. Verifies the **SHA-256 integrity hash** and rejects path traversal, symlinks, control characters, Unicode bidi overrides, or oversized archives.
4. Verifies the **Ed25519 publisher signature** against the publisher's non-revoked public key (`E606` on invalid signature or revoked key under the default `strict` trust policy).
5. Records exact version, SHA-256 hash, publisher handle, key fingerprint, and signature in `project.lock`.

### Reproducible CI Installs

```bash
loom install --verify-lock
```

`--verify-lock` strictly reproduces the pinned versions and SHA-256 integrity digests recorded in `project.lock` and refuses silent upgrades or integrity drift (`E604`).

---

## 2. Publishing Packages

### Step 1: Create a Publisher Account & Sign In

```bash
loom publisher create my-handle --name "Your Name" --secret "<strong-secret>"
loom login --handle my-handle --secret "<strong-secret>"
loom whoami
```

### Step 2: Generate & Register an Ed25519 Signing Key

```bash
loom publisher keygen --label laptop-2026
loom publisher keys
```

* The public key (SPKI) is registered on the registry.
* The private key (PKCS#8) stays **strictly local** in `<LOOM_HOME>/keys/<handle>/` with `0600` permissions and is **never** uploaded, logged, or packed into archives.

### Step 3: Publish a Signed Package

```bash
loom new my-lib --template library
cd my-lib
# Set name: "@my-handle/my-lib" and version: "1.0.0" in project.loom
loom publish --license MIT
```

`loom publish` automatically runs `loom check`, runs `loom test`, packs a deterministic archive (excluding `.git`, `.env*`, `dist`, `.loom-cache`, `*.key`, `*.pem`), signs the publication digest with your local Ed25519 private key, and uploads it to the registry.

### Immutability, Yanking & Deprecation

* Published versions are **immutable**: attempting to overwrite an existing `name@version` fails (`409 VERSION_IMMUTABLE`). Always publish a new SemVer version.
* To stop new installs from choosing a broken release without breaking historical lockfiles:
  ```bash
  loom unpublish @my-handle/my-lib@1.0.0 --reason "Use 1.0.1"
  ```
* To mark an entire package as deprecated:
  ```bash
  loom deprecate @my-handle/my-lib --message "Replaced by @my-handle/my-lib-v2"
  ```
* To revoke a compromised signing key:
  ```bash
  loom publisher revoke-key <fingerprint> --reason "Device lost"
  ```

---

## 3. Security Model

* **Integrity vs. Publisher Authenticity**: SHA-256 proves an archive matches its recorded digest; Ed25519 proves the publication was signed by a specific registered key owned by that publisher; the registry's `Verified Publisher` badge reflects publisher verification status. Loom keeps these three signals distinct.
* **No Post-Install Scripts**: Loom archives contain source files and metadata only — installing a package never executes arbitrary shell scripts.
* **Offline Safety**: Local `loom check`, `loom build`, `loom test`, and `loom run` use already-extracted `.loom-cache/` and local path dependencies with zero unnecessary network traffic.
