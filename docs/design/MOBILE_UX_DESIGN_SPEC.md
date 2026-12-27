# Toolbox Mobile UX — Product Design & Architecture Specification

**Status:** Approved with 5 Refinements — Staged Implementation Active (Stages 1 → 6)  
**Scope:** Native-feeling Mobile Product Experience (`MobileShell`) sharing Toolbox's single canonical runtime, services, and application ecosystem.  
**Related:** [FIRST_RUN_EXPERIENCE_DESIGN.md](./FIRST_RUN_EXPERIENCE_DESIGN.md) · [Architecture Rules](../../.agents/rules/architecture.md) · [UI/UX Rules](../../.agents/rules/user-interface.md)

---

## 0. Product Intent & Architectural Premise

Toolbox on mobile is **not** a desktop interface compressed onto a narrow screen. Today, `ToolboxApp.tsx` routes viewports `<= 768px` directly into `StandardShell.tsx` (a 2,458-line desktop-centric shell with desktop widgets, a 3-tab bar, and a search bar with no file attachment path).

This specification defines a dedicated, touch-first mobile presentation layer (**`MobileShell`**) designed around **immediate task intent** — while reusing 100% of Toolbox's existing single-source-of-truth runtime (`ToolboxKernel`, `AppRuntime`, `AppRegistry`, `MarketplaceService`, `InteropService`, `PermissionService`, `VfsService`, `AuthService`, and `Assistant`). Desktop (`DesktopShell` and desktop `StandardShell`) remains completely uncompromised, retaining multi-window management, Dock customisation, desktop widgets, and Developer Studio.

---

## 1. Mobile Home Screen Specification

### 1.1 Core Principle: Search & Action Is the Star
The Mobile Home screen has **one unmistakable primary focal point**: a centered, approachable **Search & Action Bar** with inline file attachment, accompanied beneath by **at most four small, subtle, single-line suggestion pills**.

- **No widgets on mobile.** All mobile Home widgets (`Clock`, `Files`, `Notes`, `Assistant`, `Calendar`, `Mind`, `Recent` widget cards) are removed completely from mobile (retained exclusively on desktop).
- **No shortcut grids, promo banners, hero illustrations, or decorative tile walls.** Generous whitespace is intentional; it makes the bar effortless to scan and comfortable to reach with one thumb.

### 1.2 Mobile Home Wireframes

#### State A — Idle Home (Default)
```text
┌─────────────────────────────────────────┐
│  Toolbox                       (o)      │  ← Quiet minimal top bar (brand mark + optional subtle sync/status dot)
│                                         │
│                                         │
│                                         │
│       ┌─────────────────────────┐       │
│       │ [📎] What would you     │ [→]   │  ← Primary Search & Action Bar (52px height, 22px radius)
│       │      like to do?        │       │    • Left: visible Attach button (44×44 touch target)
│       └─────────────────────────┘       │    • Right: subtle Submit button (activates on input/file)
│                                         │
│     (PDF) (Compress) (JSON) (Notes)     │  ← Max 4 subtle pills on ONE horizontal line (no wrapping)
│                                         │
│                                         │
│                                         │
│                                         │
├─────────────────────────────────────────┤
│   ⌂ Home   ⌕ Explore  ⊞ My Tools  ○ You │  ← 4-destination bottom navigation (+ safe-area inset)
└─────────────────────────────────────────┘
```

#### State B — Files Attached + Task Prompt
```text
┌─────────────────────────────────────────┐
│  Toolbox                                │
│                                         │
│       ┌─────────────────────────┐       │
│       │ [📄 report.pdf 1.2MB ×] │       │  ← Compact removable attachment chips inside/above input tray
│       │ [🖼 hero.png   4.1MB ×] │       │    (type-aware file icon, truncated name, size, clear ×)
│       ├─────────────────────────┤       │
│       │ [📎] Summarise and      │ [↑]   │  ← User types task OR taps a contextual pill below
│       │      compress image…    │       │
│       └─────────────────────────┘       │
│                                         │
│  (To PDF) (Summarise) (Compress) (Info) │  ← Contextual 4 pills adapt immediately to attached file type(s)
│                                         │
├─────────────────────────────────────────┤
│   ⌂ Home   ⌕ Explore  ⊞ My Tools  ○ You │
└─────────────────────────────────────────┘
```

