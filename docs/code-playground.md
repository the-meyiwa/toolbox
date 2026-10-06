# Code Playground

An in-browser IDE for students building apps. Everything runs client-side; workspaces are
stored in IndexedDB (`toolbox-code-playground`) and autosaved as you type.

## Layout

| Path | What it is |
| --- | --- |
| `js/tools/code-playground.js` | Tool entry: landing page (templates, workspaces, import ZIP/folder/GitHub/Toolbox Files) and IDE mounting |
| `js/lib/playground/ide.js` | The IDE: explorer, tabs, editor, terminals, preview, problems, palette, menus |
| `js/lib/playground/shell.js`, `commands-*.js`, `git.js` | The terminal shell and its commands |
| `js/lib/playground/agent.js`, `ide-assistant.js` | The coding agent (Gemini function calling) and its panel |
| `public/playground/*-runtime.js` | Language workers (Node, Python/Pyodide, C/C++/JSCPP, SQLite/sql.js, Lua/wasmoon) |
| `public/pg-sw.js` | Service worker that gives workers synchronous `input()` / `cin` |
| `public/vendor/{codemirror,jscpp,typescript,prettier}` | Vendored editor, C++ interpreter, compiler and formatter |
| `css/code-playground.css` | All playground styles (own Dark/Light modes, `.cm-s-toolbox` editor theme) |

## Languages

- **JavaScript / TypeScript / JSX**: Node.js emulation in a worker: CommonJS + ESM, `fs`, `readline`, `http`,
  built-in `express`/`cors`/`dotenv`/`morgan`, npm packages from esm.sh, and a vitest/jest-compatible test runner.
- **Web**: live preview in a sandboxed iframe. Multi-file HTML/CSS/JS, React/Vue via esm.sh, a Vite-style compile-error overlay,
  and `fetch('/api/…')` routed to a Node/Express server running in the terminal.
- **Python**: Pyodide with interactive `input()`, `pip install` (micropip), and matplotlib figures shown in the terminal.
  `pytest` falls back to a built-in runner when it can't be installed.
- **C / C++**: `g++`/`gcc` check the program with real GCC on Wandbox when online, and `./a.out` runs it:
  - Programs that read input run in the JSCPP interpreter ([thatcrazydave/JSCPP](https://github.com/thatcrazydave/JSCPP)), so `cin` works interactively and plain C (structs, `malloc`, `scanf`, `fgets`) runs too.
  - Programs that use features JSCPP lacks (classes, templates, many STL algorithms) run on real GCC.
  - The engine can be forced from the status bar.
  - `public/vendor/jscpp/VERSION` records a local patch: `getline` no longer echoes its input.
- **SQL**: `sqlite3` with `.read`, `.tables`, `.schema`, `.mode`, `-csv`/`-json`/…; database files persist in the workspace.
- **Lua**: 5.4 via wasmoon.
- **PHP**: PHP 8.3 WebAssembly in a worker, using WordPress's official PHP WASM packages pinned to 3.1.57. Multi-file scripts, includes, argv, piped STDIN, syntax checking and workspace output files work. The template is a script workspace; Composer, persistent HTTP serving, native extensions and external databases are not supported.
- **Machine learning**: Classification and regression starter workspaces use real scikit-learn training in the existing Pyodide worker. The Run button or terminal command `ml pipeline.py` shows a Pipeline panel. Stages, measured metrics and progress arrive from running code. Data preparation fits only training data; evaluation uses a held-out split; model coefficients and scaler parameters are exported to results/model.json.
- **Other languages** (Java, Go, Rust, Ruby, C#, …): compiled remotely on Wandbox.

## Terminal

The terminal is a POSIX-like shell with pipes, redirection, `&&`/`||`, globbing, env vars, aliases, history and tab completion.
Type `help` for the full list. It includes:

- File and text tools: `ls`, `cd`, `cp`, `mv`, `rm`, `find`, `grep` (BRE/ERE), `sed`, `sort`, `uniq`, `wc`, `diff`, `zip`/`unzip`, and more.
- Language and build tools: `node`, `npm`, `npx`, `vite`, `vitest`, `tsc`, `prettier`, `python`, `pip`, `pytest`, `g++`, `make`, `sqlite3`, `lua`.
- Networking: `curl` (localhost reaches your server) and `wget`.
- Git: `git`, with GitHub push, clone and pull.

## Coding agent

Signed-in users get an agent (Agent / Ask modes) that can:

- plan its work;
- list, read, write, edit, move and delete files;
- search code;
- run terminal commands;
- read Problems;
- open the preview and click or type in it.

Every change is checkpointed, so you can review diffs, revert a single file, or undo all of a request's changes.
Requests go straight to Gemini when the user has saved their own key. Otherwise, or as soon as that key runs out of quota, is rate limited or stops responding, they go to the multi-provider gateway at `/api/assistant/v2/chat` (Supabase-authenticated) in `code` mode. It tries Gemini, then OpenRouter, OpenAI, Groq and DeepSeek, using whichever of those the server has keys for. A step that fails partway is retried, and the chat notes which model took over.

## Testing

- Unit tests: `node --test tests/unit/playground-*.test.js tests/unit/code-playground-ide.test.js`.
- Browser harness: run `node tests/browser/playground-server.mjs 4173`, then open
  `http://127.0.0.1:4173/tests/browser/playground.html`.
  - Optional environment variables `PG_PYODIDE_DIR` and `PG_SQLJS_DIR` serve local runtime copies,
    which the page uses when you add `?cdn=pyodide=/cdn/pyodide/&cdn=sqljs=/cdn/sqljs/`.
  - `POST /__mock/agent` queues scripted Gemini-style responses. The harness serves them as the gateway's streamed replies, so the agent can be tested offline.

## PHP and machine learning resource limits

Execution stays on the user's device. Toolbox serves the small worker files; PHP binaries come directly from pinned esm.sh/jsDelivr URLs, and Python packages come directly from the existing Pyodide CDN. Neither feature adds a server execution endpoint or a compiler fallback. Loading is lazy and uses browser HTTP caching.

A workspace accepts one PHP/ML job at a time, with at most 2000 files / 32 MB of input. PHP runs stop after 60 seconds (including download) and use a 128 MB PHP memory limit and a 20-second PHP execution limit. ML jobs stop after five minutes. Stop training / Ctrl+C terminate the worker; a stopped Python worker is discarded and recreated on the next run. Closing a terminal or the IDE also releases its Python worker. Pyodide supports scientific packages and pure Python wheels, not CUDA or native TensorFlow/PyTorch wheels.

Custom Python pipelines use `from toolbox_pipeline import stage, metric, progress`: wrap work in `with stage("Train"):`, send measured `metric("Loss", value)`, and report actual `progress(epoch, epochs)`. Exceptions mark the active stage failed; interruption marks it stopped. Worker-side event throttling and panel rendering at at most 12.5 updates/sec bound UI overhead. Histories hold at most 100 samples for each of 24 metrics and 32 stages. View log opens the correct terminal; Stop training targets that pipeline's own process.

New modules: ml-templates.js, ml-pipeline.js, runtime-limits.js; worker: public/playground/php-runtime.js. Regression tests: tests/unit/playground-php-ml.test.js. PHP API reference: https://developer.wordpress.org/playground/developers/architecture/php-wasm-packages/ (official packages).
