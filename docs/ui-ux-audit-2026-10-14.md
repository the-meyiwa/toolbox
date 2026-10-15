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

## Deeper follow-up

The second pass traced production imports, exercised 3,000 real files in isolated IndexedDB storage, and checked all 180 public routes at 320, 390 and 1280px. Account-gated and desktop-only routes include their sign-in/availability behavior; this does not imply every authenticated workflow was exercised by the catalogue sweep.

| Area | Finding and implementation |
| --- | --- |
| Initial download | Home eagerly included the Notes editor, file viewer and Files view. Shared file capabilities now live in a small metadata module; Notes search uses the canonical Notes store; workspace search and Files UI load on demand. Existing capability exports remain compatible. |
| Slow Files navigation | A Files module arriving after navigation must not mount over a newer page. Use the existing navigation revision, a brief accessible loading state, and guarded mounting/error recovery. Clear its obsolete loading DOM on departure. |
| Large collections | Synchronous directory and stat calls rebuilt and scanned the entire file index. Derive directory/path/id/name maps once per metadata revision; invalidate on writes, deletions or changed fallback data. Ownership is checked on every lookup. |
| Initialization | A second initialization call could finish while the first was still hydrating files. All concurrent callers now await the same initialization job. |
| Files refresh | Add an accessible icon button beside folder navigation on mobile and desktop. Offline refresh rereads authoritative IndexedDB metadata, including external additions/deletions, while preserving concurrent writes. Online refresh retries the existing account listing. Preserve folder/search/selection/scroll, disable the button while loading, and coalesce repeated requests. |
| Online loading state | Live testing on the signed-in production account revealed a missing cloud icon that printed `undefined` during loading. Use the shared cloud icon for loading, empty-online and retry actions. |
| PDF lifecycle | Closing a preview now aborts downloads/loading/rendering, disconnects its observer and releases canvases. Render visible pages sequentially rather than starting large concurrent canvases. Earlier pages can paint while later placeholders are still being prepared. |
| Shared PDF cleanup | pdf.js 6 removed document-level disposal. Adapt the shared loader to its loading-task disposal API and preserve the document cleanup contract used by existing viewers/converters/workspaces. Cleanup is idempotent and failed opens also release their task. |
| Document frames | Disconnect sizing observers for removed frames; ignore detached-frame sizing and avoid restyling documents on unrelated root-class changes. Theme changes still update their appearance. |
| Desktop toolbar | Changes to unrelated streaming output or playback clocks no longer serialize and mirror a tool's menu. Discovery, command forwarding, selected state and menu removal continue to work. |
| Narrow music authoring | Piano's scale selector and Composition Studio's mixer fields extended beyond their panels at 320px. Allow fields to shrink within their containers and stack mixer labels on mobile. |

### Follow-up evidence

- The production entry fell from 1,510.94kB to 1,154.61kB; gzip fell from 486.06kB to 370.85kB, about 24% less initial JavaScript. Browser network checks confirm Home does not download Files, file-viewer or Notes editor chunks before they are needed.
- In the same isolated Chromium benchmark with 3,000 files, 120 directory reads fell from 950ms to 58ms (about 94% less time); 300 stat lookups fell from 1,570ms to 1.2ms. These are local measurements, not field/device speed guarantees.
- The full catalogue sweep completed 540 route checks without browser exceptions. Its only final geometry flag concerned hidden source controls whose coordinates are mirrored into a scrollable desktop toolbar. Correcting the visibility check and rechecking the affected route plus changed shared routes produced 30 clean checks. The added refresh button subsequently passed three production layout checks at 320, 390 and 1280px.
- Real-browser stress checks cover metadata/account invalidation, returned-metadata mutation protection, writes during refresh, external IndexedDB additions/deletions, online rename refresh without uploading, overlapping refresh presses, toolbar command forwarding, cancelled PDF downloads and actual multi-page PDF rendering/closing. Closing one document preserves another open document; reopening after an invalid document succeeds.
- Production browser checks hold the Files module request to simulate a slow connection, navigate to Calculator, release the old request, and verify Calculator remains active. Repeated Files/Home navigation and phone-width geometry also pass.
- The earlier interaction suite passes again at 320, 390, 768 and 1280px, including single-tap Files, fullscreen Music spacing, dialogs, search reading position, Messages races and idle authoring frames. Manual browser review confirms the narrow Piano and mixer layouts and one-tap folder/file opening in the large collection.
- The final 252 focused/component/routing tests and production build passed, including the refresh addition. The all-tool lifecycle checks preserve existing render, input and teardown behavior.

## Notebook, connected Music and mobile motion

