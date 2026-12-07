import { defineConfig, loadEnv } from 'vite';
import { handleApiRequest } from './server-handler.js';
import { latestUpdate } from './js/lib/updates.js';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(env)) {
    if (!process.env[k]) process.env[k] = v;
  }

  // Each build's id: baked into the app and published at /version.json, so an open app can tell a new deploy is live.
  const build = command === 'build' ? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` : '';

  return {
    root: '.',
    define: { __TOOLBOX_BUILD__: JSON.stringify(build) },
    // ffmpeg.wasm starts its worker from its own package URL; pre-bundling breaks that.
    optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
    // Bundled workers are module workers ({ type: 'module' }); Swift's loads its parser on demand.
    worker: { format: 'es' },
    server: {
      port: 3000,
      open: false,
      // Isolated browser profiles contain locked databases, not application source.
      watch: { ignored: ['**/.chrome/**'] },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.toolbox-mail*.json', '**/.workspaces/**', '**/study-content/**', '**/scripts/study-*.mjs', '**/scripts/study-extract.py'] },
    },
    plugins: [
      {
        name: 'toolbox-version',
        apply: 'build',
        generateBundle(_, bundle) {
          for (const key of Object.keys(bundle)) {
            if (/ort-wasm.*\.wasm$/i.test(key)) delete bundle[key];
          }
          this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build, release: latestUpdate() }) });
        }
      },
      {
        name: 'toolbox-api-middleware',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            const path = req.url?.split('?')[0] || '';
            if (path.startsWith('/api/')) {
              try {
                const handled = await handleApiRequest(req, res);
                if (handled) return;
              } catch (err) {
                console.error('[API Middleware] Request failed.');
                if (!res.headersSent) {
                  res.writeHead(500, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ success: false, error: 'The request could not be completed.' }));
                }
                return;
              }
            }
            next();
          });
        }
      }
    ]
  };
});
