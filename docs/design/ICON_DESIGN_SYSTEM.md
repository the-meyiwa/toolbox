# Toolbox Custom Icon Design System

> **Phase:** Phase 2 & Phase 4 (Initial 12-Icon Integration)
> **Status:** Approved & integrated for the initial 12 reference icons (`public/app-icons/` + `src/design-system/app-icons.ts` + `AppIconView.tsx`).
> **Design Principle:** *Consistency comes from geometry, lighting, and material quality — not from making every icon look alike.*

---

## 1. Visual Architecture: Two Related Families

Toolbox icons are divided into two deliberate, visually distinct families that share an identical physical chassis, lighting model, and rendering standard:

| Dimension | Family A — System Icons | Family B — Application Icons |
|---|---|---|
| **Role** | Operating environment, system utilities, shell controls, and OS chrome | Individual user-facing applications, tools, and language ecosystems |
| **Visual Identity** | Unified, restrained, machined operating-environment hardware | Expressive, unmistakable individual identities with distinct symbolism |
| **Colour Palette** | Anodised graphite, bead-blasted silver, smoked glass, restrained Toolbox slate-blue (`#466B9B` → `#6B98D1`) | Richer, curated jewel-tone & tactile palettes unique to each application domain |
| **Materials** | Brushed aluminum/silver, anodised graphite, smoked glass wells, glazed blue ceramic accents | Ceramic enamel, OLED glass, satin-silk weave, dyed leather & parchment, brushed steel, faceted crystal |
| **Shared DNA** | Identical `128×128` master canvas, `104×104` continuous squircle, `335°` overhead-left lighting, dual light/dark edge rims, and two-layer contact shadow | Identical `128×128` master canvas, `104×104` continuous squircle, `335°` overhead-left lighting, dual light/dark edge rims, and two-layer contact shadow |

**Boundary with UI chrome glyphs:** Small monochrome action icons (`14–18px` buttons, chevrons, close `×`, search, copy, checkboxes) remain lightweight single-stroke glyphs in `src/design-system/icons.tsx` (`lucide-react`). The skeuomorphic icon system governs **System Icons** and **Application Icons** (`18px–128px+`).

---

## 2. Master Geometry & Grid Specification

### 2.1 Canvas & Safe Zones
- **Master authoring grid:** `128 × 128` (`viewBox="0 0 128 128"`).
- **Chassis footprint:** `104 × 104` centered (`x: 12..116`, `y: 12..116`), occupying `81.25%` of the canvas width.
- **Outer shadow bleed margin:** `12px` on all four sides (`x: 0..12`, `116..128`, `y: 0..12`, `116..128`) so elevation shadows never clip inside `<img />` or container bounds.
- **Central symbol safe zone:** `72 × 72` (`x: 28..100`, `y: 28..100`), optically centered at `(64, 64)`. Primary objects must sit comfortably inside this box (or `Ø74px` circular mass bound for round objects like gears, compasses, and acoustic dishes).
- **Inner optical padding:** Minimum `10px` breathing room between the squircle inner rim and recessed wells/glyphs, except intentional full-bleed recessed display frames (e.g., `Terminal` bezel).

### 2.2 Continuous Squircle Path (Exact Reference Geometry)
Never use a standard circular `<rect rx="22" />` for the chassis. Use Toolbox's continuous cubic-Bézier squircle path for smooth curvature transitions:

```svg
<!-- Outer chassis silhouette (104×104, optical corner radius ≈ 24px) -->
M 40 12 L 88 12 C 105.5 12 116 22.5 116 40 L 116 88
C 116 105.5 105.5 116 88 116 L 40 116
C 22.5 116 12 105.5 12 88 L 12 40
C 12 22.5 22.5 12 40 12 Z

<!-- Inner specular chamfer bevel (inset 1.4px) -->
M 40.8 13.4 L 87.2 13.4 C 104 13.4 114.6 24 114.6 40.8 L 114.6 87.2
C 114.6 104 104 114.6 87.2 114.6 L 40.8 114.6
C 24 114.6 13.4 104 13.4 87.2 L 13.4 40.8
C 13.4 24 24 13.4 40.8 13.4 Z
```

