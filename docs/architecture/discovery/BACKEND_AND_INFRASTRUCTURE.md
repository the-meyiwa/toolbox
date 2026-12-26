# Backend, Networking & Deployment Infrastructure

## 1. Deployment Topology (`IMPLEMENTED`)

Toolbox uses a **three-plane deployment architecture** verified in `wrangler.jsonc`, `worker/index.js`, `vercel.json`, `render.yaml`, and `server.js`:

1. **Edge Plane — Cloudflare Workers (`wrangler.jsonc`, `worker/index.js`)**:
   * Serves the static Vite production bundle from `./dist` via the `ASSETS` binding.
   * Intercepts `/api/*` (`run_worker_first: ["/api/*"]`):
     * Handles `/api/storage/config` and `/api/storage/objects/*` directly at the edge against Cloudflare R2 (`env.FILES`, `worker/storage.js`).
     * Applies edge response caching (`public-cache.js`, 1h TTL) for eligible public JSON GETs.
     * Proxies all other `/api/*` requests to `env.BACKEND_URL` (Render), injecting `X-Forwarded-Host` and `X-Forwarded-Proto` so OAuth callbacks return to the public domain.
   * Executes a `*/10 * * * *` cron trigger (`scheduled()`) hitting `/health` on Render to prevent free-tier cold sleep.
   * *Note*: `vercel.json` remains in the repository as an alternate rewrite config forwarding `/api/storage/*` to `tlbox.app` and `/api/*` to Render.
2. **Application API & Signaling Plane — Render Docker (`render.yaml`, `Dockerfile.linux`, `server.js`, `server-handler.js`)**:
   * Runs Node.js (`server.js`) with HTTP API routing (`server-handler.js`), background workers (`startPushDispatcher()`, `startResearchWorker()`), and WebSocket upgrade handlers:
     * `/api/environments/ws` → Daytona Linux environment interactive terminal (`server-lib/environments/http-handler.js`).
     * `/api/linux/ws` → Legacy Linux PTY sessions (`server-linux-sessions.js`, disabled in production when `TOOLBOX_EXECUTION_PROVIDER=daytona`).
     * Root WS (`/`) → Yjs WebRTC topic pub/sub signaling server (`server.js:120-235`, max 256 KB payload, 30s ping/pong).
   * In local development, Vite's `toolbox-api-middleware` plugin (`vite.config.ts:44-78`) mounts the exact same `handleApiRequest` and WebSocket upgrade handlers directly onto the Vite dev server.
3. **Managed Cloud Services**:
   * **Supabase**: GoTrue Auth + PostgreSQL database (30+ SQL schema files in `supabase/`).
   * **Daytona**: Cloud Linux sandbox provisioning (`@daytona/sdk`, configured in `render.yaml:15-32`).
   * **AI Providers**: Gemini (`@google/genai`), OpenAI, and Anthropic routed server-side via `server-assistant.js`.

---

## 2. Verified Server API Surface (`server-handler.js`)

| Route Prefix | Handler / Responsibility | Auth Requirement |
| --- | --- | --- |
| `GET /health`, `/healthz` | Service health check (`server.js:44-51`) | Public |
| `/api/storage/config`, `/api/storage/objects/*` | Cloudflare R2 object CRUD, range streaming, HMAC signed URLs (`worker/storage.js`) | Supabase JWT or 60s HMAC signature |
| `/api/environments/*` + WS | Daytona Linux sandbox CRUD, exec, file listing, terminal WS (`server-lib/environments/`) | Supabase JWT |
| `/api/ide/*` | Workspace sync, file CRUD, `/api/ide/exec`, `/api/ide/exec/stream` (SSE), `/api/ide/exec/kill`, `/api/ide/processes` (`server-handler.js:258-501`) | Session / policy gated |
| `/api/assistant/*`, `/api/assistant/v2/*`, `/api/assistant/tasks` | AI chat streaming, provider status, web search, browser fetch/scrape/images, background research tasks (`server-assistant.js`, `server-research.js`) | Supabase JWT + quota/credits |
| `/api/browser/*` | Headless live browser session API (`server-browser-routes.js`, `server-browser.js`) | Supabase JWT |
| `/api/mail/*`, `/api/music/*`, `/api/maps/*` | Connected Mail OAuth/IMAP, Music, Maps & Place providers (`server-mail.js`, `server-music.js`, `server-maps.js`) | Supabase JWT / OAuth |
| `/api/payment/verify`, `/api/payment/webhook` | Flutterwave billing verification and webhook reconciliation (`server-billing.js`, `server-flutterwave.js`) | Webhook hash / JWT |
| `/api/filedrop/signal`, `/api/filedrop/poll` | Peer-to-peer FileDrop signaling (`server-handler.js:503-637`) | Room token |
| `/api/automotive/*`, `/api/link-preview` | Automotive specs lookup and URL metadata preview | Public / rate-limited |

---

## 3. Browser-Only vs Backend-Dependent Capabilities

* **100% Browser-Local (Works Offline)**: Core Desktop & Standard shells, Window/Workspace managers, `VfsService`, `IsolatedStorageService`, `AppRegistry`, `PermissionService`, `InteropService`, Developer Studio (editor, sandbox preview, worker test, `.tbapp` packaging/import, local install), Calculator, Text Editor, Code Editor, and most client-side Store tools (PDF, FFmpeg WASM, OCR, QR, JSON, etc.).
* **Requires Backend Infrastructure**: Cloud Authentication (Supabase), `/Online` Cloud Files (Cloudflare R2 + Supabase), AI Assistant & Live Browser (Render + AI APIs), Remote Linux Environments (Render + Daytona), Mail/Music/Maps/Push/Billing, and Yjs Spaces signaling.

---

## 4. Backend Limitations Relevant to a Future Compiler & Registry

1. **No Server-Side Package Registry**: There is no `/api/packages` or `/api/marketplace` backend; Store publishing is currently browser-local (`localStorage`).
2. **No Server-Side Compiler Service**: While `/api/ide/exec` and Daytona Linux sandboxes exist for remote execution, Render runs on a free/stateless Docker plan with no persistent disk (`render.yaml:8-10`). A browser-native compiler (TypeScript or WebAssembly) avoids cold starts, latency, and Render compute limits, while Daytona sandboxes can optionally host heavy server-side builds.
3. **No Server-Side Developer Entitlement Verification Endpoint**: `EntitlementService` has `applyServerSnapshot()`, but no dedicated `/api/entitlements` endpoint is wired in `server-handler.js` yet (**PARTIALLY IMPLEMENTED**).
