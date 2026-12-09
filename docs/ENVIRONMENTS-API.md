# Development Environments API (contract)

Authoritative contract between the Toolbox frontend and the Render API.
All HTTP routes require `Authorization: Bearer <Supabase access token>`.
Errors: non-2xx with `{ "success": false, "error": "<user-readable message>", "code": "<machine_code>" }`.
Codes: `unauthenticated`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `quota_exceeded`,
`provider_unavailable`, `provider_not_configured`, `invalid_request`, `not_running`, `unsupported`.

## Environment object
```
{ id, name, template: 'general'|'node'|'python'|'web', profile: 'basic'|'standard'|'advanced',
  status: 'creating'|'starting'|'running'|'stopping'|'stopped'|'error'|'deleting',
  statusDetail: string|null, provider: string, createdAt, updatedAt, lastActiveAt, lastStartedAt|null }
```
(timestamps are epoch milliseconds). Provider sandbox ids are never exposed.

## Routes
| Method + path | Body / query | Response |
|---|---|---|
| GET `/api/environments/config` | – | `{ provider, available, reason|null, profiles:[{id,label,cpu,memoryGb,diskGb,description}], templates:[{id,label,description}], limits:{maxEnvironments} }` |
| GET `/api/environments` | – | `{ environments: Env[] }` |
| POST `/api/environments` | `{ name, template, profile }` | 202 `{ environment }` (status `creating`; poll GET `:id`) |
| GET `/api/environments/:id` | – | `{ environment }` |
| DELETE `/api/environments/:id` | – | `{ ok: true }` |
| POST `/api/environments/:id/start` | – | `{ environment }` |
| POST `/api/environments/:id/stop` | – | `{ environment }` |
| GET `/api/environments/:id/usage` | – | `{ usage:{ runningSeconds, commands, terminalSessions, bytesWritten }, metrics: {cpuUsedPct?, memUsedBytes?, memTotalBytes?, diskUsedBytes?, diskTotalBytes?}|null }` |
| GET `/api/environments/:id/terminals` | – | `{ sessions: TerminalSession[] }` |
| POST `/api/environments/:id/terminals` | `{ name?, cols?, rows?, cwd? }` | 201 `{ session }` |
| DELETE `/api/environments/:id/terminals/:sid` | – | `{ ok: true }` |
| POST `/api/environments/:id/terminals/:sid/ws-ticket` | – | `{ ticket, expiresAt }` (single-use, 60 s) |
| WS `/api/environments/ws?ticket=…` | – | see below |
| POST `/api/environments/:id/processes` | `{ command, cwd?, timeoutMs? }` | `{ exitCode, stdout, stderr, durationMs, cwd }` |
| GET `/api/environments/:id/files?path=` | – | `{ files:[{name,path,kind:'file'|'directory',size,updatedAt}] }` |
| GET `/api/environments/:id/files/content?path=` | – | `{ path, content, encoding:'utf8'|'base64', size, updatedAt, etag }` |
| PUT `/api/environments/:id/files/content` | `{ path, content, kind?:'file'|'directory', ifMatch? }` | `{ file:{name,path,kind,size,updatedAt,etag} }`; **409 `conflict`** when `ifMatch` ≠ current etag |
| POST `/api/environments/:id/files/rename` | `{ from, to }` | `{ ok: true }` |
| DELETE `/api/environments/:id/files?path=` | – | `{ ok: true }` |
| GET `/api/environments/:id/files/stat?path=` | – | `{ file: {...} }` |
| GET `/api/environments/:id/files/search?q=&path=` | – | `{ files: string[] }` |
| POST `/api/environments/:id/files/upload` | `{ path, contentBase64 }` | `{ file }` |
| GET `/api/environments/:id/files/download?path=` | – | raw bytes (`Content-Disposition: attachment`) |
| GET `/api/environments/:id/previews` | – | `{ previews:[{port,url,expiresAt}] , detectedPorts:number[] }` |
| POST `/api/environments/:id/previews` | `{ port }` | `{ preview:{ port, url, expiresAt } }` (short-lived signed URL, safe for an iframe) |

Paths are POSIX paths relative to the environment workspace (`/workspace`); `..` escapes are rejected.

## TerminalSession
`{ id, name, status:'running'|'exited', cols, rows, exitCode:number|null, createdAt, lastActiveAt, attachedClients, cwd }`

## WebSocket protocol (JSON text frames)
Server → client: `{type:'ready', session}`, `{type:'replay', data:<base64 scrollback>}`,
`{type:'output', data:<base64>}`, `{type:'exit', code}`, `{type:'ping', at}`, `{type:'pong', at}`,
`{type:'error', message}`.
Client → server: `{type:'input', data:<utf8 string>}`, `{type:'resize', cols, rows}`,
`{type:'signal', sig:'SIGINT'|'SIGTERM'|'SIGHUP'}`, `{type:'ping', at}`.
Disconnecting never kills the shell; the session survives until deleted, the environment stops, or it idles out.
