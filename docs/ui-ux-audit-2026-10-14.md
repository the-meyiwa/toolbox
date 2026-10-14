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
