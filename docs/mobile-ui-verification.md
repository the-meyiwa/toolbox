# Mobile UI verification

The mobile layout regression visits Home, Tools, and every public registry tool at 320px and 390px. It checks document width, controls outside the viewport, clipped content, and runtime exceptions. Intentional scrolling, ellipsis, decorative art, and inert off-screen drawers are distinguished from inaccessible content. Entry animations are allowed to settle before geometry is measured.

Run these scripts against an **isolated** Chromium profile with remote debugging port 9237 and Toolbox running at `http://127.0.0.1:3001`:

```sh
node tests/e2e/mobile-layout.browser.mjs
node tests/e2e/mobile-interactions.browser.mjs
node tests/e2e/mobile-gestures.browser.mjs
node tests/e2e/mobile-polish.browser.mjs
node tests/e2e/notes-player.browser.mjs
```

The layout script resets localStorage in that test profile. Never point it at a personal browser profile. `MOBILE_CDP_PORT` and `MOBILE_BASE_URL` override the endpoints. `MOBILE_ROUTES` accepts a comma-separated route subset; `MOBILE_WIDTHS` overrides the widths. Reports and screenshots are written to the ignored `.chrome/mobile-audit` directory. Any remaining layout or runtime finding makes the script fail.

The interaction script uses real touch events for wrapped artifact actions and the Open-in menu, Calendar drawers and event forms, and 3D Lab library/property drawers. It covers 320px, 390px, and 768px, light/dark themes through the theme API, migration of legacy theme preferences, Escape and focus restoration, reduced motion, and desktop sidebar restoration. Separate Video Editor browser regressions verify touch editing and exported picture/audio.

These checks exercise Chromium mobile emulation. They do not substitute for physical iOS Safari testing of the keyboard, browser chrome, or device safe areas.

The gesture regression uses dispatched browser touch events and an isolated fixture. It covers release-time scroll, cancellation, normal scrolling, one menu per hold, text-selection ownership, and native editor selection. The polish regression measures equal player insets and nested radii at 320/390/430/768/1280px in light/dark, exercises playback and overflow actions, checks independent Scientific scrolling, and checks dynamic shortcut labels across resizing. Its controlled VisualViewport tests the keyboard layout code and pinch-zoom exclusion, rather than claiming to reproduce a real device keyboard. Player screenshots are written to `.chrome/mobile-audit/player-spacing-*.png`.

Run the browser scripts sequentially in the isolated profile: background test tabs can defer animation and layout frames. Vite ignores `.chrome` to avoid watching Chromium's locked profile databases.

## Mobile layout and interaction ownership

- `js/registry/layout.js` declares shell sizing and which tools own their internal scrolling. Tool access comes from account/registry policy; Code Playground's local workspace is available at narrow widths too.
- `js/lib/viewport.js` supplies visible bounds to floating menus, search and the tool picker. On-screen keyboard space updates `--app-height`; pinch zoom preserves the document layout.
- `js/lib/press-menu.js` owns held-item timers. Files, Assistant history and the Playground tree reuse it. The document fallback yields to local handlers and text selection. Movement, scrolling, cancellation and extra fingers cancel pending holds; the opening release does not also activate the item.
- Reading text uses the selection system; item labels use their own menus. Fields and code editors retain native editing. Page swipes yield to menus, selection and horizontally interactive surfaces.
- Parents own outer insets; rows own sibling gaps; controls own their internal padding. `--control-inset`, `--radius-nested` and `--control-touch` express those relationships. The player derives its height from its control size, borders and equal inset. Shared segmented controls and Calculator use the same spacing language.
- Shared split panes respond to their workspace width. Calculator's mode-strip rules live in `css/calculator.css`; its old competing mode rules and fit overrides have been retired. Tool-specific overflow fixes belong beside the tool's styles.
- Shortcut annotations remain separate in shared menus. Legacy title/label compatibility processes only added or changed elements, rather than rescanning the document after every mutation, and never restores a stale action label.
