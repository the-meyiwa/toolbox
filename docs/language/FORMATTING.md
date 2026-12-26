# Canonical Formatting (`loom fmt`)

> **Implementation:** [formatter.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-cli/formatter.ts)

Loom provides one zero-configuration canonical formatter so teams never debate style rules or maintain linter/formatter config files.

## Architecture

1. **Parser-Gated Safety**: `formatLoomSource()` parses the file with `lang-core`'s real `parse()` before touching a byte. If syntax errors exist, formatting aborts and leaves the original file untouched.
2. **Token & Comment Fidelity**: Uses `lex()` tokens merged with exact string/interpolation-aware comment extraction (`//` and nested `/* */`), preserving every comment and `${expr}` interpolation accurately.
3. **Post-Format Verification**: Re-parses the formatted output before returning `ok: true` to guarantee syntax preservation.

## Canonical Rules
* **Indentation**: 2 spaces per block/collection/call nesting level; leading closers (`}`, `]`, `)`) dedent cleanly.
* **Blank Lines**: Preserves single blank lines between logical sections; collapses consecutive blank lines to 1.
* **Spacing**:
  * Single spaces around binary operators (`+`, `-`, `*`, `/`, `%`, `==`, `!=`, `<`, `>`, `<=`, `>=`, `&&`, `||`, `??`, `=`, `->`, `=>`).
  * Tight unary `!x`, `-x`, postfix `expr?`, member access `a.b`, function calls `f(a, b)`, `use std/text` paths, and generic brackets `List<Int>`.
  * Canonical map literals `#{ "a": 1, "b": 2 }` and colon/comma spacing (`a: Int, b: Text`).
* **Line Endings**: Normalized LF (`\n`) with a single trailing newline.
* **Idempotence**: `formatLoomSource(formatLoomSource(src)) === formatLoomSource(src)` is verified by automated tests.

## Usage
```bash
loom fmt --check            # CI check: exit 1 if any file differs
loom fmt --write            # Format all .loom files in project
loom fmt --write src/a.loom # Format a single file
```
