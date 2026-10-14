# Toolbox UI and UX audit — 14 October 2026

The audit covered the 181-tool registry and shared interaction/rendering paths, with browser checks on Files, Music, music authoring, Assistant, Messages, search, menus and tool navigation. Changes extend the existing filesystem, project state, menu engine, viewport bounds and UI tokens.

## Findings and fixes

| Area | Experience problem | Implemented fix |
| --- | --- | --- |
| Fullscreen Music | Artwork, title, seek and controls clustered at the top while unused space remained below. | Distribute the sections through the available height, with at least 20px between sections, safe-area top padding and no empty status spacer. Short screens and expanded queues retain scrolling. |
| Mobile Files | Touch detection differed between click-event implementations; a tap could select instead of open, and mobile opened Quick Look instead of the full viewer. | Mobile layouts and touch input open files and folders on one tap in all three layouts. Desktop selection, modifiers, double-click, Enter and Space keep their established functions. |
| File viewer | Simultaneous opens could create multiple viewers; delayed closing could remove scrolling state or steal focus from a newer viewer. | Latest opening wins during asynchronous startup. Closing a former viewer cannot clear a newer viewer's state. Files cancels pending opens after unmount. |
| Dialog keyboard use | Enter could confirm a destructive dialog while Cancel was focused. | Enter activates the focused button, including Cancel. Textarea editing and choice navigation keep their existing behavior. |
| Dialog layout and focus | Dialogs could extend underneath the keyboard; a replaced dialog's closing timer could move focus into the next dialog's opener. | Fit to the shared visible viewport, allow content scrolling and restore focus only when no replacement dialog is active. |
| Text composition | Search and dialog shortcuts could submit/navigate while an input method was composing text. | Ignore composing key events in global search, header search, Home search, dialogs and the tool picker. |
| Search scrolling | Pointer selection and late result updates could pull a scrolled list back to the active result. | Preserve reading position during repaint; scroll the active result only for keyboard navigation. A new query starts at the top. |
| Search CPU work | Every query repeatedly normalized/tokenized static metadata and recalculated the same fuzzy distances across tools. | Cache derived metadata, invalidate it on edits (including in-place array edits), and reuse fuzzy distances within each parsed query. Result ranking is unchanged. |
| Music authoring idle work | Beat Maker, Piano and Composition Studio measured/updated playback UI every animation frame even when stopped. | Schedule visual playback frames only while playing and visible; cache the current playback elements and update once on pause/stop. Audio scheduling retains its own clock. |
| Music state ownership | Generic field snapshots could replay a different project's fields or restore an unwanted transient listening query. | Music authoring opts out of generic snapshots because projects already own persistence. Listening Music opts out of generic field restoration. |
| Messages refresh | Slow reads could overlap; former-chat archive/read completion could affect the current chat; polling continued while hidden. | Coalesce reads per conversation and list refresh, capture archive input, reject stale/unmounted/account-changed results, skip hidden UI polling and refresh when visible again. Notification delivery remains separate. |
| Mail lifecycle | A previous opening's status response could paint after a newer opening or account change. | Guard each opening by revision and account, including errors and subsequent folder/list steps. Destroy invalidates pending startup. |
| Shared output cleanup | Every child-list mutation scanned every output well, including unrelated playback/streaming changes. | Clean only newly added output wells and the well containing the changed nodes. Preserve template whitespace cleanup without a whole-tool rescan. |

## Evidence

- 64 focused checks passed: Files operations, search including cache invalidation, dialog/style contracts, Mail response races, Messages, shared motion and mobile continuity.
- 193 broader component, routing and registry checks passed, including import/render/input/teardown coverage for every registered tool. These use the DOM test environment, not physical device interaction.
- `tests/e2e/ux-audit.browser.mjs` passed at 320, 390, 768 and 1280px: player section spacing and dark glass contrast, Files single-tap/double-click behavior in three views, touch opening and folder navigation, keyboard Cancel, composition, replacing dialogs, a 360px keyboard-sized viewport, rapid file opens, output cleanup, search reading position, delayed Messages reads/chat switching and stopped/paused authoring frames.
- Existing Music, gesture and Assistant/Messages browser suites passed: playback/export, player morph including fallback/reduced motion, queues/seeking, long-press dismissal, scrolling, recipient typing and shared Assistant actions.
- Search results and scores matched the previous implementation for 189 queries. An isolated local run of 240 searches took 3,724ms before and 1,325ms after (about 64% less CPU time). This is a controlled local benchmark, not a phone/network guarantee.
- Unrelated output changes produced zero whole-tool output scans. Music authoring scheduled zero playback frames during the sampled stopped/paused intervals, while active playback continued to animate.
- Production build passed. Visual review used the real UI at phone width; previews and account-dependent browser tests used isolated fixture storage and simulated services.

## Scope limits

This audit does not claim measured field Core Web Vitals, physical iPhone/Safari behavior, battery savings, or live provider-account mutations. It verifies the shared paths and representative complex tools above; the all-tools component run checks lifecycle/render contracts rather than every possible workflow in every tool. Large authoring bundles and external provider startup remain distinct from immediate interaction feedback.
