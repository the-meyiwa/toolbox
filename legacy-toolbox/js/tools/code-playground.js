/* ============================================================
   Code Editor (formerly Code Playground) — tool entry.

   Loads directly into the IDE with a blank default workspace (no
   workspace selection landing screen). Supports opening a file handed
   over from Toolbox Files / VFS, saving edits back to the caller, and
   starting a fresh blank workspace from File -> New Blank Workspace.

   Workspaces are stored in IndexedDB (js/lib/playground/store.js) and
   autosaved as you type. Appearance follows the shared Toolbox theme.
   ============================================================ */

import { tbConfirm, tbPrompt, tbAlert } from '../lib/dialog.js';
import { getCurrentUser, onAuthChange } from '../lib/supabase.js';
import { PlaygroundIDE } from '../lib/playground/ide.js';
import {
  getWorkspace, putWorkspace, loadFiles, replaceFiles,
  getActiveWorkspaceId, setActiveWorkspaceId, newId,
} from '../lib/playground/store.js';
import { instantiateTemplate } from '../lib/playground/templates.js';
import { normalize } from '../lib/playground/paths.js';
import { applyTheme, getResolvedTheme } from '../lib/theme.js';

export function getPlaygroundMode() {
  return getResolvedTheme();
}

export function setPlaygroundMode(mode) {
  const valid = mode === 'light' ? 'light' : 'dark';
  applyTheme(valid);
  return valid;
}

const DIALOGS = {
  prompt: (msg, def = '', opts = {}) => tbPrompt(msg, def, opts),
  confirm: (msg, opts = {}) => tbConfirm(msg, opts),
  alert: (msg, title) => tbAlert(msg, title),
};

function hashWorkspace(id) {
  try {
    const h = window.location.hash || '';
    if (!h.startsWith('#code-playground') && !h.startsWith('#code-editor')) return;
    const base = h.startsWith('#code-editor') ? '#code-editor' : '#code-playground';
    const next = id ? `${base}?workspace=${encodeURIComponent(id)}` : base;
    if (h !== next) history.replaceState(history.state, '', `${window.location.pathname}${window.location.search}${next}`);
  } catch { /* ignore */ }
}