#### State C — Active Typing / Search Overlay
```text
┌─────────────────────────────────────────┐
│  [←] [📎] compress                  [×] │  ← Bar glides cleanly to top; bottom nav hides while keyboard active
├─────────────────────────────────────────┤
│  TOOLS                                  │
│  ┌───────────────────────────────────┐  │
│  │ [icon] Image Compressor      Open │  │  ← Ranked installed tools first (44px+ row height)
│  │        Shrink PNG, JPG, WebP      │  │
│  ├───────────────────────────────────┤  │
│  │ [icon] File Compressor        Get │  │  ← Uninstalled Store match with direct 1-tap Get & Open
│  │        Create ZIP archives        │  │
│  └───────────────────────────────────┘  │
│                                         │
│  ASK TOOLBOX                            │
│  ┌───────────────────────────────────┐  │
│  │ [spark] "compress…"           Run │  │  ← Natural-language task handoff to Assistant
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
```

### 1.3 Search & Action Bar Specification
- **Placeholder copy:** `"What would you like to do?"`
- **Attachment control (`📎`):** Always visible inside the left side of the bar (`44×44px` hit target, crisp `18px` line paperclip SVG icon, `aria-label="Attach files"`). Never hidden behind a `+` submenu.
- **Dual-mode input:**
  - **Tool search:** Incremental ranked matching (`scoreCommandMatch` shared with desktop) across installed tools, built-in system apps, and mobile-eligible Store tools (`isLegacyToolListedInDirectory(..., { mobile: true })`).
  - **Natural-language task requests:** Submitting a sentence or file-plus-instruction routes through the deterministic **Task Router** (Section 4) — preferring direct local tools first and Assistant orchestration second.
- **Keyboard ergonomics:** Focusing the input smoothly transitions the bar to the top of the viewport (`transform` transition <= `220ms`, respects `reduceMotion`), reveals ranked live results, and hides the bottom nav while the virtual keyboard is open.

### 1.4 Up to Four Single-Line Suggestion Pills (Genuinely Secondary)
- **Strict maximum, never padded:** Display **at most 4 pills** on **one horizontal line** (`flex-wrap: nowrap`). Four is a **ceiling, not a quota** — if only 2 or 3 suggestions are genuinely relevant to the current context or attached file, show only those 2 or 3. Never pad empty slots with filler.
- **Visual restraint:** Small (`height: 30px`, `padding: 0 11px`, `font-size: 12px`, `border-radius: 999px`), crisp neutral surface (`var(--tb-surface-alt)` with `1px solid var(--tb-border)`), clear readable secondary text — visually subordinate to the `52px` search bar so they **never** compete as a second navigation bar.
- **Contextual behaviour:**
  - **When idle (no files attached):** Up to 4 useful action starters derived from the user's actual installed tools or onboarding focus (concise 1–2 word labels).
  - **When files are attached:** Automatically switch to only the relevant file actions (e.g., for a single PNG: `Compress`, `To PDF`, `Resize`, `Describe`; for a ZIP archive: only `Extract`, `Inspect` — 2 pills, not 4 padded ones).

---

## 2. Visual Hierarchy & Component Consistency Guide

All tokens reuse Toolbox's existing theme variables (`--tb-bg`, `--tb-surface`, `--tb-border`, `--tb-text`, `--tb-text-muted`, `--tb-accent`) and comply with `.agents/rules/user-interface.md` across **all themes (Light, Dark, and Translucent Glass)**.

### 2.1 Spacing Scale (4px Base Grid)
| Token | Value | Usage |
| --- | --- | --- |
| `--m-space-1` | `4px` | Micro gaps (icon-to-label in pills, chip internal spacing) |
| `--m-space-2` | `8px` | Compact gaps (between 4 suggestion pills, attachment chips) |
| `--m-space-3` | `12px` | Standard internal padding, list row gaps |
| `--m-space-4` | `16px` | Screen horizontal gutter (`padding-inline: 16px`), card padding |
| `--m-space-5` | `20px` | Section separation within a view |
| `--m-space-6` | `24px` | Major vertical rhythm (search bar to suggestions / header spacing) |
| `--m-space-8` | `32px` | Breathing room above bottom nav & empty states |

### 2.2 Controlled Typography Scale
Uses the user's configured Toolbox font stack (`Geist` / `Manrope` / native `-apple-system, BlinkMacSystemFont, "SF Pro Display"`):
| Role | Size / Line-Height | Weight | Usage |
| --- | --- | --- | --- |
| **Screen Title** | `22px / 28px` | `600` | Top title on Explore, My Tools, You |
| **Section Label** | `11px / 16px` | `600` (uppercase, `0.04em` tracking) | Quiet list section dividers (`RECENT`, `INSTALLED`, `ACCOUNT`) |
| **Search Input** | `16px / 22px` | `400` | Prevents iOS Safari auto-zoom (`>= 16px`) |
| **Item Title** | `15px / 20px` | `500` | Tool row title, file name, settings item |
| **Supporting Text** | `13px / 18px` | `400` | 1-line tool descriptions, metadata, error copy |
| **Pill / Nav Label** | `12px / 16px` (`nav: 11px`) | `500` | 4 Home suggestion pills, bottom nav labels, subtle badges |