- Renamed the public Notes tool to **Notebook**, preserving its existing tool ID, storage, links, settings, folders, rich writing, assistant actions and Trash. `#notebook` is also an alias. New installations start empty.
- **New…** offers Note, Checklist, Reminder list, Reminder and Journal entry. Reminders include completion, local date/time, flags, priorities and daily/weekly/monthly alerts. Today includes overdue reminders; Scheduled, Flagged, Completed, Checklists and Journal are shared library views. Untitled reminders survive leaving the editor.
- A checklist or reminder list automatically shows completion beneath its title. Insert **Progress Bar** from the toolbar or slash commands; choose checklist completion or a manual percentage, and bar/ring/percentage presentation. The first explicit progress block controls the list presentation. Code examples do not count as tasks or override progress. Blocks survive saving and reopening without saving their form controls as text.
- Journal entries have an editable date, optional mood, optional writing prompts, chronological grouping and automatic dated titles until the title is edited. Prompts are inserted only when chosen. Copy/export/print include reminder fields and journal metadata. Notebook's interior remains still, apart from slow button highlight transitions.
- Reminder alerts derive from canonical Notebook records and share Toolbox's existing reminder clock and notification bell. Completion, deletion and Trash cancel pending alerts; changed dates reset delivery state. Supported browsers lock delivery across tabs. These are device-local reminders: the open app checks every 30 seconds and when it returns. Closed-app push delivery requires a server scheduler and is not represented as Apple Reminders sync.
- Corrected mini-player text contrast using the rendered fill, visible glyph bounds and actual gradient rotation. Retained the 1.8-second ink fade, slowed the field to 22 seconds, and resample when a paused seek finishes its fill transition.
- Moved the fullscreen favorite/playlist group beside the title on the right. Mini players no longer expose a video frame. Video displays only in the fullscreen player; the provider remains mounted for audio when it closes.
- Fixed YouTube playlist entry mapping: playlist-entry IDs are distinct from video IDs. Added pagination and a retry state instead of reporting failed requests as an empty playlist. This requires the backend release as well as the frontend release.
- Disabled Spotify SDK media-session ownership so Toolbox alone supplies native position/duration in seconds. Updated duration and play-state changes immediately and clear stale unknown durations. Physical iPhone Now Playing verification is still required.
- Safari web-app status metadata follows the resolved light/dark theme before first paint and on theme changes. The page background also fills overscroll/safe-area space. Installed-app OS chrome requires an iPhone check and may need closing/reopening the app.
- Failed imports after a deployment now offer an explicit **Reload Toolbox** action immediately and check for a new release. Reload preserves the route; there is no forced refresh that could discard work.
- Shared mobile page/tool entrances reach their final frame before cleanup. Direct links and tool-to-tool openings have motion, loaded workspaces settle in, Home/Tools avoid prolonged child cascades, and fullscreen player transitions finish before a requested reversal. Reduced motion and restrained desktop behavior remain intact.

### Additional verification

- Notebook editing, blank new notes, reminder completion, progress persistence and dated journal entries pass at 320, 390 and 1280px in both light and dark themes.
- Real browser tests inspect intermediate mobile opening frames and final layout across Home, Tools, Calculator, Notebook and Files, plus rapid navigation, reduced motion and desktop behavior.
- The player motion and general interaction regression suites continue to pass, including Files in all three layouts at 320/390/768/1280px and the existing dialog, search, Messages and idle authoring checks.
- Focused domain, provider, action, routing, CSS and all-tool lifecycle checks: 279 passed, plus 42 final focused checks after the last menu and data-protection changes.
- The final production loader test verifies that a failed module download offers an update, preserves the requested route during explicit reload, and cannot mount Files after navigating away. The final mobile catalogue sweep checks all 180 public routes at 390px with no exceptions or geometry findings.
- Button menus allow the next deliberate tap immediately; long-press menus retain their held-finger guard and outside-tap consumption. Notebook's New… picker also passes actual touch-opening checks on phones.
- All 12 long-press/selection/scrolling cases pass, including outside dismissal consuming the touch, click and label default action. Fullscreen video retains its provider host when scrolling and clips against its own viewport. Stationary video schedules zero layout frames. Under 4x CPU throttling, first phone feedback was 154ms and the largest measured opening frame gap was 84ms; these are local browser measurements, not a physical-iPhone frame-rate guarantee.
- Notebook protects unreadable saved data instead of treating it as an empty notebook and overwriting it.
# Follow-up: floating surfaces, continuity and Assistant identity

- Mobile floating playback no longer subtracts a 76px band from the entire workspace. It reserves scroll clearance, keeps Notebook full-height, and moves the New action above the actual player footprint. Installed-app navigation and keyboard clearance use measured geometry.
- Notebook no longer renders word/character/reading counts or runs their whole-document conversion on each input. Its obsolete preference is removed.
- Tapping the song or artwork opens the shared fullscreen player from any page, preserving the route and focus. Header seeking remains available in playback actions. The player module is prepared before the first tap.
- Player entrances use independent surface, artwork, title and control transforms instead of whole-page snapshots or animated clipping. The moving background uses broad gradient fields without a large blur filter; page entrances and tab indicators use compositor transforms. This targets high-refresh devices, but does not promise 90fps on 60Hz displays or claim physical iPhone measurements.
- Shared mobile swipe dismissal starts only from headers/handles, ignores controls and text editors, preserves content scrolling, settles cancelled drags, consumes the release click, honors reduced motion and the swipe preference, and cleans up on removal. Connected surfaces include context menus, settings, Notebook panes, fullscreen playback, dialogs, notifications, file actions and Assistant/automation overlays.
- Music library writes patch the affected records and keyed rows rather than emptying/refetching every list. Stable page/status containers and retained indicators preserve artwork, scroll and focus. Files keeps its existing preview until new data is ready and rejects obsolete preview results. PDF saves buffer page rendering and keep editable lines across repeated saves.
- Assistant uses one shared monochrome handyman mark across its tool, Messages, embedded assistants, files, menus, settings, Playground, study, automation actions and guide references. Generic stars unrelated to Assistant retain their own meaning.

