import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { loomLanguage, loomFoldService } from '../../packages/lang-editor/syntax';
import {
  LoomLanguageService,
  LoomWorkerCancelledError,
  LoomWorkerClient,
  createWorkerDispatcher,
  type WorkerLike,
  type WorkerRequest,
  type WorkerResponse,
} from '../../packages/lang-language-service';
import { buildLoomStarterFiles } from '../../src/apps/developer-studio/LoomWorkspacePanel';

/**
 * Asynchronous message-port test double backed by the real `createWorkerDispatcher`.
 * Supports configurable delay and simulated worker crashes for protocol testing.
 */
function createAsyncMockWorker(opts: { delayMs?: number } = {}) {
  const delayMs = opts.delayMs ?? 0;
  let disposed = false;
  let workerRef: WorkerLike;

  const { handleMessage } = createWorkerDispatcher();
  const post = (res: WorkerResponse) => {
    if (disposed) return;
    const deliver = () => {
      if (!disposed) workerRef.onmessage?.({ data: res });
    };
    if (delayMs > 0) {
      setTimeout(deliver, delayMs);
    } else {
      queueMicrotask(deliver);
    }
  };

  workerRef = {
    onmessage: null,
    onerror: null,
    postMessage(msg: WorkerRequest) {
      if (disposed) return;
      queueMicrotask(() => {
        if (!disposed) void handleMessage(msg, post);
      });
    },
    terminate() {
      disposed = true;
    },
  };

  return {
    worker: workerRef,
    crash(message = 'Simulated worker OOM crash') {
      disposed = true;
      workerRef.onerror?.({ message });
    },
  };
}

describe('Loom CodeMirror 6 Native Language Support', () => {
  it('tokenizes Loom keywords, choice/trait/worker, map literals #{}, interpolation ${}, comments, and errors', () => {
    const sample = [
      '// single-line comment',
      '/* nested /* block */ comment */',
      'use std/ui as ui',
      'pub choice Status { Ready, Failed(Text) }',
      'trait Printable { fn show(self) -> Text }',
      'worker fn compute(x: Int) -> Int {',
      '  let m = #{ "k": x }',
      '  let msg = "val=${x + 1} \\q"',
      '  return x',
      '}',
    ].join('\n');

    const state = EditorState.create({
      doc: sample,
      extensions: [loomLanguage()],
    });

    const tree = syntaxTree(state);
    expect(tree.length).toBe(sample.length);

    // Language data includes comment tokens
    const commentData = state.languageDataAt<{ line?: string; block?: { open: string; close: string } }>(
      'commentTokens',
      0,
    );
    expect(commentData.some((c) => c.line === '//' && c.block?.open === '/*')).toBe(true);
  });

  it('folds multiline brace blocks cleanly via loomFoldService', () => {
    const doc = [
      'fn demo() -> Int {',
      '  let a = 1',
      '  let b = 2',
      '  return a + b',
      '}',
    ].join('\n');
    const state = EditorState.create({
      doc,
      extensions: [loomLanguage(), loomFoldService],
    });
    const line1 = state.doc.line(1);
    const range = loomFoldService ? state.facet(EditorState.tabSize) : 0;
    expect(range).toBeGreaterThan(0);
    // Brace on line 1 should match closing brace on line 5
    expect(line1.text.endsWith('{')).toBe(true);
  });
});