### 2.3 Radii, Icons & Touch Targets
- **Corner Radii:** Search bar `22px` · Bottom sheets `20px` (top corners) · Cards/rows `14px` · File chips `10px` · Suggestion pills / filter pills / buttons `999px`.
- **Icon Sizing:** Bottom nav `20px` · Search bar actions (`Attach`, `Submit`, `Back`) `18px` · Pill/chip icons `14px` · Tool list icons `36×36px` rounded container (`10px` radius) with `20px` crisp SVG glyph. **Zero emojis anywhere in UI chrome.**
- **Touch Accessibility:** Every interactive control maintains at least **`44×44px`** touch hit area (even when the visual icon/pill is smaller, achieved via padding/pseudo-hit-box).
- **Visibility Over Glassmorphism (Contrast First):**
  - **Legibility always wins over blur or translucency**, especially outdoors in bright daylight.
  - **Light themes:** Crisp opaque surfaces (`--tb-surface` `#ffffff`, `--tb-surface-alt` `#f5f5f3`), unmistakable `1px` borders (`--tb-border` `#e4e4e1`), restrained elevation on the primary Search bar (`var(--tb-shadow-2)`), `>= 4.5:1` text contrast.
  - **Dark themes:** Deliberate surface stepping (`--tb-surface` `#101013` / `--tb-surface-elevated` `#17171c` clearly separated from `--tb-bg` `#0a0a0c`), visible `--tb-border-strong` (`#32323b`) boundaries, never washed-out transparent surfaces.
  - **Restrained Translucent Bar Only Where Safe:** Bottom nav and sticky tool headers use high-opacity surfaces (`>= 94%` surface mix) so text and icons remain crisp regardless of scrolling content underneath.
- **Visual Weight Budget:** Only **one** elevated primary element per screen (Search Bar on Home, primary CTA in a sheet). Secondary controls use quiet neutral tints or hairline outlines.

---

## 3. Screen-by-Screen Mobile Navigation & Interaction Specifications

### 3.1 Four-Destination Bottom Navigation
Fixed cleanly at the bottom with `padding-bottom: env(safe-area-inset-bottom)` and height `56px + safe-area-inset-bottom`:

| # | Destination | Icon (20px line SVG) | Primary Purpose |
| --- | --- | --- | --- |
| **1** | **Home** | Home outline | Task-first Search & Action Bar + file attachment + 4 contextual pills |
| **2** | **Explore** | Compass / Grid-plus | Discover & install mobile-ready Store tools and Developer Plugins |
| **3** | **My Tools** | App grid | Fast, quiet launcher & manager for installed tools |
| **4** | **You** | User circle | Account, Files (`/home/*`), Settings, Notifications, Storage & About |

**Navigation Rules:**
- **Active State:** Never color-only — combines filled/accented icon, `600` weight label, and a subtle active pill highlight behind the icon.
- **State Preservation:** Switching between the 4 tabs preserves scroll position and in-progress Explore search/filter state.
- **Tapping Active Tab:** Scrolls that tab smoothly to top (or clears active Home search overlay).
- **Keyboard & Full-Screen Tool Behaviour:** Bottom nav hides when the virtual keyboard is active or when a full-screen tool is open, keeping vertical space unobstructed.
- **No Horizontal Swipe Tab Hijacking:** Avoid fragile whole-page swipe-between-tabs gestures that conflict with iOS/Android edge back-swipes and horizontal tool canvases.

### 3.2 Screen Specifications

#### 1. Home (`MobileHomeView`)
- **Layout:** Vertically balanced viewport (`100svh - bottomNav`) with the Search & Action Bar centered slightly above geometric center (~42% from top) so it feels anchored and immediately accessible.
- **Empty / First-Time State:** Identical clean bar — never cluttered with fake dashboard stats or onboarding banners.
- **Interaction:** Type to search tools live; tap `📎` to attach 1–5 files; tap a suggestion pill to trigger or prefill a task; press Submit (`→`) to execute.