Validation: production build passed; the new browser suite passed at 320/390/768px plus desktop/reduced motion, including cancelled/committed drags, protected seeking, in-place library removal and two consecutive PDF saves. Existing music authoring/listening, mobile pages, long-press and player/search/keyboard regressions passed. Full automated run: 1,529 passed, four skipped, with an outdated Spotify expectation and a contended anatomy timing assertion subsequently resolved in a passing 38-test isolated run. The isolated 4x CPU check measured 173ms feedback and a 67ms maximum animation-frame callback gap; stationary video scheduled zero layout frames. These callback measurements are not a physical display FPS measurement.

## Implemented: shared mobile viewport stability

Status: implemented in the coordinated 15 October release. Browser simulations pass; physical iPhone Safari and Home Screen validation remains necessary.

Treat this as a shared-shell and interaction audit across both ordinary Safari tabs and the installed Home Screen web app. Inspect existing viewport, focus, scrolling and gesture primitives before changing individual tools.

- **Zoom:** remove accidental focus zoom and persistent zoom after closing inputs; check double-tap behavior, text sizing and focus restoration. Preserve intentional pinch zoom and accessibility text scaling.
- **Keyboard:** keep active fields, carets, Send/Save actions and relevant controls visible. Test opening, closing, switching fields, dictation/composition, multiline input, restored focus and orientation changes. Eliminate page jumps, stale viewport heights and blank bands after dismissal.
- **Browser chrome and safe areas:** account for expanding/collapsing Safari bars, the status bar, home indicator, landscape and installed-app differences. Navigation, mini players, full players, dialogs and sheets must use consistent visible-viewport geometry.
- **Scrolling and touch:** audit nested scroll regions, scroll locking/restoration, overscroll backgrounds, long-press text selection, drag intent and outside-menu taps. Native content scrolling must coexist with sheet dismissal without ghost clicks or stuck surfaces.
- **Continuity:** verify back/forward navigation, returning from another app, rotation and interrupted gestures retain drafts, reading positions, player state and usable focus without an obvious refresh.
- **Physical-device validation:** reproduce and verify on a real iPhone in Safari and Home Screen mode, in light/dark themes and portrait/landscape. Prioritize Assistant/Messages composers, Notebook, Files, search, settings, menus and both music player surfaces. Responsive Chromium checks supplement this work; they do not establish Safari correctness or physical frame rate.

Acceptance: repeated input focus and dismissal must leave the page at its intended scale and position; actions remain reachable with the keyboard open; closing it restores usable space; browser-bar changes leave no blank or overlapping layout; scroll and gestures remain usable after navigation or interruption.

## Implemented: curated avatars restricted to the owner's two accounts

Status: implemented and the approved production migration installed. Database tests enforce the exact two-account boundary, including exclusion of the third general owner.

- Only the owner's two accounts may search/select users, upload avatar artwork, write/edit its caption, assign multiple avatars to a user, or revoke assignments. Use an explicit two-account avatar-manager allowlist with the existing authenticated identity; general owner, admin, trusted-user or private-tool status must not independently confer avatar management rights.
- Confirmed avatar-manager accounts: `meyigbenee@gmail.com` and `meyigbenee@icloud.com`. The third account in the general owner configuration is excluded from avatar management.
- Enforce the restriction in the backend/database and storage operations, as well as the admin interface, using the authenticated account identity. Hiding controls alone is insufficient. Resolve the confirmed accounts to verified identities when implementing the allowlist. Do not change unrelated owner/admin permissions as part of this restriction.
- Assignments are manual and scoped to selected users. Each user may choose from existing default avatars and their own assigned library, with the owner's caption beneath each avatar. Assignment does not automatically change the user's selected avatar.
- Other users cannot upload custom avatars, assign avatars to themselves or anyone else, edit owner captions, or browse another user's assigned library. Selecting an avatar must verify that it is a default or belongs to the caller's assigned library.
- Books Library author attribution will resolve the author's current account avatar through the shared profile identity; it will not introduce a separate author-avatar upload path.

## Coordinated implementation checkpoint — 15 October

The registry now contains 183 tools, including Books Library and daily Sudoku. The [release checklist](release-plan-2026-10-14.md) records mobile gestures, Messages dismissal, memory ownership, model defaults, token-priced credits, image processing and production migration checks. The [Assistant execution audit](assistant-cost-audit-2026-10-15.md) lists every tool and its cheapest existing execution path. Full suite: 1,445 passed, four skipped, no failures. Mobile/desktop browser checks passed; no physical iPhone or 90fps claim is made.
