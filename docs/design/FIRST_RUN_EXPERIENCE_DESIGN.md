# Toolbox First-Run Experience & Personalised Tool Installation — Design Proposal

**Status:** Draft for Owner Review (No Implementation Yet)  
**Scope:** UI/UX Intermission — Project 1 (`FirstTimeSetup` + `ToolboxApp` + canonical `AppRuntime`/`MarketplaceService` integration)  
**Architectural Principle:** Reuse the single authoritative `AppRegistry`, `MarketplaceService`, `SettingsService`, and `AuthService`. Zero fake downloads, zero invented tools, zero duplicate registries.

---

## 1. Audit of Current First-Run Experience

Audited [FirstTimeSetup.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/shell/FirstTimeSetup.tsx), [ToolboxApp.tsx](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/shell/ToolboxApp.tsx), [store-catalog.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/runtime/store-catalog.ts), and [legacy-tool-catalog.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/src/apps/store-tools/legacy-tool-catalog.ts):

1. **Missing `runtime` prop:** `ToolboxApp.tsx` renders `<FirstTimeSetup kernel={kernel} />` without passing `runtime`, so onboarding currently cannot inspect available Store tools or install anything into `AppRegistry`.
2. **Environment-only setup:** The current 5-step flow configures layout (`Standard` vs `Desktop Mode`), appearance, workspace chrome, and optional sign-in, then runs a cosmetic 1.4-second timer (`Preparing workspace…`) before landing the user in an environment with **zero** optional Store tools installed — leaving 132 publicly listed tools hidden behind Tools Manager.
3. **No intent discovery:** A developer, designer, writer, musician, or finance user all start with the exact same empty toolset and must manually hunt through Tools Manager to assemble their workspace.
4. **Strengths to preserve:** Clean restrained aesthetic, adaptive light/dark styling, live Standard/Desktop Mode preview with subtle parallax, mobile swipe navigation, optional guest-first sign-in, and the immediate `Continue without setup` escape hatch.

---

## 2. Proposed First-Run User Journey

Total setup remains fast and restrained (**5 focused steps** including Welcome and real Installation, or **1 click** to skip completely):

```
Welcome  ──►  1. Your Focus (Multi-Select)  ──►  2. Your Tools (Review & Customise)
                                                        │
Launch  ◄──  4. Sync Account (Optional)  ◄──  3. Environment & Look (Adaptive)
```

### Step 0 — Welcome
- Clean Toolbox emblem, heading `"Welcome to Toolbox"`, concise 1-sentence subtitle.
- **Primary CTA:** `Get started` (starts personalised setup).
- **Secondary CTA:** `Skip & configure manually` (completes setup immediately with clean guest defaults and **zero** optional Store tools installed; opens Toolbox right away).

### Step 1 — "What will you use Toolbox for?" (Multi-Select Focus Picker)
- Prompt: *"Select everything that fits how you work. We'll recommend tools to install — you can customise every pick on the next step."*
- **9 honest, grounded focus profiles** (multi-select cards with crisp line SVG icons — zero emojis, zero promotional copy):

| Focus Profile | Desktop Recommended Tools (Real Store `appId`s) | Mobile Adjustment |
| --- | --- | --- |
| **Writing & Documents** | `Scribe`, `Notes`, `Word & Text Studio`, `Markdown Preview`, `Books Library` | Same (all mobile-compatible) |
| **Software Development** | `JSON Tools`, `Regex Tester`, `JWT Decoder`, `Base64 Codec`, `SQL Formatter`, `Hash, Checksum & Bcrypt`, `Code Playground` | Same (`UML Diagram` / `Algorithm Lab` excluded on phone) |
| **Business & Finance** | `Invoice Generator`, `Financial Analyzer`, `Currency Exchange`, `Timesheet & Billables`, `Margin & Markup`, `Ledger`, `Podium` | Automatically hides desktop-only `Ledger` & `Podium` on phone |
| **Design & Visuals** | `Color Palette`, `Contrast Checker`, `Aspect Ratio`, `QR Generator`, `Colour Blindness Simulator` | Same |
| **Media & Video** | `Video Editor`, `Video Player`, `Audio Tag Editor`, `Video Merger`, `Audio Merger` | Automatically hides desktop-only `Video Editor` on phone |
| **Research & Study** | `Mind`, `Math Utility`, `Wiki`, `Dictionary`, `Periodic Table`, `Unit Converter` | Same |
| **Music & Audio** | `Music`, `Metronome`, `Instrument Tuner`, `Chord & Scale Finder`, `Composition Studio`, `Beat Maker` | Same |
| **Networking & Security** | `Password Generator`, `SSL Certificate Viewer`, `DNS Lookup`, `Subnet Calculator`, `IP Lookup`, `Certificate Decoder` | Same |
| **Law & Legal Work** | `Legal Document Analyzer`, `Case Digest`, `Case Comparator`, `Legal Research Planner`, `Legal PDF Bundle` | Same |
| **Everyday Utilities** | `Calendar`, `Timer & Stopwatch`, `Maps`, `Weather Forecast`, `Automations`, `Local File Drop` | Same |