#### 2. Explore (`MobileExploreView`)
```text
┌─────────────────────────────────────────┐
│  Explore                                │
│  ┌───────────────────────────────────┐  │
│  │ ⌕ Search tools…                   │  │  ← Compact 44px filter input
│  └───────────────────────────────────┘  │
│  (All) (Write) (Files & PDF) (Images) → │  ← Outcome-oriented pills (plain language)
│                                         │
│  POPULAR FOR YOUR WORKSPACE             │  ← Quiet section using onboarding/mobile tools
│  ┌───────────────────────────────────┐  │
│  │ [icon] JSON Tools            [Get]│  │  ← Clean 60px rows (or Open if installed)
│  │        Format, validate & query   │  │
│  ├───────────────────────────────────┤  │
│  │ [icon] Color Palette        [Open]│  │
│  │        Generate accessible themes │  │
│  └───────────────────────────────────┘  │
│                                         │
│  More · Browse optional engines ›       │  ← Technical add-ons tucked deeper, not top-level jargon
├─────────────────────────────────────────┤
│   ⌂ Home   ⌕ Explore  ⊞ My Tools  ○ You │
└─────────────────────────────────────────┘
```
- **Outcome-oriented organisation:** Organises tools around what people want to accomplish (*All*, *Write & Notes*, *Images & Media*, *PDF & Files*, *Numbers & Finance*, *Code & Data*, *Music & Audio*, *Everyday*) rather than developer jargon. Optional modular engines (e.g. Chess/Music/Graphics engines) live under a quiet secondary link (*"Optional engines & add-ons"*) deeper in Explore — never as a top-level "Developer Plugins" tab that everyday users have to decode.
- Uses `runtime.marketplace.list()` filtered through `isLegacyToolListedInDirectory(id, { mobile: true, signedIn })` so desktop-only authoring suites (`Ledger`, `Podium`, `Video Editor`, `Architecture Editor`, etc.) are automatically hidden on phones.
- Tapping any tool opens a clean **Tool Detail Bottom Sheet** (description, category, trust tier badge, declared permissions in plain language, primary `Install` / `Open` / `Update` button).
- Installing runs through canonical `runtime.installPackage(...)` with inline progress spinner and non-intrusive `"<Tool> is ready · Open"` toast.

#### 3. My Tools (`MobileMyToolsView`)
```text
┌─────────────────────────────────────────┐
│  My Tools                      [⌕]      │  ← Quiet header + optional inline filter toggle
│                                         │
│  RECENT                                 │  ← Shown ONLY when recentAppIds.length > 0
│  ┌────────┐ ┌────────┐ ┌────────┐       │
│  │ [icon] │ │ [icon] │ │ [icon] │       │  ← Up to 4 compact recent tool chips
│  │ Notes  │ │ Calc   │ │ JSON   │       │
│  └────────┘ └────────┘ └────────┘       │
│                                         │
│  INSTALLED (12)                         │
│  ┌───────────────────────────────────┐  │
│  │ [icon] Assistant               •••│  │  ← Tap row to launch full-screen; ••• opens sheet
│  ├───────────────────────────────────┤  │    (Open / Permissions / Uninstall for non-system)
│  │ [icon] Calculator              •••│  │
│  ├───────────────────────────────────┤  │
│  │ [icon] Notes                   •••│  │
│  └───────────────────────────────────┘  │
├─────────────────────────────────────────┤
│   ⌂ Home   ⌕ Explore  ⊞ My Tools  ○ You │
└─────────────────────────────────────────┘
```
- **No fake items:** If the user skipped onboarding tool installation, `My Tools` shows their built-in System apps cleanly alongside a quiet link `"Browse more tools in Explore"`.
- **Action Sheet (`•••`):** Open, Manage Permissions (writes directly to `runtime.permissions`), Update (if available, showing permission-diff impact), or Uninstall (respects Phase 1 dependent-app protection & Batch 2A system protection).

#### 4. You (`MobileYouView`)
```text
┌─────────────────────────────────────────┐
│  You                                    │
│                                         │
│  ┌───────────────────────────────────┐  │
│  │ (ME) Meyiwa Edun                  │  │  ← Account card (AuthService): Signed-in profile
│  │      Sync active · Sign out       │  │    OR clean "Sign in" / "Using locally" prompt
│  └───────────────────────────────────┘  │
│                                         │
│  WORKSPACE                              │
│  ┌───────────────────────────────────┐  │
│  │ [📁] Files                       ›│  │  ← Opens full-screen File Manager (/home/*)
│  ├───────────────────────────────────┤  │
│  │ [🔔] Notifications         (2)   ›│  │  ← Opens notification history sheet
│  ├───────────────────────────────────┤  │
│  │ [⚙]  Settings                    ›│  │  ← Opens full-screen Settings (theme, privacy, storage)
│  └───────────────────────────────────┘  │
│                                         │
│  TOOLS & SYSTEM                         │
│  ┌───────────────────────────────────┐  │
│  │ [✦]  Personalise Tools           ›│  │  ← Re-runs First-Run tool picker anytime
│  ├───────────────────────────────────┤  │
│  │ [💾] Storage & Backups           ›│  │  ← StorageHealthService readout + snapshot backup
│  ├───────────────────────────────────┤  │
│  │ [ℹ]  About Toolbox               ›│  │  ← About & Install as Web App
│  └───────────────────────────────────┘  │
├─────────────────────────────────────────┤
│   ⌂ Home   ⌕ Explore  ⊞ My Tools  ○ You │
└─────────────────────────────────────────┘
```
- **Cleanly absorbs Files, Account, Notifications, and Settings** without bloating bottom navigation past 4 items.

