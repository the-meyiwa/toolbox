/// <reference types="vitest/config" />
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { handleApiRequest } from './server-handler.js';
import { handleLinuxWebSocketUpgrade } from './server-linux-sessions.js';
import { handleEnvironmentsWebSocketUpgrade } from './server-lib/environments/http-handler.js';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, ROOT_DIR, '');
  for (const [key, value] of Object.entries(env)) {
    if (!process.env[key]) process.env[key] = value;
  }

  const buildId =
    command === 'build'
      ? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      : 'dev';

  return {
    root: ROOT_DIR,
    plugins: [
      react(),
      {
        name: 'toolbox-version',
        apply: 'build',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify({ build: buildId, version: '2.0.0' }),
          });
        },
      },
      {
        name: 'legacy-tool-stubs',
        resolveId(source, importer) {
          if (
            importer &&
            importer.includes(`${path.sep}legacy-toolbox${path.sep}`) &&
            source.startsWith('../tools/') &&
            source.endsWith('.js')
          ) {
            const resolved = path.resolve(path.dirname(importer), source);
            if (!fs.existsSync(resolved)) {
              return `\0legacy-stub:${source}`;
            }
          }
          return null;
        },
        load(id) {
          if (id.startsWith('\0legacy-stub:')) {
            return [
              'export default { render() {}, destroy() {} };',
              'export function parseCron() { return null; }',
              'export function nextRuns() { return []; }',
              'export function describeCron() { return ""; }',
            ].join('\n');
          }
          return null;
        },
      },
      {
        name: 'toolbox-api-middleware',
        configureServer(server) {
          server.httpServer?.on('upgrade', (req, socket, head) => {
            const pathname = (req.url || '').split('?')[0];
            if (pathname === '/api/environments/ws') {
              handleEnvironmentsWebSocketUpgrade(req, socket, head);
            } else if (pathname === '/api/linux/ws') {
              handleLinuxWebSocketUpgrade(req, socket, head);
            }
          });
          server.middlewares.use(async (req, res, next) => {
            const urlPath = req.url?.split('?')[0] || '';
            if (urlPath.startsWith('/api/')) {
              try {
                const handled = await handleApiRequest(req, res);
                if (handled) return;
              } catch {
                console.error('[API Middleware] Request failed.');
                if (!res.headersSent) {
                  res.writeHead(500, { 'Content-Type': 'application/json' });
                  res.end(
                    JSON.stringify({
                      success: false,
                      error: 'The request could not be completed.',
                    }),
                  );
                }
                return;
              }
            }
            next();
          });
        },
      },
    ],
    define: {
      __TOOLBOX_BUILD__: JSON.stringify(buildId),
    },
    resolve: {
      alias: {
        '@design': path.resolve(ROOT_DIR, 'src/design-system'),
        '@kernel': path.resolve(ROOT_DIR, 'src/kernel'),
        '@runtime': path.resolve(ROOT_DIR, 'src/runtime'),
        '@sdk': path.resolve(ROOT_DIR, 'src/sdk'),
        '@shell': path.resolve(ROOT_DIR, 'src/shell'),
        '@apps': path.resolve(ROOT_DIR, 'src/apps'),
      },
    },
    server: {
      port: 3000,
      open: false,
      watch: {
        ignored: ['**/.chrome/**'],
      },
      fs: {
        deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.workspaces/**'],
      },
    },
    test: {
      environment: 'jsdom',
      globals: false,
      include: ['tests/**/*.test.{ts,tsx}'],
    },
  };
});
