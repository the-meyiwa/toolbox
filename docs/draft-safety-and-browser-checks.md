# Draft safety and browser checks

Video Editor keeps account-owned drafts on the current device. Signed-in accounts and the anonymous workspace have separate recovery slots. Saves compare revisions inside one IndexedDB read/write transaction, so competing tabs cannot both overwrite the same revision. Each editor serializes its own saves. A stale editor keeps its work open and offers a project download instead of replacing the newer draft.

Changing accounts closes the previous workspace and opens the new account's workspace. A pending edit is preserved as a recovery copy owned by the original account. Recovery copies never replace another tab's current draft. Older drafts without an owner remain in the database, but are not automatically assigned to the next account or displayed in its recovery notice. Storage unavailable/full errors do not count as successful saves. These safeguards do not provide cloud backup or survive clearing site data.

Mind retains the snapshot opened by an entity form. Before writing, it checks the account and latest revision. Independent record edits merge; competing changes to the same record, including deletion, produce a conflict. The form keeps its input, and the pending graph is retained on the error and, when available, in the original account's tab session storage. Failed saves do not increment the caller's revision. This is optimistic conflict protection over localStorage, not a cross-process database transaction.

Tile hover feedback uses fading outlines rather than lifts, zooms, pointer tilts or elevated hover shadows. Entrance, navigation, press and selected-state motion remain in place. Keyboard focus outlines remain separate.

`node scripts/browser-ci.mjs` launches an isolated Chromium profile and local Vite server, runs storage safety, tile hover, Stockfish, selected mobile routes, real touch interaction, and video import/edit/export/recovery checks, then closes the browser and server. Set `CHROME_PATH` when Chromium is outside its normal location. `BROWSER_CI_REUSE_SERVER=1` uses an already-running local server for development. Profiles are created outside the watched project directory.

The GitHub Actions browser job runs this same command on Linux. Its mobile route set covers Home, Tools, Mind, Video Editor, Code Tutor, 3D Lab, Cosmetics and Calendar at 320, 390 and 768 pixels. The touch suite additionally checks light/dark themes, reduced motion and desktop restoration. The export fixture is a small 720p sequence; it does not establish large-project or 4K performance.