#### 5. Full-Screen Mobile Tool Host (`MobileToolHost`)
- Launching any app (from Home search, attachment routing, Explore, My Tools, or You → Files/Settings) opens it **full-screen** above the bottom nav.
- Minimal `48px` top bar: `← Back` (returns cleanly to the originating tab, preserving tab state), centered truncated tool name, and `•••` overflow button (Permissions / Reset / Close).
- Renders through the exact existing `AppWindowHost` / `StoreToolSurface` pipeline — zero duplicate runtime!

---

## 4. File Attachment & Task-Routing Behaviour

### 4.1 Attachment Capabilities & Evidence-Based Runtime Limits
- **Entry point:** Inline `📎` button inside the Mobile Home Search & Action Bar (`<input type="file" multiple>`).
- **Multiple files:** Up to **`MAX_ATTACHMENTS = 5`** files attached simultaneously (matching `AssistantApp.tsx`), enabling multi-file tasks like `"merge these 3 PDFs"` or `"compare these two documents"`.
- **Limits derived directly from actual runtime bounds (no arbitrary invented caps):**
  - **Local-tool processing:** Checked dynamically against remaining local workspace VFS quota (`DEFAULT_QUOTA_BYTES = 128 MiB` in `src/kernel/vfs/vfs-service.ts`) and per-tool capability — if a file exceeds available workspace storage, explain clearly how much space is free rather than imposing a rigid artificial limit.
  - **External AI processing:** Enforces the exact canonical constants exported from `src/runtime/assistant/conversation-store.ts`:
    - **`MAX_IMAGE_ATTACHMENT_BYTES = 10 MiB`** for images.
    - **`MAX_TEXT_ATTACHMENT_BYTES = 2 MiB`** for text/document/spreadsheet attachments.
    - When a file exceeds external AI limits (or is an unsupported binary like a large video), prefer a local tool route or explain the exact size limit in plain language.
