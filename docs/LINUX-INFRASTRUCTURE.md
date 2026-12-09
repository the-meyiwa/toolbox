# Toolbox Remote Linux Infrastructure Assessment & Architecture

## 1. Architecture Overview

```text
  Toolbox Browser Client (xterm.js + CodeMirror 6 + File Manager)
         │  HTTPS / WSS
         ▼
  Cloudflare Worker (worker/index.js) — edge static delivery + uncached /api/* proxy
         │
         ▼
  Render Node Gateway (server.js + server-handler.js)
         ├── Authentication: Supabase Bearer JWT verification (authenticatedUser)
         ├── Session Gateway: server-linux-sessions.js
         │     ├── Control mode A (Render Docker): per-user persistent workspace on /var/data
         │     │     └── server-linux-pty.py (Python 3 stdlib pty/termios/setrlimit -> /bin/bash)
         │     └── Control mode B (Worker Fleet): delegates /api/linux/* via
         │           TOOLBOX_LINUX_WORKER_URL + X-Toolbox-Worker-Secret
         └── AI Gateway: server-assistant.js (/api/assistant/v2/chat SSE + tool calls)
```

## 2. Honest Assessment of Render Infrastructure Capabilities & Limitations

1. **What existing Render infrastructure (`toolbox-signaling`) supports well**:
   - WebSockets with persistent TCP upgrade on `server.js` (`/api/linux/ws`) and `/health` probing.
   - Docker deployments (`Dockerfile.linux`, `render.yaml`) supplying genuine Ubuntu/Debian Linux userspace tools (`bash`, `python3`, `node`, `npm`, `git`, `curl`, `jq`, `ripgrep`, `build-essential`).
   - Render Persistent Disks (`/var/data/toolbox-workspaces`) that survive server deploys and process restarts.
   - Zero C++ native build fragility (`node-gyp` / `node-pty` avoided by using Linux kernel PTYs via `server-linux-pty.py` using Python stdlib `pty`, `termios`, `fcntl`, `resource`).

2. **Honest limitations on Render Web Services**:
   - Render Web Services run as a single container without Docker-in-Docker or privileged Linux user namespaces, so **nested VM/container spawning or multi-tenant `bubblewrap` inside one Render Web Service is generally unavailable or restricted**.
   - Without kernel container isolation between tenants on a single Render instance, two users executing arbitrary code share the container kernel and UID unless delegated to isolated workers.
   - On Render's free tier, instances sleep after ~15 minutes of inactivity and disks are ephemeral; persistent disks require a paid Render instance type.

3. **Security & Isolation Model Implemented**:
   - **Caller Identity & Authorization**: All `/api/linux/sessions/*` and `/api/linux/workspace/*` endpoints strictly verify a Supabase JWT via `authenticatedUser(request)` in production (`NODE_ENV=production`). Local development permits loopback same-origin requests unless `TOOLBOX_LINUX_LOCAL_DEV=0`.
   - **Per-User Workspace Separation & Ownership Checks**: Workspaces live under `<TOOLBOX_LINUX_WORKSPACES_ROOT>/<sha256(userId)>/workspace`. Path resolution rejects `\0`, `..`, and symlinks escaping the user's workspace root. Session records check `session.ownerUserId === user.id` on every GET, EXEC, WS ticket issue, and DELETE (`404` returned to non-owners).
   - **Zero Host Secret Exposure**: `server-linux-pty.py` and `execInWorkspace` construct a clean POSIX environment (`HOME`, `PWD`, `TERM`, `PATH`, `LANG`, `PS1`) and **never** inherit `process.env` secrets (`SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, payment keys, etc.).
   - **Single-Use WebSocket Tickets**: Clients mint a 60-second, single-use opaque ticket via `POST /api/linux/sessions/:id/ws-ticket` before opening `/api/linux/ws?ticket=...`, keeping raw Bearer tokens out of WebSocket query strings.
   - **Resource Quotas**: `RLIMIT_CPU`, `RLIMIT_FSIZE`, and `RLIMIT_NOFILE` bounds, max concurrent sessions per user (`TOOLBOX_LINUX_MAX_SESSIONS=4`), command timeouts, 512 KB exec output cap, 128 KB scrollback cap, and idle detached session reaping.
   - **Multi-Tenant Remote Worker Scaling**: Setting `TOOLBOX_LINUX_WORKER_URL` + `TOOLBOX_LINUX_WORKER_SECRET` switches Render seamlessly into an authenticated control-plane gateway forwarding per-user workloads to isolated worker hosts/containers (e.g., Fly Machines, Firecracker microVMs, or dedicated Docker hosts).

## 3. Browser & Safari Compatibility
- WebSockets (`wss://`), `xterm.js` canvas/DOM renderer, `ResizeObserver`, and CodeMirror 6 run natively in modern Chrome, Firefox, Edge, and **Safari (macOS & iOS)** without `SharedArrayBuffer` or Cross-Origin Isolation headers (`COOP`/`COEP`) that browser WebContainers require.

## 4. Graphical Linux Applications (Architectural Evaluation)
- Streaming X11/Wayland GUI apps (Xvfb + x11vnc + noVNC/WebSockets or Selkies WebRTC) is feasible in the same Docker/worker model by exposing a dedicated `/api/linux/display/:sessionId` WebSocket tunnel when a container includes `xvfb` + `x11vnc`. It is intentionally deferred until after the core terminal, editor, file, and AI workflows stabilize.