### 2.3 Perspective & Object Positioning
- **Projection:** Orthographic front-facing `0°` chassis plate with controlled `10°` top-down depth cues (vertical drop shadows, top lip highlights, recessed cavity bottom bounce edges).
- **No chaotic 3D tilt:** Objects sit squarely inside the tile rather than jutting aggressively outside the squircle silhouette, preserving crisp grid alignment in Dock, Launcher, Explore, and Mobile lists.

---

## 3. Lighting, Reflections, Elevation & Dual-Theme Compatibility

### 3.1 Directional Lighting Model
- **Key light:** Overhead top-left (`≈ 335°` / 11 o'clock).
- **Ambient surface sheen:** Diagonal top-left-to-bottom-right sheen overlay (`#FFFFFF` at `14–26%` fading to `#000000` at `6%`).
- **Top specular bevel:** Inner `1.6px` stroke fading from `#FFFFFF` (`45–85%` opacity depending on material reflectivity) at top to `#000000` (`24–55%`) at bottom.
- **Recessed wells:** Inverted lighting — `1.5–2px` dark shadow rim along the top interior lip and a subtle `1.2–1.5px` light bounce arc along the bottom lip (`rgba(255,255,255,0.14–0.55)`).

### 3.2 Shadow & Elevation Stack
- **Chassis elevation (2-layer grounded drop shadow):**
  - Ambient lift: `dx="0" dy="5" stdDeviation="4.5" flood-color="#07090E" flood-opacity="0.34"`
  - Tight contact shadow: `dx="0" dy="1.5" stdDeviation="1.2" flood-color="#07090E" flood-opacity="0.22"`
- **Primary floating object shadow (inside chassis):**
  - `dx="0" dy="3.5" stdDeviation="3" flood-color="#05070B" flood-opacity="0.42"`
- **Secondary/tactile detail shadow (keycaps, compass needle, bookmark):**
  - `dx="0" dy="2" stdDeviation="1.8" flood-color="#05070B" flood-opacity="0.30"`

### 3.3 Light & Dark Theme Compatibility Rules
Toolbox runs on Light (`--tb-desktop-bg: #E9E9E7`, `--tb-surface: #FFFFFF`) and Deep Obsidian Dark (`--tb-desktop-bg: #0A0A0C`, `--tb-surface: #141418`). Every icon must remain crisp on both without needing separate Light/Dark asset files:
- **Dual micro-rim:** Every squircle finishes with:
  1. A `1.0px` outer dark hairline (`rgba(20,24,33,0.22)` on silver tiles; `rgba(0,0,0,0.45–0.52)` on dark/rich tiles) so pale silver tiles never bleed into `#FFFFFF` cards.
  2. A `0.75px` inner luminous rim (`rgba(255,255,255,0.24–0.65)` or tinted specular highlight) so deep graphite, obsidian, indigo, and burgundy tiles never melt into `#0A0A0C` dark docks.

---

## 4. Colour Palettes & Material Definitions

### 4.1 System Family Palette (Restrained OS Hardware)

| Material Token | Top Stop | Mid Stop | Bottom Stop | Intended Use |
|---|---|---|---|---|
| **Brushed Silver** | `#F2F4F7` | `#E0E4EB` | `#C6CDD8` | Light hardware chassis (`Files`, `App Launcher`, `Notifications`) |
| **Machined Steel** | `#F7F9FC` | `#D4DAE3` | `#8B94A3` | CNC gears, bell bodies, bezels, showcase handles |
| **Anodised Graphite** | `#353B47` | `#252A33` | `#14171E` | Dark hardware chassis (`Settings`, `Workspaces`) |
| **Smoked Glass Well** | `#2D333F` | `#1E222B` | `#0D1016` | Recessed trays, acoustic chambers, matrix wells |
| **Toolbox Slate-Blue** | `#6B98D1` | `#466B9B` | `#29456C` | Brand-aligned restrained OS accent (`Store`, `Files` folder, active workspace, focus indicator) |

### 4.2 Application Family Palette (Reference Set & Expansion Guidance)

| Application | Chassis Gradient | Primary Material | Signature Accent |
|---|---|---|---|
| **Terminal** | `#58606E → #191C22` bezel / `#12171E → #0A0D12` OLED | Gunmetal aluminum + recessed OLED glass | Phosphor Emerald `#34D399` |
| **Browser** | `#38A0F5 → #124596` | Cerulean ceramic enamel + machined silver bezel | Coral Red `#EF4444` + Ivory |
| **Assistant** | `#352572 → #100D2B` | Nocturnal indigo glass + internal aurora glow | Faceted Crystal `#BAE6FD` / `#C084FC` |
| **Learn** | `#228B72 → #0D453A` | Botanical emerald binding + ivory parchment | Warm Gold Ribbon `#F59E0B` |
| **Developer Studio** | `#254888 → #0F1F42` | Architectural blueprint navy + brushed steel | Modular Build Amber `#F59E0B → #EA580C` |
| **Loom** | `#9A2D4A → #3F0D1D` | Deep mulberry/burgundy ceramic + recessed medallion | Woven Ivory Silk & Champagne Gold `#F2B86B` |

**Expansion rules for Phase 4 (179 Store Apps):**
- Reserve the Graphite/Silver/Slate-Blue triad for System icons so users immediately distinguish OS utilities from applications.
- Assign Store application families cohesive domain colour anchors (e.g., emerald/teal for learning & finance, warm amber/ochre for productivity & builders, cobalt/cyan for networking & web, plum/burgundy for languages & creative suites, terracotta/crimson for PDF/media) while varying central physical silhouettes.

---

## 5. Small-Size Legibility Rules

Icons render across Toolbox at `64px` (detail headers), `44px` (Dock lg), `38px` (Dock md / Standard card), `36px` (Mobile list row), `24px` (App Launcher), and `18px` (compact window headers / menus):

1. **Single unmistakable silhouette:** Every icon must be recognisable from its primary shape and colour contrast alone at `24px` and `18px`.
2. **Minimum stroke & gap floors (on `128×128` master grid):**
   - Structural strokes (prompts, brackets, handles): `>= 5.5px` (renders `>= 0.85px` at `20px`).
   - Fine accents (specular rims, dial ticks, book lines): `1.2–2.2px` — purely additive polish that degrades gracefully to texture at `18px` without breaking recognition.
   - Minimum separation between adjacent shapes (e.g., keycap gutters, weave crossings): `>= 4px`.
3. **No unreadable micro-text:** Never rely on tiny text labels inside an app icon for identity (reserve extension tabs strictly for `FileTypeIcon` document glyphs at `>= 28px`).

---

## 6. Resolved Product Identities

Per Phase 2 owner decisions:
- **Learn** (`dev.madselkie.study`): Adopts the **Learn** product identity (replacing the former `Study` visual identity). Does **not** create a duplicate application or merge `Code Tutor`.
- **Code Tutor** (`dev.madselkie.code-tutor`): Remains a separate application with its own future Phase 4 icon.
- **Loom** (`loom.language`): Receives a dedicated visual identity (`app-loom.svg`, mulberry/burgundy + interwoven silk & gold threads) designed to scale seamlessly across the Developer Studio Loom workspace, the Loom Package Registry, and `.loom` file contexts.
- **Workspaces** (`shell.workspaces`): Classified as a **System icon** alongside Mission Control, rendered in the System Graphite/Silver/Slate-Blue hardware family.

---

## 7. Reference Collection Inventory (12 Icons)

All 12 standalone `128×128` master reference SVGs are stored independently under `docs/design/icon-reference/`:

### System Icons (`docs/design/icon-reference/system/`)
1. **Files** — [`sys-files.svg`](./icon-reference/system/sys-files.svg) (`com.toolbox.files`): Satin brushed-silver chassis housing a sculpted restrained-blue anodised aluminum folder with crisp layered white sheets.
2. **Settings** — [`sys-settings.svg`](./icon-reference/system/sys-settings.svg) (`com.toolbox.settings`): Anodised brushed-graphite chassis with recessed circular well and 8-tooth CNC-machined silver gear + slate-blue centre hub.
3. **App Launcher** — [`sys-launcher.svg`](./icon-reference/system/sys-launcher.svg) (`shell.launcher`): Satin silver chassis with recessed smoked-graphite matrix well and 3×3 bevelled tactile keycaps (resolving the old `LayoutGrid` collision with Store).
4. **Store** — [`sys-store.svg`](./icon-reference/system/sys-store.svg) (`com.toolbox.apps`): Restrained Toolbox slate-blue tile featuring a sculpted satin-silver modular carrier bag with arched metal handle, rivet grommets, and embossed 3D cube seal.
5. **Notifications** — [`sys-notifications.svg`](./icon-reference/system/sys-notifications.svg) (`shell.notifications`): Satin silver chassis with recessed graphite acoustic chamber, turned-metal silver bell, and glazed slate-blue notification bead.
6. **Workspaces** — [`sys-workspaces.svg`](./icon-reference/system/sys-workspaces.svg) (`shell.workspaces`): Deep graphite chassis with offset smoked-glass Mission Control thumbnails and an elevated active restrained-blue desktop plane.

### Application Icons (`docs/design/icon-reference/apps/`)
7. **Terminal** — [`app-terminal.svg`](./icon-reference/apps/app-terminal.svg) (`com.toolbox.terminal`): Chamfered gunmetal bezel framing a recessed obsidian OLED screen with curved glass reflection and phosphor-emerald `>_` prompt.
8. **Browser** — [`app-browser.svg`](./icon-reference/apps/app-browser.svg) (`dev.madselkie.browser`): Vivid cerulean-cobalt enamel with machined silver compass bezel, luminous dial ticks, and faceted coral-red/ivory 3D needle.
9. **Assistant** — [`app-assistant.svg`](./icon-reference/apps/app-assistant.svg) (`com.toolbox.assistant`): Deep nocturnal indigo-violet glass with internal cyan/violet aurora glow and sculpted 4-facet crystal star prism.
10. **Learn** — [`app-learn.svg`](./icon-reference/apps/app-learn.svg) (`dev.madselkie.study`): Rich botanical emerald binding with fanned ivory parchment pages, spine crease, and sculpted satin-gold bookmark ribbon.
11. **Developer Studio** — [`app-developer-studio.svg`](./icon-reference/apps/app-developer-studio.svg) (`com.toolbox.studio`): Architectural blueprint navy with subtle etched drafting grid, brushed-steel `< >` brackets, and sculpted warm-amber isometric application block.
12. **Loom** — [`app-loom.svg`](./icon-reference/apps/app-loom.svg) (`loom.language`): Rich burgundy-mulberry chassis with recessed medallion and diagonal alternating over-under interwoven ivory-silk & champagne-gold warp/weft ribbons.

---

## 8. Asset Organisation & Export Conventions (For Phase 4 Integration)

When the visual language is approved and Phase 4 begins:

### 8.1 Directory & Naming Convention
```text
public/app-icons/
├── system/
│   ├── files.svg
│   ├── settings.svg
│   ├── launcher.svg
│   ├── store.svg
│   ├── notifications.svg
│   └── workspaces.svg
└── apps/
    ├── terminal.svg
    ├── browser.svg
    ├── assistant.svg
    ├── learn.svg
    ├── developer-studio.svg
    ├── loom.svg
    └── <kebab-app-slug>.svg
```
- **Deterministic ID scoping:** Every SVG prefixes internal `<defs>` IDs with its slug (e.g., `id="sys-files-bg"`, `id="app-loom-gold"`) so assets are safe whether rendered via `<img src>` or inline.
- **Master format:** Optimised standalone SVG (`viewBox="0 0 128 128"`, target `<= 3–5 kB` raw / `<= 1.5 kB` gzip per icon).
- **Optional raster exports:** When needed for OS PWA manifests (`192×192`, `512×512`) or marketing, rasterize deterministically from the `128×128` SVG master at `1x / 2x / 4x`.

### 8.2 Non-Disruptive Integration Path (Zero Breaking Changes)
1. **Asset URL rendering in `AppIconView.tsx`:** Resolve registered custom icons via a static lookup table (`appId` / `systemIconId` → `/app-icons/...svg`) and render using `<img src={url} width={size} height={size} decoding="async" draggable={false} />`.
   - Zero SVG `<defs>` ID collisions across Dock, Launcher, Store, and Mobile lists.
   - Zero impact on `entryJs` bundle size (icons load on demand and cache cleanly in the browser).
   - 100% backwards-compatible with `{ kind: 'builtin' }` and third-party `{ kind: 'svg' }` `.tbapp` packages.
2. **Full-bleed tile presentation:** Add a `data-icon-style="tile"` indicator on `AppIconView` so shell containers (`.tb-dock-item`, `.tb-std-tool-icon`, `.tb-mob-tool-icon`, `.tb-desktop-item-icon`) automatically drop their legacy grey border/background padding when rendering a full-bleed skeuomorphic icon, preventing double-boxing while preserving the legacy grey tile frame for unmigrated apps during progressive rollout.

---

## 9. Initial 12-Icon Integration Verification Status

- **Verified live across Desktop, Standard & Mobile (Light & Dark):** Dock, Desktop shortcuts, App Launcher, Mission Control (`Workspaces`), Notification Center (`Notifications`), Tools Manager & Store (`Browser`, `Store`, `Files`, `Settings`, `Terminal`, `Assistant`, `Developer Studio`), Standard Home/Tools, Mobile Home search (both `TOOLS` and `TASK` Assistant rows), Mobile Explore, Mobile My Tools, Mobile You, Mobile Onboarding, and Loom Registry (`/registry` header `Loom` icon). All 12 `/app-icons/*` SVG assets verified HTTP `200`.
- **Outstanding visual verification item (by design — access controls preserved):**
  - **Developer Studio internal `Loom` mode toggle (`DeveloperStudioApp.tsx`):** Verified in unit/typecheck/build checks; live interactive browser screenshot remains pending an authorised developer session because unauthenticated Guest mode enforces the developer-account entitlement boundary. Do not bypass access controls to capture it.
  - **`Learn` (`dev.madselkie.study`) in live Store listing:** Verified in unit tests and HTTP `200` asset loading; hidden in unauthenticated guest Store listings by design (fail-closed `admin: true` policy).

---

## 10. Phase 5 Batch 1 — Files, PDF & Document Tools (37 Application Icons)

Expanded `APPLICATION_ICON_REGISTRY` from 6 to **43 application icons** (**49 custom skeuomorphic icons total** alongside the unchanged 6 System icons in `SYSTEM_ICON_REGISTRY`):

- **1A Core Documents & Knowledge (5):** `Text Editor` (`com.toolbox.text`), `Scribe` (`dev.madselkie.scribe`), `Notes` (`dev.madselkie.notes`), `Books Library` (`dev.madselkie.books-library`), `Markdown Preview` (`dev.madselkie.markdown-preview`).
- **1B Files, Archives & Transfer (4):** `File Compressor`, `File Decompressor`, `Local File Drop`, `Lossless Archiver`.
- **1C PDF Precision Instruments (16):** `PDF Editor`, `PDF Merge`, `PDF Split`, `Image to PDF`, `PDF to Image`, `OCR PDF`, `Compare PDFs`, `N-up & Booklet`, `PDF Page Tools`, `PDF Colour Filters`, `Crop PDF`, `PDF Attachments`, `PDF Tables to Excel`, `PDF Password & Permissions`, `Repair & Optimise PDF`, `PDF Workflow`.
- **1D Text & Typography Instruments (12):** `Word & Text Studio` (`dev.madselkie.word-studio`), `Case Converter`, `Find & Replace`, `Slug Generator`, `Lorem Ipsum`, `Text Diff`, `Clean Text`, `List Tools`, `Text Transformer`, `Text Extractor`, `Hidden Characters & Unicode`, `Morse Code`.

**18px Legibility & Confusion-Pair Gate refinements (applied prior to integration without altering approved metaphors):**
1. **`Image to PDF` vs `PDF to Image`:** Separated chassis hue & foreground hero — ruby-crimson chassis with dominant sealed PDF document (`image-to-pdf.svg`) vs twilight-violet chassis with dominant glossy landscape photo print (`pdf-to-image.svg`).
2. **`PDF Page Tools` vs `PDF Editor`:** Widened fanned-page angle (`±12°`) and thickened circular reorder loop (`6.5px`) on `pdf-page-tools.svg` so the reorder silhouette reads immediately against `pdf-editor.svg`'s angled drafting pen.
3. **`PDF Split` vs `PDF Merge`:** Widened central split channel and brightened crimson handle on `pdf-split.svg` for instant two-half separation at `18px`.
4. **`N-up & Booklet` (`pdf-nup.svg`) & `Find & Replace` (`find-replace.svg`):** Strengthened 4-up page-header contrast/staples and darkened magnifying ring + amber highlight contrast for clean `18px` readability.

Pure image-editing utilities (`image-compressor`, `image-converter`, `image-resizer`, `image-cropper`, `image-watermark`, `exif-viewer`) remain deferred to **Batch 5 (Images, Design & Video)** by design.

---

## 11. Phase 5 Batch 2 — Business & Finance Tools (25 Application Icons)

Expanded `APPLICATION_ICON_REGISTRY` from 43 to **68 application icons** (**74 custom skeuomorphic icons total** alongside the unchanged 6 System icons in `SYSTEM_ICON_REGISTRY`):

- **2A Accounting & Bookkeeping (4):** `Ledger` (`dev.madselkie.ledger`), `Depreciation Schedule`, `VAT & Sales Tax`, `Margin & Markup` — racing-green bookcloth, espresso saddle leather, ruled rag paper, and restrained antique brass clips.
- **2B Banking, Loans & Payments (4):** `Currency Exchange`, `Amortization Schedule`, `Salary Converter`, `Employee Cost Calculator` — brushed titanium, sterling silver, cobalt sapphire, and ocean-teal glass (zero yellow gold).
- **2C Invoicing, Billing & Quotations (4):** `Invoice Generator`, `Timesheet & Billables`, `Construction Estimator`, `Business Days Calculator` — embossed cotton stationery, stainless clips/stopwatches, and architectural concrete.
- **2D Investment, Valuation & Markets (5):** `Compound Interest`, `NPV, IRR & Payback`, `Break-Even Analysis`, `Cap Table & Dilution`, `Runway & Burn Rate` — obsidian smoked glass, optical crosshairs, equity rings, and cockpit instruments.
- **2E Business Operations & Management (5):** `Podium`, `Meeting Cost Calculator`, `PTO & Leave Tracker`, `Email Signature Builder`, `Unit Economics` — warm American walnut, satin brushed aluminium, executive calling cards, and precision balance beams.
- **2F Financial Analytics & Reporting (3):** `Financial Analyzer`, `Cost Analyzer`, `Data Bot` — multi-layered frosted glass planes, engraved titanium/plum plates, optical variance lens, and a connected data-node trendline (deliberately communicating data analysis rather than generic conversational AI).

**Excluded by scope boundary:** `Mail` (`dev.madselkie.mail`, deferred to Batch 6 Communication alongside `Messaging` and `Calendar`) and the 5 `Law` tools (`case-digest`, `case-comparator`, `legal-document-analyzer`, `legal-research`, `legal-pdf`, reserved for a dedicated legal family).

---

## 12. Phase 5 Batch 3 — Developer, Networking & Technical Tools (42 Application Icons)

Expanded `APPLICATION_ICON_REGISTRY` from 68 to **110 application icons** (**116 custom skeuomorphic icons total** alongside the unchanged 6 OS-chrome System icons in `SYSTEM_ICON_REGISTRY`):

- **3A Code, Compilers & Interactive Labs (7):** `Code Editor` (`com.toolbox.code`), `Code Playground`, `Code Tutor` (`dev.madselkie.code-tutor`, distinct from `Learn`), `Algorithm Lab`, `UML Diagram`, `Logic Lab`, `Flowchart to Code`.
- **3B System Infrastructure, Monitoring & Administration (4):** `Development Environments` (`com.toolbox.environments`), `System Monitor` (`com.toolbox.monitor`), `Toolbox Admin`, `Cron Parser`.
- **3C Codecs, Parsers & Developer Utilities (9):** `Regex Tester`, `Timestamp Converter`, `Number Base`, `Base64 Codec`, `URL Codec`, `HTML Entity Codec`, `String Escaper`, `Gzip & Deflate`, `UUID Generator`.
- **3D Data Formats, Queries & Databases (6):** `JSON Tools`, `JSONPath Tester`, `XML Tools`, `CSV Tools`, `Data Converter`, `SQL Formatter`.
- **3E Networking, DNS & Web Infrastructure (10):** `Subnet Calculator`, `IP Lookup`, `DNS Lookup`, `WHOIS Lookup`, `Domain Availability`, `SSL Certificate Viewer`, `URL Analyzer`, `Sitemap & Robots Viewer`, `MAC Address Lookup`, `Speed Test`.
- **3F Security, Cryptography & Verification (6):** `Password Generator`, `File Checksum`, `Hash, Checksum & Bcrypt` (`dev.madselkie.hash-encoder`), `Bcrypt Hash & Verify`, `JWT Decoder` (`dev.madselkie.jwt-decoder`), `Certificate Decoder`.

*(Source-registry reconciliation: `3` built-in platform manifests + `2` `private` admin tools + `23` `developer` tools — of which `hash-encoder` & `jwt-decoder` group functionally under 3F Security and `cron-parser` under 3B System Infrastructure — + `10` `networking` + `4` `security` = `42` verified `appId`s.)*

**Preserved untouched:** `Loom` (woven mulberry/silk identity), `Terminal`, `Developer Studio`, `Browser`, all `6` System icons, `37` Batch 1 icons, and `25` Batch 2 icons.

---

## 13. Phase 5 Batch 4 — Music & Audio Tools (17 Application Icons)

Expanded `APPLICATION_ICON_REGISTRY` from 110 to **127 application icons** (**133 custom skeuomorphic icons total** alongside the unchanged 6 OS-chrome System icons in `SYSTEM_ICON_REGISTRY`):

- **4A Playback, Studio Production & Instruments (5):** `Music`, `Composition Studio`, `Piano & Instruments`, `Beat Maker`, `Sound Effects` — burgundy Hi-Fi lacquer & vinyl LP, anodised charcoal DAW console, acoustic mahogany grand piano keys, backlit 3×3 MPC silicone drum pads & brushed-silver condenser studio mic.
- **4B Precision Timing, Pitch & Tuning Instruments (3):** `Metronome`, `Instrument Tuner`, `Tempo & Delay Times` — hand-rubbed cherrywood & antique brass pyramid metronome, warm-ivory analog VU cents meter & midnight-violet tape-echo delay rack.
- **4C Music Theory, Chords & Ear Training (3):** `Music Theory Library`, `Chord & Scale Finder`, `Ear Training` — conservatory parchment staff folio, rosewood guitar fretboard & turned satin-silver tuning fork.
- **4D Audio Engineering, Editing & Acoustic Utilities (6):** `Audio Analysis`, `Audio Trimmer & Editor`, `Audio Converter`, `Audio Merger`, `Audio Tag & MP3 Editor`, `Speaker Cleaner` — 7-band OLED FFT spectrum analyzer, amber waveform trim brackets, analog/digital transcode deck, crossfade splice bay, ID3 hang-tag & acoustic woofer with water-ejection droplets.

*(Source-registry reconciliation: `13` `music` + `3` pure audio tools in `media` + `1` acoustic utility `speaker-cleaner` in `everyday` = `17` verified `appId`s. All video tools remain deferred to Batch 5.)*

*(Post-Batch 4 note: `dev.madselkie.code-playground` was consolidated directly into the built-in System `Code Editor` (`com.toolbox.code`), retiring the duplicate `code-playground.svg` icon for `6` System + `126` Application = **132** active custom skeuomorphic icons.)*

---

## 14. Phase 5 Batch 5 — Images, Design, 3D & Video Tools (23 Application Icons)

Expanded `APPLICATION_ICON_REGISTRY` from 126 to **149 application icons** (**155 custom skeuomorphic icons total** alongside the unchanged 6 OS-chrome System icons in `SYSTEM_ICON_REGISTRY`):

- **5A Colour, Optics & Visual Design (6):** `Color Workbench`, `Color Palette`, `Contrast Checker`, `Colour Blindness Simulator`, `Aspect Ratio`, `QR Generator` — warm porcelain pigment wheel & chrome pipette, fanned 5-leaf Pantone deck, optical split luminance bezel with WCAG pass jewel, twin overlapping optometry filter slides, nested 16:9/4:3 viewfinder brackets & porcelain QR tile with cobalt scan beam.
- **5B Photography & Image Processing (6):** `Image Compressor`, `Image Converter`, `Image Resizer`, `Image Cropper`, `Image Metadata`, `AI Watermark Remover` — darkroom cobalt compression jaws, bronze overlapping photo prints, pine-teal diagonal scale handles, mahogany interlocking L-blades, gunmetal EXIF inspection tag & amethyst retouching wand.
- **5C Cinema, Video Editing & Conversion (8):** `Video Editor`, `Video Player`, `Video Compressor`, `Video Trimmer`, `Video Merger`, `Video Speed & Reverse`, `Video to GIF`, `Add Audio to Video` — obsidian NLE multitrack console, crimson 35mm cinema bezel, vertical filmstrip clamp jaws, amber clip with chrome shears, petrol two-clip brass splice bridge, cobalt shuttle tachometer, coral looping GIF flip-stack & midnight-plum video+waveform merge badge.
- **5D 3D & Spatial Design (3):** `3D Lab`, `Architecture Editor`, `Container Builder` — indigo studio viewport cube/sphere with RGB gizmo, Prussian architectural blueprint floor-plan with door swing & brass set-square, and two-storey stacked charcoal/terracotta modular shipping containers.

*(Source-registry reconciliation: `6` `design` + `6` `images-files` + `7` `media` + `1` `everyday` (`video-player`) + `1` `modeling` (`architecture-editor`) + `2` `private` (`3d-lab`, `container-builder`) = `23` verified `appId`s. `Anatomy Explorer` and `Vehicle Guide` remain deferred to Science & Reference.)*

---

## 15. Phase 5 Batch 6 — Final Expansion (39 Application Icons · 100% First-Party Coverage)

Expanded `APPLICATION_ICON_REGISTRY` from 149 to **188 application icons** (**194 custom skeuomorphic icons total** alongside the strictly unchanged 6 OS-chrome System icons in `SYSTEM_ICON_REGISTRY`), completing **100% custom skeuomorphic coverage across every built-in System and first-party Store application** while keeping third-party manifest icons untouched:

- **6A Communication, Personal Productivity & Platform (7):** `Mail`, `Messaging`, `Calendar`, `Timer & Stopwatch`, `Automations`, `Mind`, `About Toolbox` — cobalt lacquer airmail, emerald glass chat bubbles, tear-off desk calendar, titanium chronograph stopwatch, indigo relay bolt, plum memory constellation & silver sapphire `i` medallion.
- **6B Everyday World, Maps & Interactive Guides (4):** `Weather Forecast`, `Maps`, `Device Comparisons`, `Vehicle Guide` — daylight sky dome & sun/cloud, folded street map with crimson pin, gunmetal laptop/phone bench & racing-slate sculpted coupe.
- **6C Dedicated Law & Legal Practice Family (5):** `Case Digest`, `Case Comparator`, `Legal Document Analyzer`, `Legal Research Planner`, `Legal PDF Bundle & Stamping` — chambers oxblood leather, walnut Scales of Justice, navy contract loupe, forest-baize gold-spined law reports & court docket with raised gold CTC wax seal.
- **6D Reference, Knowledge & Sacred Texts (4):** `Wiki`, `Dictionary`, `Bible`, `Quran` — warm limestone meridian `W`, crimson cloth Oxford `Aa`, espresso-leather gilt-edge Bible & emerald-gold Moroccan Rub el Hizb Quran.
- **6E Science, Chemistry & Medicine (7):** `Periodic Table of Elements`, `Chemical Equation Balancer`, `Stoichiometry & Reaction Yields`, `Chemical Compound Database`, `Cosmetics Database`, `Diseases & Pathology Database`, `Anatomy Explorer` — gold `Au 79` periodic tile, steel flask balance beam, graduated Erlenmeyer flask, hexagonal benzene lattice, rose-glass apothecary serum/jar, clinical cross & stethoscope, and 3D obsidian radiology ribcage & heart.
- **6F Mathematics, Calculators & Engineering (12):** `Calculator` (`com.toolbox.calculator`), `Calculator Pro Suite` (`dev.madselkie.calculator`), `Math Utility`, `Percentage Calculator`, `Unit Converter`, `Random Number`, `Ohm’s Law & Power`, `Resistor Colour Code`, `Voltage Drop & Cable Size`, `Beam Calculator`, `Number to Words`, `Date Calculator` — distinct Braun-inspired desktop vs titanium OLED graphing calculators, blackboard integral `∫ dx`, coral `%`, walnut/brass dual rulers, ivory/ruby dice, copper `Ω`, PCB 4-band axial resistor, cutaway copper cable, structural steel I-beam, sage cheque slip & ocean-teal span tiles.

*(Source-registry reconciliation: `2` `SYSTEM_APP_MANIFESTS` + `1` `business` (`mail`) + `9` `everyday` + `5` `law` + `1` `modeling` (`anatomy-explorer`) + `11` `numbers` + `1` `private` (`automobile-guide`) + `4` `reference` + `5` `science` = `39` verified `appId`s.)*