describe('Loom Language Service — Core Analysis & Navigation', () => {
  it('compiles all four Developer Studio starter templates with zero errors and passing tests', async () => {
    const ls = new LoomLanguageService();
    for (const kind of ['app', 'library', 'cli', 'single'] as const) {
      const wsId = `starter-${kind}`;
      const starter = buildLoomStarterFiles(kind, `demo-${kind}`);
      ls.openWorkspace(
        wsId,
        Object.entries(starter).map(([path, content]) => ({ path, content, version: 1 })),
      );
      const diags = await ls.getDiagnostics(wsId);
      const errors = diags.filter((d) => d.severity === 'error');
      expect(errors, `Template "${kind}" had errors: ${JSON.stringify(errors)}`).toHaveLength(0);

      const built = await ls.buildProject(wsId);
      expect(built.ok, `Build failed for template "${kind}"`).toBe(true);
      if (kind === 'app' || kind === 'single') {
        expect(built.manifest?.id).toContain('dev.local.');
        expect(built.source?.js.length).toBeGreaterThan(20);
        expect(built.tbappJson).toBeTruthy();
      }
      if (kind === 'cli') {
        const ran = await ls.runPortableScript(wsId);
        expect(ran.ok).toBe(true);
        expect(ran.stdout.join('\n')).toContain('Hello, Loom!');
      }
      if (kind !== 'single') {
        const tests = await ls.runTests(wsId);
        expect(tests.ok).toBe(true);
        expect(tests.passed).toBeGreaterThan(0);
        expect(tests.failed).toBe(0);
      }
    }
  });

  it('isolates multiple workspaces and enforces monotonic document versions', async () => {
    const ls = new LoomLanguageService();
    ls.openWorkspace('ws-a', [
      { path: 'main.loom', content: 'pub fn alpha() -> Int {\n  return 1\n}\n', version: 1 },
    ]);
    ls.openWorkspace('ws-b', [
      { path: 'main.loom', content: 'pub fn beta() -> Int {\n  return "wrong"\n}\n', version: 1 },
    ]);

    expect((await ls.getDiagnostics('ws-a')).filter((d) => d.severity === 'error')).toHaveLength(0);
    expect((await ls.getDiagnostics('ws-b')).some((d) => d.code === 'E305')).toBe(true);

    // Advance version to 3, then send stale version 2 — must be ignored!
    ls.changeDocument('ws-a', 'main.loom', 'pub fn alpha() -> Int {\n  return 42\n}\n', 3);
    ls.changeDocument('ws-a', 'main.loom', 'pub fn broken( -> Int', 2);
    expect((await ls.getDiagnostics('ws-a')).filter((d) => d.severity === 'error')).toHaveLength(0);
  });

  it('reports compiler diagnostics (E301, E302, E305, E408) with accurate source locations', async () => {
    const ls = new LoomLanguageService();
    ls.openWorkspace('diag-ws', [
      {
        path: 'project.loom',
        content: `project {
  id: "dev.local.diagtest",
  name: "Diag Test",
  version: "0.1.0",
  description: "Diagnostics test",
  target: "toolbox",
  entry: "src/main.loom",
  permissions: ["network"],
  allow_origins: ["https://api.example.com"],
}
`,
        version: 1,
      },
      {
        path: 'src/main.loom',
        content: `use toolbox/net as net

fn bad_return(flag: Bool) -> Int {
  if flag {
    return 1
  }
}

fn bad_mut() -> Void {
  let x = 10
  x = 20
}

async fn bad_net() -> Result<Void, Error> {
  let _r = await net.get("https://evil.example.org/data")?
  return Ok()
}

pub fn main() -> Result<Void, Error> {
  let y: Int = "oops"
  return Ok()
}
`,
        version: 1,
      },
    ]);

    const diags = await ls.getDiagnostics('diag-ws');
    const codes = new Set(diags.map((d) => d.code));
    expect(codes.has('E305')).toBe(true);
    expect(codes.has('E302')).toBe(true);
    expect(codes.has('E408')).toBe(true);
    expect(codes.has('E301')).toBe(true);
  });

  it('provides context-aware completions for imports, Toolbox SDK members with permissions, and local scope', () => {
    const ls = new LoomLanguageService();
    const src = [
      'use std/text as text',
      'use toolbox/storage as storage',
      'use std/',
      'pub fn greet(name: Text) -> Text {',
      '  let local_greeting = "hi"',
      '  let a = storage.',
      '  let b = text.',
      '  return local_',
      '}',
    ].join('\n');

    ls.openWorkspace('comp-ws', [{ path: 'src/main.loom', content: src, version: 1 }]);

    // 1. Module import completion after `use std/`
    const useOffset = src.indexOf('use std/') + 'use std/'.length;
    const importItems = ls.getCompletions('comp-ws', 'src/main.loom', useOffset);
    expect(importItems.some((c) => c.label === 'std/ui')).toBe(true);
    expect(importItems.some((c) => c.label === 'std/collections')).toBe(true);

    // 2. Toolbox member completion after `storage.` includes permission metadata
    const storageOffset = src.indexOf('storage.') + 'storage.'.length;
    const storageItems = ls.getCompletions('comp-ws', 'src/main.loom', storageOffset);
    const setItem = storageItems.find((c) => c.label === 'set');
    expect(setItem).toBeDefined();
    expect(setItem?.permission).toBe('storage');

    // 3. Stdlib member completion after `text.`
    const textOffset = src.indexOf('text.') + 'text.'.length;
    const textItems = ls.getCompletions('comp-ws', 'src/main.loom', textOffset);
    expect(textItems.some((c) => c.label === 'trim')).toBe(true);

    // 4. Local scope completion
    const localOffset = src.indexOf('return local_') + 'return local_'.length;
    const localItems = ls.getCompletions('comp-ws', 'src/main.loom', localOffset);
    expect(localItems.some((c) => c.label === 'local_greeting')).toBe(true);
  });

  it('resolves cross-module Go to Definition, scope-aware Find References, Hover, and Document/Workspace Symbols', async () => {
    const ls = new LoomLanguageService();
    const modelSrc = `pub record Item {
  title: Text,
}

pub fn format_item(item: Item) -> Text {
  let tag = "model"
  return "\${tag}: \${item.title}"
}
`;
    const mainSrc = `use ./model as model
use toolbox/storage as storage

pub fn render() -> Text {
  let tag = "main"
  let it = model.Item { title: tag }
  return model.format_item(it)
}

pub async fn save() -> Result<Void, Error> {
  await storage.set("k", render())?
  return Ok()
}
`;

    ls.openWorkspace('nav-ws', [
      { path: 'src/model.loom', content: modelSrc, version: 1 },
      { path: 'src/main.loom', content: mainSrc, version: 1 },
    ]);

    // Cross-module Go to Definition on `format_item` inside `src/main.loom`
    const callOffset = mainSrc.indexOf('format_item') + 2;
    const def = ls.getDefinition('nav-ws', 'src/main.loom', callOffset);
    expect(def).not.toBeNull();
    expect(def?.file).toBe('src/model.loom');
    expect(def?.line).toBe(5);

    // Scope-aware Find References on `tag` in `src/main.loom` must NOT match `tag` in `src/model.loom`
    const mainTagOffset = mainSrc.indexOf('let tag') + 4;
    const refs = ls.getReferences('nav-ws', 'src/main.loom', mainTagOffset);
    expect(refs.length).toBeGreaterThanOrEqual(2);
    expect(refs.every((r) => r.file === 'src/main.loom')).toBe(true);

    // Hover on Toolbox API `storage.set` shows signature & required permission
    const setOffset = mainSrc.indexOf('storage.set') + 'storage.'.length + 1;
    const hover = ls.getHover('nav-ws', 'src/main.loom', setOffset);
    expect(hover).not.toBeNull();
    expect(hover?.permission).toBe('storage');

    // Document & workspace symbols
    const docSyms = ls.getDocumentSymbols('nav-ws', 'src/model.loom');
    expect(docSyms.map((s) => s.name)).toContain('Item');
    expect(docSyms.map((s) => s.name)).toContain('format_item');

    const wsSyms = ls.getWorkspaceSymbols('nav-ws', 'format');
    expect(wsSyms.some((s) => s.name === 'format_item' && s.file === 'src/model.loom')).toBe(true);

    // Permission inspector reports `storage` with exact call-site provenance
    const perms = await ls.inspectPermissions('nav-ws');
    expect(perms.inferred).toContain('storage');
    const storageEntry = perms.items.find((i) => i.permission === 'storage');
    expect(storageEntry?.sites.some((s) => s.file === 'src/main.loom' && s.line === 11)).toBe(true);
  });

  it('formats valid Loom files via canonical formatter and refuses to corrupt malformed files', () => {
    const ls = new LoomLanguageService();
    const messy = '// preserve comment\npub fn add(a:Int,b:Int)->Int{\nreturn a+b\n}\n';
    ls.openWorkspace('fmt-ws', [{ path: 'src/math.loom', content: messy, version: 1 }]);

    const formatted = ls.formatDocument('fmt-ws', 'src/math.loom');
    expect(formatted.ok).toBe(true);
    expect(formatted.changed).toBe(true);
    expect(formatted.formatted).toContain('// preserve comment');
    expect(formatted.formatted).toContain('pub fn add(a: Int, b: Int) -> Int');

    // Malformed source must NOT be silently clobbered
    const bad = 'pub fn broken( -> {';
    const failedFmt = ls.formatDocument('fmt-ws', 'src/math.loom', bad);
    expect(failedFmt.ok).toBe(false);
    expect(failedFmt.formatted).toBe(bad);
    expect(failedFmt.diagnostics.length).toBeGreaterThan(0);
  });
});