- **Supported file categories (using Toolbox's type-aware file icon system):**
  - **Images:** `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`
  - **PDF:** `.pdf`
  - **Documents & Text:** `.docx`, `.odt`, `.rtf`, `.md`, `.txt`, `.html`
  - **Spreadsheets & Data:** `.xlsx`, `.xls`, `.csv`, `.tsv`, `.json`, `.xml`, `.yaml`
  - **Audio / Video:** `.mp3`, `.wav`, `.m4a`, `.ogg`, `.mp4`, `.webm`
  - **Archives:** `.zip`, `.tar`, `.gz`

### 4.2 Attachment State Machine
Every attached file transitions through explicit, accessible states:
1. **`reading`** — Reads locally via `FileReader` / `file.arrayBuffer()`, stages into workspace VFS (`/tmp/mobile-attach/<id>/<filename>`), shows subtle inline progress indicator and `Cancel` (`×`).
2. **`ready`** — Displays type-aware file icon + filename + formatted size (`1.4 MB`) + remove button (`×`). Triggers contextual update of the 4 Home suggestion pills.
3. **`processing` / `uploading`** — Determinate progress bar during local handoff or consented external AI transfer, with an always-available **`Cancel`** button backed by `AbortController` (tracked in `kernel.activity`).
4. **`error`** — Plain-language, actionable inline message (e.g., *"This file is larger than 25 MB and couldn't be attached."* or *"This file type isn't supported for PDF conversion."*) — never raw exceptions, MIME dumps, or stack traces.

### 4.3 Local-First Deterministic Task-Routing Pipeline
When the user submits `[attachments + optional prompt]`, the shared **`TaskRouter`** evaluates in strict priority order:

1. **Tier 1 — Direct Local Tool Execution (Zero External Network Traffic):**
   - Matches `(file types + verb/intent)` against canonical local tools via `InteropService` & `LEGACY_TOOL_DEFINITIONS`:
     - Image + `"compress"` / `"shrink"` / `"smaller"` → **Image Compressor** (local)
     - Image + `"resize"` / `"crop"` / `"convert"` → **Image Resizer** / **Image Cropper** / **Image Converter** (local)
     - Image(s) or Doc + `"to pdf"` / `"convert to pdf"` → **Image to PDF** / **Scribe** (local)
     - Multiple PDFs + `"merge"` / `"combine"` → **PDF Merge** (local); Single PDF + `"split"` / `"crop"` / `"ocr"` / `"protect"` → **PDF Split** / **PDF Crop** / **PDF OCR** / **PDF Protect** (local)
     - `.csv` / `.json` / `.xml` + `"format"` / `"convert"` / `"validate"` → **CSV Tools** / **JSON Tools** / **XML Tools** (local)
     - `.zip` / `.tar` + `"extract"` / `"unzip"` → **File Decompressor** (local)
     - **If the matching local Store tool is not yet installed:** Offers an instant 1-tap inline action (`"Install & open Image Compressor"`) that installs via `runtime.installPackage(..., { installSource: 'store-builtin' })` and immediately opens it with the staged file(s)!
2. **Tier 2 — Hybrid Local-Extract → Assistant Task (External AI with Explicit Consent):**
   - Triggered for open-ended reasoning tasks that cannot be solved deterministically locally: `"summarise this document"`, `"extract key clauses"`, `"analyse spending trends in this spreadsheet"`, `"draft a reply from this PDF"`.
   - **Mandatory External Processing Consent Sheet (Privacy Gate):**
     - Before any attached file or extracted text is transmitted to an external AI service, a clear bottom sheet appears:
       - **Title:** `"Send file to Assistant?"`
       - **Body:** Lists exact attached filename(s) and size(s), explains in plain language that the file content will be sent to an external AI service to complete the request, and notes that local tools are used whenever possible.
       - **Actions:** **`Send & continue`** (primary), **`Allow for this session`** (subtle toggle), **`Cancel`** (secondary — keeps files strictly on-device).
     - Cancellation aborts immediately with zero bytes transmitted.
     - Upon consent, hands the staged VFS paths + user prompt to `com.toolbox.assistant` (`launchApp('com.toolbox.assistant', { initialPrompt, attachmentPaths, externalConsentGranted: true })`), opening Assistant full-screen.

---

## 5. Preloading & Performance Strategy

Built as a thin, cancellable **`PreloadScheduler`** (`src/runtime/preload-scheduler.ts`) wrapping Toolbox's **existing** Vite lazy chunks (`preloadLegacyTool` in `legacy-tool-registry.tsx` and `getNativeAppLoader` in `system-manifests.ts`) — zero duplicate asset loaders.

### 5.1 Five-Tier Loading Policy
| Tier | Trigger | What Loads | Budget / Guardrail |
| --- | --- | --- | --- |
| **Tier 0 — Immediate** | App boot | `MobileShell`, 4-tab nav, Search & Action bar, critical CSS tokens, `AppRegistry` & `MarketplaceService` metadata only | Zero tool JS bundles; keeps initial mobile entry fast and within `perf:check` budgets |
| **Tier 1 — Intelligent Idle Warmup** | `requestIdleCallback` (~1.2s after Home interactive) | Search index warm-up + **at most 2** *frequently used* lightweight installed tools (requires `>= 2` prior opens — **never blindly preloads a tool just because it was opened once**!) | Max 1 concurrent fetch; strictly disabled when user turns off `Predictive preloading`, `saveData` is on, network is slow, or `deviceMemory <= 2` |
| **Tier 2 — Predictive Intent** | Touch-start on Explore/My Tools tab, OR top Search result (`score >= 680`) after 150ms debounce | Prefetches the single target screen chunk or top matching lightweight tool chunk | Cancelled immediately via `AbortController` / generation token if user changes query or switches tabs |
| **Tier 3 — Explicit On-Demand Only** | User explicitly taps Open | **Heavy tools & libraries are NEVER speculatively preloaded:** `exceljs`, `maplibre-gl`, `qpdf-wasm` / PDF suite, `three.js` / `3d-lab`, `onnxruntime`, `CodeMirror`, `video-editor`, `db` | Keeps mobile bandwidth and RAM strictly bounded |
| **Tier 4 — Eviction / Backpressure** | Memory pressure / tab navigation | Only **1 active full-screen tool instance** kept mounted on mobile (closing/suspending prior tool cleanly on `Back` unless `backgroundKeepAlive`), preventing multi-iframe RAM bloat | Respects `AppRuntime` lifecycle (`before-close` + `dispose()`) |

### 5.2 Network & Device-Constrained Awareness
Before scheduling any Tier 1 or Tier 2 prefetch, `PreloadScheduler` checks:
- `navigator.connection?.saveData === true` → **disable all speculative preloading** (Tier 0 + explicit Tier 3 only).
- `navigator.connection?.effectiveType` in `['slow-2g', '2g', '3g']` → **disable Tier 1 idle warmup**; allow only single-target Tier 2 on deliberate user tap.
- `navigator.deviceMemory && navigator.deviceMemory <= 2` → disable Tier 1 idle warmup and aggressively suspend background state.
- **User autonomy:** Expose a clean `Predictive preloading` preference (stored in `SettingsService`, accessible from `You → Preferences`) so users who prefer zero background chunk loading can disable it completely.
- `document.visibilityState !== 'visible'` → pause all speculative preloads immediately.

---

## 6. Separation of Mobile & Desktop Responsibilities

Mobile and desktop are **two distinct presentation shells over one shared platform**:

| Concern | Mobile (`MobileShell`, `<= 768px`) | Desktop (`DesktopShell` & desktop `StandardShell`, `> 768px`) |
| --- | --- | --- |
| **Primary Home Surface** | Centered Search & Action Bar + inline attachment + max 4 single-line pills; **zero widgets** | Desktop canvas with wallpapers, Dock, multi-windows (or desktop Standard Home with optional widgets) |
| **Navigation** | Fixed 4-tab bottom bar (`Home`, `Explore`, `My Tools`, `You`) | Top bar + Dock + App Launcher + Mission Control / Workspaces (or desktop Standard top nav) |
| **App Presentation** | Full-screen single-focus tool host with `← Back` bar | Resizable/draggable floating windows, tiling, multi-workspace, always-on-top |
| **Tool Eligibility** | Automatically filters out `DESKTOP_AUTHORING` tools (`Ledger`, `Podium`, `Video Editor`, `Developer Studio`, etc.) | Full catalog including Developer Studio, multi-pane IDEs, and desktop authoring suites |
| **Widgets** | **Removed** | Preserved (`StandardShell` widgets + desktop surfaces) |
| **Shared Platform (100% Identical)** | `ToolboxKernel`, `AppRuntime`, `AppRegistry`, `MarketplaceService`, `InteropService`, `PermissionService`, `AuthService`, `EntitlementService`, `VfsService`, `IsolatedStorageService`, `ActivityService`, `StorageHealthService`, `Assistant` orchestration | Same exact instances and security invariants |

---

## 7. Component Architecture (Shared vs Mobile-Specific)

Zero parallel registries, zero duplicated state stores, and zero regressions to `DesktopShell` or desktop `StandardShell`:

### 7.1 Shared Core & Headless Hooks (Reused by Mobile & Desktop)
| Module | Status | Responsibility |
| --- | --- | --- |
| `src/kernel/*` & `src/runtime/*` | **Existing (Unchanged)** | Authoritative state, VFS, auth, permissions, registry, Store, interop, signing, private leases |
| `src/runtime/task-router.ts` | **New (Shared, Pure)** | Local-first deterministic routing of `(files[], query)` → local tool match vs Assistant handoff + consent requirement flag + contextual 4-pill generator |
| `src/runtime/preload-scheduler.ts` | **New (Shared, Pure)** | Network/memory-aware, cancellable 5-tier preloader wrapping `preloadLegacyTool()` and `getNativeAppLoader()` |
| `src/shell/shared/useCommandSearch.ts` | **Extracted from `StandardShell`** | Shared ranked search (`scoreCommandMatch`, installed + Store matching, smart paste detection) so mobile and desktop never diverge |
| `src/shell/AppIconView.tsx` & `src/runtime/hosts/AppWindowHost.tsx` | **Existing (Reused)** | Type-aware icons & canonical sandbox/native app renderer |

### 7.2 Mobile-Specific Presentation Layer (`src/shell/mobile/`)
Mounted lazily by `ToolboxApp.tsx` ONLY when `isMobileViewport === true` (so desktop bundles do not pay for mobile-only UI, and mobile bundles do not load `DesktopShell` or desktop widget code):

```text
src/shell/
├── ToolboxApp.tsx                 # Routes: !setupCompleted -> FirstTimeSetup
│                                  #         isMobileViewport -> lazy(MobileShell)
│                                  #         environmentMode==='standard' -> lazy(StandardShell)
│                                  #         else -> lazy(DesktopShell)
└── mobile/
    ├── MobileShell.tsx            # Top-level 4-tab mobile coordinator + full-screen tool stack
    ├── MobileBottomNav.tsx        # 4-destination bottom nav (Home, Explore, My Tools, You)
    ├── MobileHomeView.tsx         # Widget-free Home centered on Search & Action Bar + 4 pills
    ├── MobileSearchActionBar.tsx  # Primary bar: inline Attach, attachment chips, live search overlay
    ├── MobileExploreView.tsx      # Mobile-filtered Store & Plugins discovery + detail bottom sheet
    ├── MobileMyToolsView.tsx      # Clean installed tools launcher + ••• management sheet
    ├── MobileYouView.tsx          # Account (AuthService), Files, Notifications, Settings, Storage, About
    ├── MobileToolHost.tsx         # Full-screen tool wrapper (← Back, Title, ••• overflow)
    ├── ExternalConsentSheet.tsx   # Explicit user-consent gate before external AI file upload
    └── mobile.css                 # Scoped mobile tokens, safe-area layout, theme-adaptive surfaces
```

### 7.3 Alignment with First-Run Experience
- On mobile, [FIRST_RUN_EXPERIENCE_DESIGN.md](./FIRST_RUN_EXPERIENCE_DESIGN_SPEC.md) skips desktop-only environment/wallpaper/widget steps automatically and flows cleanly (`Welcome → Focus → Review & Customise Mobile Tools → Theme → Optional Account → Real Install → MobileShell Home`).
- Existing desktop `FirstTimeSetup`, `StandardShell`, and `DesktopShell` tests remain 100% preserved, while dedicated mobile unit + integration tests cover `MobileShell` navigation, 4-pill layout, attachment states, local-first routing, external AI consent cancellation, widget absence on mobile, and `PreloadScheduler` cancellation/saveData guards.

---

## 8. Pre-Commit Visual QA & Legacy `tool_visibility` RPC Audit

### 8.1 Multi-Viewport Visual & Behavioural Verification
- Verified on the rebuilt production bundle (`./dist`) across `360×800`, `390×844` (Light & Dark), `430×932`, and `1280×800` desktop regression with **0 console errors** and **0 uncaught page errors**.
- Fixed and re-verified 6 QA findings prior to commit:
  1. Deduplicated idle Home suggestion pills by both `id` and normalized `label` (`src/runtime/task-router.ts`).
  2. Shortened idle pill labels (`JSON`, `Notes`, `Calculate`, `Compress`) and switched `.tb-mob-pills-row` to `justify-content: safe center` so pills fit on a single horizontal line at `360×800` with zero clipping.
  3. Added mobile-only single-column stacking for `.tb-app-split` inside `.tb-mob-tool-body` (`src/shell/mobile/mobile.css`) so `You → Settings` renders a full-width horizontal category pill strip and unclipped cards at `390px` without modifying `SettingsApp.tsx` or desktop CSS.
  4. Raised `.tb-mob-icon-btn.is-submit` to `44×44px` and expanded `.tb-mob-switch` hit target to `46px` height.
  5. Increased mobile onboarding Focus (`56svh`) and Review (`48svh`) list heights (`src/shell/mobile/MobileToolSetupSteps.tsx`).
  6. Excluded `com.toolbox.about` from `My Tools` (`src/shell/mobile/MobileMyToolsView.tsx`) so it lives solely in `You → About Toolbox`, and widened `.tb-mob-recent-tile` (`92px`).

### 8.2 Investigation of `POST .../rest/v1/rpc/tool_visibility → HTTP 404`
- **Caller trace:** `src/runtime/legacy-bridge/shell-bridge.ts:49` asynchronously starts `legacy-toolbox/js/lib/admin-access.js:installAdminAccess()`, which runs `refreshAdminAccess()` → `Promise.allSettled([readToolVisibility(), my_admin_access])`. `readToolVisibility()` posts `{}` to `POST https://ssoruyruzbvgyondxlgj.supabase.co/rest/v1/rpc/tool_visibility`.
- **Root cause (verified live):** PostgREST returns `HTTP 404` with `code: "PGRST202"` (`Could not find the function public.tool_visibility without parameters in the schema cache`). The optional legacy SQL schema in `supabase/tool-access.sql` (which adds dynamic owner-toggled public/private tool visibility overrides) has not been applied to the production Supabase instance `ssoruyruzbvgyondxlgj`.
- **Fallback & access-control verification:**
  - `Promise.allSettled` isolates the `404` rejection cleanly (it does not block `my_admin_access` or throw an unhandled error).
  - Module-level `visibility` remains `Object.freeze({})`, so `toolVisibilityDecision(id)` returns `undefined` (no dynamic override).
  - Both `legacy-toolbox/js/registry/index.js:canUseTool` and `src/apps/store-tools/legacy-tool-catalog.ts:canAccessLegacyTool` / `isLegacyToolListedInDirectory` fall back to static manifest gates:
    - All 6 `admin: true` private tools (`3d-lab`, `container-planner`, `automobile-guide`, `toolbox-admin`, `study`, `code-tutor`) **fail closed** (`false` when signed out or without an explicit owner/admin grant).
    - Signed-out gated tools (`mail`, `assistant`, `hideSignedOut: true`) remain gated before `toolVisibilityDecision` is consulted.
    - Mobile desktop-authoring exclusions (`DESKTOP_AUTHORING`) are evaluated first and unaffected.
    - Public tools remain listed accurately.
- **Impact conclusion:** Safe fail-closed fallback. Does **not** affect Mobile Explore, Mobile My Tools, Mobile Home search, or Desktop Store visibility or access control. Provisioning or retiring `supabase/tool-access.sql` remains a separate backend configuration decision outside the Mobile UX milestone.
