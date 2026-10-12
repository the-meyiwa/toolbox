# Files contract and rollout

The filesystem remains authoritative. Assistant and file-surface saves use the same Files actions; Recent owns recoverable unsaved previews. No generated preview is automatically added to Files.

## Identity and ownership

File references contain a permanent ID, owner, content revision, and advisory location/path. Rename preserves the ID and content revision; edits create a new content revision. Transfers between Online and Offline preserve identity. Online cached paths include the account and ID, allowing duplicate names without collisions. New local files carry their creating account (or anonymous owner). Legacy unowned local files remain browser-local for compatibility; they are not silently reassigned to an account.

## Saving and conflicts

The shared native dialog offers On this device and, when signed in, Online. Only a verified online acknowledgment displays Saved online. Failed online writes retain local bytes and expose Retry online save in Files. A network retry reuses the pending preview identity. A conflict refuses automatic retry or overwrite; local bytes remain available to preview/download/save as a separate file.

Apply the additive **supabase/files.sql** migration before releasing these changes. Its account-owned RPC compares the server timestamp under a transaction lock, supports idempotent retry tickets, and guards upgraded files against direct legacy update requests. Older rows remain readable and acquire the new contract on their next successful save. Without this migration, online writes fail clearly and preserve their local copy; there is no unsafe upsert fallback.

Definitively rejected uploads are cleaned up. Uploads with an uncertain metadata outcome are preserved to avoid deleting an object that may have been committed. Server garbage collection of those uncertain uploads and previous immutable object versions is a separate operational task; this client does not claim to have a remote object-collection service.

## Unsaved previews

Recent retains Assistant previews in IndexedDB for seven days, bounded to 100 drafts / 100 MB per account. Reload and task continuation resolve those same references. Its visible in-memory recent list remains bounded to 24 items. Expired/evicted references fail explicitly. Small previews can use a localStorage fallback when IndexedDB is unavailable; larger previews require IndexedDB. These drafts are device-local, not cross-device saved Files.

## Reading

files.read reuses document, workbook and PDF parsers. It returns paragraph, line, sheet/row or page locations, explicit partial-reading notices and continuation fields. Multi-sheet workbooks require a sheet selection. Input is bounded to 20 MB; extracted output to 100,000 characters per call; PDF requests to ten pages; spreadsheet requests to 500 rows and 80 columns. Unsupported formats and scanned PDFs do not produce invented text. textRef lets downstream actions consume the extracted portion. Direct document/data workflows refuse partial sources unless the person selects the extracted portion explicitly.

Tests exercise stable rename references, account isolation, draft recovery and expiry, real DOCX/XLSX parsing, duplicate online names, stale cloud writes, uncertain-response retry, and PostgreSQL revision enforcement. The isolated assistant-capabilities fixture verifies destination choice and browser reload recovery without production writes.
