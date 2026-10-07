# Mobile UI verification

The mobile layout regression visits Home, Tools, and every public registry tool at 320px and 390px. It checks document width, controls outside the viewport, clipped content, and runtime exceptions. Intentional scrolling, ellipsis, decorative art, and inert off-screen drawers are distinguished from inaccessible content. Entry animations are allowed to settle before geometry is measured.

Run these scripts against an **isolated** Chromium profile with remote debugging port 9237 and Toolbox running at `http://127.0.0.1:3001`:

```sh
node tests/e2e/mobile-layout.browser.mjs
node tests/e2e/mobile-interactions.browser.mjs
```

The layout script resets localStorage in that test profile. Never point it at a personal browser profile. `MOBILE_CDP_PORT` and `MOBILE_BASE_URL` override the endpoints. `MOBILE_ROUTES` accepts a comma-separated route subset; `MOBILE_WIDTHS` overrides the widths. Reports and screenshots are written to the ignored `.chrome/mobile-audit` directory. Any remaining layout or runtime finding makes the script fail.

The interaction script uses real touch events for wrapped artifact actions and the Open-in menu, Calendar drawers and event forms, and 3D Lab library/property drawers. It covers 320px, 390px, and 768px, light/dark themes through the theme API, migration of legacy theme preferences, Escape and focus restoration, reduced motion, and desktop sidebar restoration. Separate Video Editor browser regressions verify touch editing and exported picture/audio.

These checks exercise Chromium mobile emulation. They do not substitute for physical iOS Safari testing of the keyboard, browser chrome, or device safe areas.