export function createCodeEditorController() {
  return {
    async render(container, { analytics, artifact, initialFile, theme, onSaveExternal, onThemeChange } = {}) {
      this.container = container;
      this.analytics = analytics;
      this._alive = true;
      this._themeOverride = theme || null;
      this._onSaveExternal = onSaveExternal || null;
      this._onThemeChange = onThemeChange || null;
      this._user = getCurrentUser();
      this._authUnsub?.();
      let first = true;
      this._authUnsub = onAuthChange((user) => {
        if (first) { first = false; return; }
        const was = this._user?.id;
        this._user = user;
        // The coding assistant is only for signed-in users: remount so it appears/disappears.
        if (was !== user?.id && this._alive) {
          if (this.ide) {
            const id = this.ide.meta.id;
            this.disposeIde();
            void this.openWorkspace(id);
          } else {
            void this.openBlankWorkspace();
          }
        }
      });

      const m = (window.location.hash || '').match(/[?&]workspace=([\w-]+)/);
      if (m) setActiveWorkspaceId(m[1]);

      if (initialFile) {
        await this.openInitialFile(initialFile);
        return;
      }
      if (artifact) {
        await this.setArtifact(artifact);
        return;
      }

      // Skip workspace selection entirely: reopen active workspace if present,
      // otherwise load the blank default immediately.
      const active = getActiveWorkspaceId();
      if (active && await getWorkspace(active).catch(() => null)) {
        await this.openWorkspace(active);
      } else {
        await this.openBlankWorkspace();
      }
    },

    async createWorkspace({ name, files, dirs = [], open = null, template = 'blank', extra = {} }) {
      const paths = Object.keys(files);
      const first = open && files[open] !== undefined ? open : paths.find((p) => /readme/i.test(p)) || paths[0] || null;
      const meta = {
        id: newId(),
        name: name || 'Workspace',
        template,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        openTabs: first ? [first] : [],
        activePath: first,
        settings: {},
        isNew: true,
        ...extra,
      };
      await putWorkspace(meta);
      await replaceFiles(meta.id, { files, dirs });
      return meta;
    },

    async openBlankWorkspace() {
      const inst = instantiateTemplate('blank', { name: 'Workspace' });
      const meta = await this.createWorkspace({
        name: 'Workspace',
        files: inst.files,
        open: inst.open,
        template: 'blank',
      });
      this.analytics?.started?.({ template: 'blank' });
      await this.openWorkspace(meta.id);
    },

    async openInitialFile(initialFile) {
      const fileName = normalize(
        initialFile.name || (initialFile.path ? initialFile.path.split('/').pop() : '') || 'untitled.txt',
      ) || 'untitled.txt';
      const content = String(initialFile.content ?? '');
      const meta = await this.createWorkspace({
        name: fileName.split('/').pop() || 'Workspace',
        files: { [fileName]: content },
        open: fileName,
        template: 'blank',
      });
      await this.openWorkspace(meta.id, { persistActive: false });
    },

    async openWorkspace(id, { persistActive = true } = {}) {
      const meta = await getWorkspace(id);
      if (!meta) {
        await this.openBlankWorkspace();
        return;
      }
      const files = await loadFiles(id);
      if (!this._alive) return;
      this.disposeIde();
      if (persistActive) {
        setActiveWorkspaceId(id);
        hashWorkspace(id);
      }
      const user = getCurrentUser();
      this._user = user;
      this.container.innerHTML = '';
      const resolvedTheme = this._themeOverride || getPlaygroundMode();
      const ide = new PlaygroundIDE({
        container: this.container,
        meta,
        files,
        theme: resolvedTheme,
        signedIn: Boolean(user),
        getUser: () => getCurrentUser(),
        dialogs: DIALOGS,
        analytics: this.analytics,
        onNewBlank: () => { void this.openBlankWorkspace(); },
        onSave: this._onSaveExternal,
        onTheme: (m) => {
          this._themeOverride = m;
          if (this._onThemeChange) this._onThemeChange(m);
          else setPlaygroundMode(m);
        },
      });
      this.ide = ide;
      await ide.mount();
    },

    setTheme(mode) {
      const valid = mode === 'light' ? 'light' : 'dark';
      this._themeOverride = valid;
      if (this.ide && this.ide.theme !== valid) {
        this.ide.setTheme(valid, false);
      }
    },

    disposeIde() {
      if (!this.ide) return;
      try { this.ide.dispose(); } catch (err) { console.warn('[code-editor] dispose failed', err); }
      this.ide = null;
    },

    /** Open a file handed over from elsewhere in Toolbox (Files, the assistant…) directly in the editor. */
    async setArtifact(incoming) {
      if (!incoming) return;
      let text = incoming.text ?? incoming.content ?? '';
      const name = normalize(incoming.name || (incoming.path ? incoming.path.split('/').pop() : '') || 'script.js') || 'script.js';
      if (!text && incoming.path) {
        try {
          const { fs } = await import('../lib/filesystem.js');
          text = await fs.readFile(incoming.path, { encoding: 'utf-8' });
        } catch { text = ''; }
      }
      const meta = await this.createWorkspace({ name: name.split('/').pop(), files: { [name]: String(text ?? '') }, open: name, template: 'artifact' });
      if (this.container && this._alive !== false) await this.openWorkspace(meta.id);
    },

    /**
     * Run a command in the code editor terminal (used by the Toolbox
     * assistant and tests). Resolves { exitCode, stdout, stderr }.
     */
    async executeTerminalCommand(command, { echo = true } = {}) {
      if (!this.ide) throw new Error('Open a workspace first.');
      const session = this.ide.activeSession() || this.ide.newTerminal();
      let res;
      if (echo && !session.busy()) res = await this.ide.runInTerminal(command, { session });
      if (!res || res.busy) {
        const out = []; const err = [];
        const code = await session.shell.execute(command, {
          stdout: { write: (t) => out.push(t) },
          stderr: { write: (t) => err.push(t) },
          stdin: { isTTY: false, readLine: async () => null, readAll: async () => '' },
          signal: new AbortController().signal,
          terminal: null,
        });
        res = { code, out: out.join(''), err: err.join('') };
      }
      const strip = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
      return { exitCode: res.code, stdout: strip(res.out), stderr: strip(res.err), output: strip(`${res.out}${res.err}`) };
    },

    destroy() {
      this._alive = false;
      this._authUnsub?.();
      this._authUnsub = null;
      this.disposeIde();
    },
  };
}

export default createCodeEditorController();
