# Toolbox Assistant — Tool Ecosystem

**Primary Modules:** [assistant-tools.ts](../../src/runtime/assistant/assistant-tools.ts), [loom-dev-env.ts](../../src/runtime/assistant/loom-dev-env.ts), [assistant-bridge.ts](../../src/runtime/legacy-bridge/assistant-bridge.ts)

---

## 1. Capability Groups

| Group | Tools | Scoping & Availability |
| --- | --- | --- |
| **Desktop & App Registry** | `get_desktop_state`, `list_installed_apps`, `discover_capabilities`, `search_store`, `launch_app`, `close_app` [confirm], `switch_workspace`, `update_setting` | Always available; reads authoritative `AppRegistry`, `WorkspaceManager`, `WindowManager`, and `SettingsService`. |
| **Files & Artifacts** | `search_files`, `read_file`, `write_file` [confirm], `create_directory`, `open_file_in_app`, `save_artifact`, `list_artifacts`, `read_artifact` | Always available; strictly enforced through `sdk.fs` HostBridge permissions. |
| **Loom Development** | `loom_list_projects`, `loom_create_project` [confirm on `overwrite`], `loom_inspect_project`, `loom_read_file`, `loom_write_file`, `loom_delete_file` [confirm], `loom_rename_file`, `loom_search_project`, `loom_check_project`, `loom_build_project`, `loom_run_tests`, `loom_run_script`, `loom_inspect_dependencies`, `loom_install_app` [confirm], `loom_open_in_studio` | Full 15-tool suite loaded automatically when development intent is detected or an active project exists (`loom_list_projects` and `loom_create_project` always discoverable). Backed by lazy-loaded canonical `LoomLanguageService`. |
| **Visuals & Inline Previews** | `draw_illustration`, `render_chart`, `render_html_preview`, `create_task_plan` | Always available; SVG sanitized via `sanitizeSvg`; HTML preview sandboxed in `srcDoc` iframe with strict CSP. |
| **Web & Live Chromium** | `browser_act`, `browser_extract`, `browser_screenshot`, `browse_web`, `browser_navigate`, `browser_scrape`, `browser_extract_images` | When `Use Browser` is toggled on, fetch/scrape tools are filtered out so live Chromium tools are used exclusively. |
| **Remote Linux** | `linux_exec` [confirm], plus `scope: "linux"` file tools | Subject to Linux backend availability and explicit confirmation. |
| **Developer Plugins** | Active built-in plugin engines (Chess, Music, Graphics, Sketch) | Dynamically injected from `sdk.system.plugins`; supports offline direct-intent fallback. |
| **Legacy Domain Bridge** | `load_tools`, `update_memory`, Notes, Calendar, Mind, Mail, Maps, Finance, Science, Documents, etc. | Lazily loaded on demand within a `22 KB` serialized schema byte budget; excluded during active Loom dev turns to prevent 64 KB gateway overflows. |

---

## 2. Execution Safety & Validation

* All JSON tool arguments are parsed defensively and type-validated before dispatch.
* Destructive or elevated actions require explicit user approval through the interactive confirmation bar (`Approve` / `Deny`).
* Unavailable services (e.g., Remote Linux offline, denied `fs:read`, missing Developer Studio entitlement) return honest structured `{ ok: false, error }` responses so the model never fabricates success.
