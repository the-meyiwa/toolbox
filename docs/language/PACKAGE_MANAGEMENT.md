# Package Management & Lockfiles (`project.lock`)

> **Implementation:** [packages.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-cli/packages.ts) and [host.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-cli/host.ts).

## 1. Dependency Model

Dependencies are declared concisely in `project.loom`:

```loom
project {
  id: "dev.local.invoice",
  name: "invoice-app",
  version: "0.1.0",
  description: "Consumes local and versioned libraries.",
  dependencies: {
    money: "path:../money-lib",
    calc: "1.0.0",
  },
}
```

And imported directly via `use`:

```loom
use money as money
use calc as calc
```

`NodeSourceHost` maps resolved packages under isolated `@pkg/<name>/...` roots inside `ModuleGraph`, enforcing package boundaries and full cross-package typechecking.

---

## 2. Registry-Neutral Interface

```typescript
export interface PackageRegistry {
  resolve(name: string, version: string): ResolvedRegistryPackage | null;
}
```

* **Phase 3**: `LocalFsRegistry` resolves `<registryRoot>/<name>/<version>/project.loom` (usable offline and in CI via `--registry <dir>`).
* **Phase 5 (Future)**: Remote HTTPS registries implement the identical `PackageRegistry` contract backed by content-addressed archives and publisher signatures without changing `project.loom` or `project.lock`.

---

## 3. Deterministic Lockfile (`project.lock`)

`loom build` writes a sorted, byte-deterministic `loom.lock.v1` file:

```json
{
  "schema": "loom.lock.v1",
  "packages": [
    {
      "name": "calc",
      "version": "1.0.0",
      "source": "registry:local/calc@1.0.0",
      "entry": "src/lib.loom",
      "integrity": "sha256-<64-hex-chars>",
      "dependencies": {}
    }
  ]
}
```

Pass `--verify-lock` to `loom check`, `loom build`, `loom run`, or `loom test` to reject any tampered or modified dependency (`E604`).

---

## 4. Package Security Invariants

1. **Zero Install Scripts**: Packages are pure `.loom` source trees; dependency resolution never executes arbitrary code.
2. **SHA-256 Content Integrity**: Digests cover every sorted `.loom` file and relative path inside the package directory.
3. **Traversal & Symlink Guards**: Rejects `..` escapes and symbolic links inside package trees (`E603`/`E604`).
4. **Cycle & Size Guards**: Rejects circular package graphs with full traces (`E602`), enforces a `2 MiB` size cap and `256`-file cap per package.
5. **No Permission Smuggling**: Package resolution grants **zero** Toolbox permissions. Any `toolbox/*` call inside a dependency package is inferred through `ModuleGraph` and audited against the consuming app's `deny_permissions` (`E409`) and `allow_origins` (`E401`/`E408`).
