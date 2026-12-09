/* ============================================================
   Toolbox Store — Legacy Main-Branch Tool Runner
   Loads any of the 7 verified heavy tools imported directly
   from the main branch inside an isolated window iframe,
   syncing theme and Supabase auth state with Toolbox Rebirth.
   ============================================================ */

const TOOL_LOADERS = {
  study: () => import('./js/tools/study.js'),
  'container-planner': () => import('./js/tools/container-planner.js'),
  notes: () => import('./js/tools/notes.js'),
  mail: () => import('./js/tools/mail.js'),
  mind: () => import('./js/tools/mind.js'),
  'tech-device-comparisons': () => import('./js/tools/tech-device-comparisons.js'),
  'video-editor': () => import('./js/tools/video-editor.js'),
};

const TOOL_STYLES = {
  study: () => import('./css/study.css'),
  'container-planner': () => import('./css/container-builder.css'),
  notes: () => import('./css/notes.css'),
  mail: () => import('./css/mail.css'),
  mind: () => import('./css/mind.css'),
  'video-editor': () => import('./css/video-editor.css'),
};

function applyTheme(theme) {
  const mode = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', mode);
  document.documentElement.style.colorScheme = mode;
}

const params = new URLSearchParams(window.location.search);
const slug = params.get('tool') || '';
applyTheme(params.get('theme') || 'light');

window.addEventListener('message', (event) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.kind === 'tb:legacy-theme') {
    applyTheme(data.theme);
  }
});

let activeTool = null;

async function boot() {
  const root = document.getElementById('legacy-root');
  if (!root) return;

  const loader = TOOL_LOADERS[slug];
  if (!loader) {
    root.innerHTML = `<div class="legacy-error"><h3>Tool Not Found</h3><p>Unknown Store tool identifier.</p></div>`;
    return;
  }

  try {
    if (TOOL_STYLES[slug]) {
      await TOOL_STYLES[slug]();
    }
    const mod = await loader();
    const tool = mod.default || mod;
    activeTool = tool;
    if (typeof tool.render === 'function') {
      await tool.render(root);
    } else {
      throw new Error('Tool module does not export a render() function.');
    }
    window.parent?.postMessage({ kind: 'tb:legacy-ready', tool: slug }, window.location.origin);
  } catch (err) {
    console.error('[LegacyToolRunner] Failed to mount tool:', slug, err);
    const msg = err instanceof Error ? err.message : String(err);
    root.innerHTML = `<div class="legacy-error"><h3>Could not start tool</h3><p>${msg.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</p></div>`;
  }
}

window.addEventListener('beforeunload', () => {
  try {
    if (activeTool && typeof activeTool.destroy === 'function') {
      activeTool.destroy();
    }
  } catch {
    // ignore cleanup errors on unload
  }
});

void boot();