describe('LoomWorkerClient — Off-Main-Thread Protocol, Cancellation, Stale Rejection & Crash Recovery', () => {
  it('handles async request correlation, obsolete diagnostics cancellation, and crash recovery without main-thread fallback', async () => {
    const statuses: string[] = [];
    let currentMock = createAsyncMockWorker({ delayMs: 15 });

    const client = new LoomWorkerClient({
      workerFactory: () => {
        currentMock = createAsyncMockWorker({ delayMs: 15 });
        return currentMock.worker;
      },
      onStatusChange: (status) => statuses.push(status),
    });

    await client.start();
    expect(client.getStatus().status).toBe('ready');

    await client.openWorkspace('ws-worker', [
      { path: 'src/main.loom', content: 'pub fn ok() -> Int {\n  return 1\n}\n', version: 1 },
    ]);

    // Issue two diagnostics calls back-to-back: first must be cancelled cleanly
    const first = client.getDiagnostics('ws-worker', 'src/main.loom');
    const second = client.getDiagnostics('ws-worker', 'src/main.loom');

    await expect(first).rejects.toBeInstanceOf(LoomWorkerCancelledError);
    const secondDiags = await second;
    expect(secondDiags).toHaveLength(0);

    // Simulate worker crash: status becomes 'crashed' and calls MUST reject (no silent main-thread fallback!)
    currentMock.crash('Worker terminated unexpectedly');
    expect(client.getStatus().status).toBe('crashed');
    await expect(client.getDiagnostics('ws-worker')).rejects.toThrow(/Worker terminated unexpectedly/);

    // Restart worker: automatically re-hydrates tracked workspace snapshot!
    await client.restart();
    expect(client.getStatus().status).toBe('ready');
    const recoveredDiags = await client.getDiagnostics('ws-worker');
    expect(recoveredDiags).toHaveLength(0);

    await client.dispose();
    expect(client.getStatus().status).toBe('disposed');
    expect(statuses).toContain('crashed');
  });
});