*(We can either keep 9 profiles in a clean 3×3 desktop / 2-column mobile grid by folding `Media & Video` + `Design & Visuals` into **Design & Media**, or show all 9/10 cleanly — see Decision Question #1 below.)*

- **Live summary bar:** Updates immediately as profiles are toggled (e.g., `"2 selected · 11 recommended tools"`).
- **Zero-selection escape:** If the user selects nothing (or clicks `Skip tool selection`), Step 2 is cleanly bypassed (or shows an empty custom picker) and zero optional Store tools are installed.

### Step 2 — "Review & customise your tools" (Transparent Selection)
- **Header:** Clear count (`"11 tools selected to install"`) + quick actions (`Reset recommendations`, `Clear all`).
- **Grouped Checklist:** Recommended tools are deduplicated across selected focus profiles, grouped cleanly, and pre-checked. Each row displays:
  - Tool's real SVG icon
  - Tool name + concise 1-line description
  - Subtle category badge
  - Standard checkbox toggle (click row to toggle)
  - If already installed (e.g. re-running setup from Settings), displays a subtle `Installed` pill instead of reinstalling.
- **Add Other Tools (Inline Search):** Lightweight search input (`"Search 132 Toolbox tools to add…"`) querying `runtime.marketplace.list()` filtered through `isLegacyToolListedInDirectory(appId, { mobile, signedIn })` so users can include any additional Store tool right during onboarding without leaving setup.
- **Core Apps Transparency Note (quiet footer line, not a banner):** *"Core apps — Assistant, Files, Text Editor, Code Editor, Terminal, Calculator, Tools Manager, and Settings — are already built in."*
- **Footer actions:** `Back`, `Skip installing tools`, `Continue` (shows `"Continue · 11 tools"` when tools are selected).

### Step 3 — "Environment & appearance" (Streamlined Adaptive Step)
- Consolidates the existing Environment (`Standard` vs `Desktop Mode` on desktop) + Theme (`System` / `Light` / `Dark`) + Typography + Wallpaper/Surface controls into one balanced two-column card alongside the **existing live preview** — keeping the full onboarding brisk (no 7-step fatigue).
- **Mobile alignment (see [MOBILE_UX_DESIGN_SPEC.md](./MOBILE_UX_DESIGN_SPEC.md)):** On mobile viewports (`<= 768px`), widgets and desktop environment choices are omitted; Step 3 shows only Theme (`System` / `Light` / `Dark`) and Typography before landing directly in the widget-free, search-first `MobileShell` Home.
- Workspace chrome details on desktop (Dock position, 24h clock, widget layout) remain sensible smart defaults and are fully editable in Settings (or accessible behind a compact `"More workspace options"` disclosure if desired).

### Step 4 — "Account (Optional)"
- Preserves existing optional Sign-in / `Continue as Guest` flow untouched, powered by `AuthService` (single session authority).
- **Primary CTA:** `"Install & launch"` (when `selectedToolIds.length > 0`) or `"Finish & launch"` (when `0` tools selected).

### Step 5 — Real Tool Installation & Launch
- **Replaces the cosmetic timer** with actual execution against `runtime.installPackage(listing.manifest, listing.source, { installSource: 'store-builtin' })`:
  - Installs selected tools sequentially (respecting `AppRuntime`'s per-app locks and `ActivityService` tracking).
  - Displays truthful live progress: determinate progress bar, `"Installing 4 of 11 — JSON Tools"`, and subtle status list.
  - **Idempotent:** Already-installed tools are skipped cleanly.
  - **Resilient partial-failure handling:** If any individual tool fails, installation continues for the remaining tools, surfaces a plain-language summary of what could not be installed, and offers `Retry failed` or `Open Toolbox` (never traps the user).
  - **Dock / Launcher polish:** Newly installed tools are immediately registered in `AppRegistry`, so they appear instantly in Standard `My Tools`, Desktop `Application Launcher`, Assistant tool discovery, and file associations!

---

## 3. Architecture & Data Ownership

- **New pure recommendation module:** `src/runtime/onboarding-profiles.ts`
  - Declares the focus profiles and resolves real recommended `MarketplaceListing[]` dynamically against `runtime.marketplace` and `isLegacyToolListedInDirectory()`.
  - Pure, unit-testable, zero UI dependencies, and guarantees no missing, hidden, admin, or mobile-incompatible tool can ever be recommended.
- **`ToolboxApp.tsx`:** Passes `runtime={runtime}` into `<FirstTimeSetup kernel={kernel} runtime={runtime} />`.
- **`SettingsService` (`EnvironmentSettings`):** Persists `onboardingProfiles: string[]` (optional array of selected focus IDs) so the user's stated interests can later inform Store discovery without duplicating state.
- **Re-entry point:** Settings (`General` / `Workspace`) gets a clean `"Run tool setup again"` action so existing users can also personalise or add tool packs without resetting their theme or files.
- **Accessibility & Mobile:** Full keyboard navigation, `aria-pressed` / `aria-checked` states, light/dark/glass theme legibility, and responsive single-column mobile layout with zero horizontal overflow.

---

## 4. Open Design Decisions for Owner Confirmation

Before implementation, please confirm these three small product choices:

1. **Profile Grid Size:** Prefer **9 profiles** (3×3 balanced grid combining Design & Media) or **10 profiles** (separating Design & Visuals from Media & Video)?
2. **Workspace Step Consolidation:** Should we consolidate the old Steps 1–3 (Environment, Appearance, Workspace) into **one crisp Environment & Appearance step** (keeping total onboarding to 4 interactive steps: Focus → Tools → Environment & Look → Account), or keep Environment and Appearance as two separate steps (5 interactive steps)?
3. **Auto-Pinning Installed Tools:** Should newly installed onboarding tools simply appear in `My Tools` / `Application Launcher` (cleanest Dock, zero clutter — **recommended**), or also auto-pin the first 2–3 installed tools to the Desktop Dock?
