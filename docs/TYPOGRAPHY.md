# Toolbox Typography Specification & Evaluation

## 1. Objective
Establish an editorial, technically precise typographic foundation across the Toolbox desktop shell, system applications, Developer Studio, Assistant, and sandboxed apps — warm and highly legible in spirit without borrowing proprietary third-party typefaces.

## 2. Typeface Comparison

| Attribute | Geist Sans (`@fontsource-variable/geist`) | Manrope (`@fontsource-variable/manrope`) |
| --- | --- | --- |
| **Classification** | Contemporary neo-grotesque designed for developer & editorial interfaces | Modern open-counter geometric sans with humanist strokes |
| **Lowercase letterforms** | Clean vertical terminals, generous x-height, distinct single-story `a`/`g` clarity at `11px–13px` | Slightly wider bowls and softer curves; approachable in prose paragraphs |
| **Uppercase proportions** | Controlled cap-to-x-height ratio that pairs naturally with `11px` small caps & labels | Slightly broader proportions; commands strong display hierarchy |
| **Numerals** | Native tabular figures (`tnum`) and clean `0` / `1` distinction for clocks, meters, and tables | Clean geometric figures; slightly rounder `3` / `6` / `9` |
| **Punctuation** | Sharp, compact quotes, brackets, braces, and hyphens suited for dense menus & code adjacency | Gentle geometric punctuation suited for marketing/long-form reading |
| **Character spacing** | Balanced default metrics; `-0.006em` body / `-0.022em` display holds tight rhythm | Benefits from slight negative tracking (`-0.01em`) at display sizes |
| **Small UI legibility (`11–12px`)** | Superior stem weight consistency across menu items, badges, and inspector labels | Very legible, though wider advance width takes ~5% more horizontal space |
| **Long-form reading (`14–16px`)** | Crisp, unhurried, low fatigue in Assistant threads and documentation | Warm, editorial tone in Markdown previews and documentation |
| **Technical interfaces** | Pairs seamlessly with **JetBrains Mono** in terminals, File Manager metadata, and IDE chrome | Good contrast against monospace, slightly softer overall feel |

## 3. Selection Rationale

- **Default UI Sans — Geist Sans (`@fontsource-variable/geist`, `'Geist Variable'`)**: Chosen as the default `--tb-font-sans` for Toolbox because it delivers maximum clarity at dense shell sizes (`11.5px` menu bar, `12px` inspector metadata, `13px` UI controls) while staying calm and editorial at reading weights (`400–600`).
- **Editorial Alternate — Manrope (`@fontsource-variable/manrope`, `'Manrope Variable'`)**: Available as a first-class user preference in **Settings → Typography** and **Quick Settings** (`data-typography="manrope"`) for users who prefer softer geometric-humanist prose.
- **Native System Stack (`system`)**: Zero-overhead OS UI font option (`data-typography="system"`).
- **Monospace — JetBrains Mono (`@fontsource-variable/jetbrains-mono`, `'JetBrains Mono Variable'`)**: Used across Terminal, Code Editor, System Monitor IDs, Diff/JSON views, and keyboard shortcut badges (`kbd`). Distinguishes `0`/`O` and `1`/`l`/`I` cleanly at small sizes.

## 4. Type Scale & Tokens

| Token | Value | Role |
| --- | --- | --- |
| `--tb-text-xs` | `11px` | Section labels, status bars, shortcut caps |
| `--tb-text-sm` | `12px` | Top bar, menus, tables, inspector rows |
| `--tb-text-base` | `13px` | Primary body copy and form inputs |
| `--tb-text-md` | `14px` | Launcher search, dialog headings |
| `--tb-text-lg` | `16px` | Section headings |
| `--tb-text-xl` | `20px` | Page headers |
| `--tb-text-display` | `24px` | Editorial specimen and display readouts |
| `--tb-tracking-tight` | `-0.022em` | Display & window headings |
| `--tb-tracking-normal` | `-0.006em` | Default UI text |
| `--tb-tracking-wide` | `0.04em` | Uppercase section micro-labels |

Tabular numerals (`font-variant-numeric: tabular-nums`) are enforced on `<time>` elements and `.tb-num` readouts so clocks, byte counters, and live monitors never jitter horizontally.

## 5. Font Licensing

All bundled fonts are locally served via Fontsource packages (no external font CDN dependency; works offline) under permissive open licenses:

| Package | License |
| --- | --- |
| `@fontsource-variable/geist` | SIL Open Font License 1.1 (OFL-1.1) |
| `@fontsource-variable/manrope` | SIL Open Font License 1.1 (OFL-1.1) |
| `@fontsource-variable/jetbrains-mono` | SIL Open Font License 1.1 (OFL-1.1) |
