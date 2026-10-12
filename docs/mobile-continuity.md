# Mobile continuity and suggestions

Phone discovery, navigation, menus and Assistant capability discovery share `registry/mobile.js`. Code Playground exposes its coding assistant and workspace selection. Architecture Editor, Container Planner, 3D Lab, UML Diagram, Flowchart to Code, Logic Lab, Algorithm Lab, Video Editor, Ledger and Podium authoring are desktop interfaces; their saved outputs remain accessible through Files. Smaller operations such as video trimming retain their existing phone interfaces.

The mobile player uses one compact row in the header or floating above the bottom safe area. Floating controls stay available; header controls retain their reveal and idle fade behavior. Seeking extends the artwork field by 24px. Controls retain 44px targets. Title contrast requires a stable shade for 1.8 seconds and interpolates over 1.8 seconds.

Tool transfers use `toolbox.receive` and exact resource references. The action waits for destination acceptance and distinguishes that acknowledgment from conversion or saving. Independent interface actions can mount tools that use the executor, while writes and task journals retain their serialized cross-tab lock. Menus use shared compatible-tool actions and a searchable chooser. Attachment overflow buttons, keyboard menus and touch holds use the shared file surface; native text editing stays separate.

Usage learning is account-scoped on this device, bounded, and can be paused or cleared in Preferences. Completed work weighs more than a visit, with a 30-day score half-life. Favorites retain their explicit order. Search receives a small preference boost without replacing semantic matching. Assistant starter suggestions can use frequently used tools. Suggested tools can be dismissed from their menu.

Text placeholder learning is separately opt-in. It retains up to six trailing words in a normal text-tool textarea, capped at 80 characters, for 30 days. Private fields, mail, messaging, code and Assistant inputs are excluded. It never inserts a completion into entered text. Persistent labels remain independent of suggestions.

Activities retain a safe resume route and source tool. Notes restores its selected note locally. Shared tool drafts restore their fields, files, options and scroll positions through the existing tool-state store. Only activities backed by remote work are published for account continuation: supported shared drafts, Study, Assistant and online Playground workspaces. Other activities remain local. This browser feature does not register native Apple Handoff activities or synchronize the system clipboard.

Code Playground's workspace save-location preference selects Offline or Online. Local recovery is retained for either choice. Online snapshots use the existing workspace outbox, preserving project paths, binary assets and Git objects. Explicit online Save to Files exports one ZIP to preserve the project structure; offline Save to Files retains a project folder. Conflicts preserve local work rather than overwrite another device. The existing `supabase/workspace.sql` infrastructure is required.

Versioned Files saves require the additive `supabase/files.sql` migration. Its function and revision guard were verified in the production dashboard on 2026-10-12. Upload acknowledgments, conflict detection and recoverable previews are documented in `files-contract.md`.
