import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import WebSocket from 'ws';

const port = '9237', base = 'http://127.0.0.1:3001';
const profile = await mkdtemp(join(tmpdir(), 'toolbox-browser-ci-'));
const chrome = process.env.CHROME_PATH || (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : 'google-chrome');
const start = (command, args, options = {}) => spawn(command, args, { stdio: 'inherit', windowsHide: true, ...options });
const ready = async url => { for (let attempt = 0; attempt < 100; attempt++) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 200)); } throw new Error(`Test service did not start: ${url}`); };
const env = { ...process.env, MOBILE_CDP_PORT: port, MOBILE_BASE_URL: base, VE_CDP_PORT: port, VE_BASE_URL: base, MOBILE_ROUTES: process.env.MOBILE_ROUTES || 'home,tools,notes,mind,video-editor,code-tutor,3d-lab,cosmetics-database,calendar', MOBILE_WIDTHS: process.env.MOBILE_WIDTHS || '320,390,768' };
let server, browser;
const suites = ['player-snap.browser.mjs', 'file-processing.browser.mjs', 'admin-transfer-stress.browser.mjs', 'mobile-ecosystem.browser.mjs', 'tool-shell.browser.mjs', 'storage-safety.browser.mjs', 'mind-storage.browser.mjs', 'tile-hover.browser.mjs', 'assistant-chess.browser.mjs', 'assistant-performance.browser.mjs', 'notes-player.browser.mjs', 'player-files-search.browser.mjs', 'player-motion.browser.mjs', 'mobile-polish.browser.mjs', 'mobile-gestures.browser.mjs', 'mobile-layout.browser.mjs', 'mobile-interactions.browser.mjs', 'video-editor.browser.mjs'];
const requested = process.argv.slice(2);
suites.push('assistant-messages-polish.browser.mjs');
suites.push('playground-landing.browser.mjs');
suites.push('background-music.browser.mjs');
suites.push('music-subsystem.browser.mjs');
suites.push('mobile-native-performance.browser.mjs');
suites.push('study-curriculum.browser.mjs');
suites.push('study-learning.browser.mjs');
suites.push('tool-access.browser.mjs');
suites.push('assistant-personas.browser.mjs');
for (const file of requested) if (!suites.includes(file)) throw new Error(`Unknown browser suite: ${file}`);
try {
  if (process.env.BROWSER_CI_REUSE_SERVER !== '1') {
    server = start(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '3001', '--strictPort', '--configLoader', 'runner']);
    server.on('error', error => console.error(error.message));
  }
  await ready(base);
  if (server && server.exitCode !== null) throw new Error('The isolated test server failed to start.');
  // Mark this as an automated browser so the app skips its first-run guide,
  // including after storage-isolation tests clear preferences. CDP overrides input per tab.
  browser = start(chrome, ['--headless=new', '--enable-automation', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  browser.on('error', error => console.error(error.message));
  await ready(`http://127.0.0.1:${port}/json/version`);
  for (const file of requested.length ? requested : suites) {
    console.log(`Browser regression: ${file}`);
    await new Promise((resolve, reject) => {
      const child = start(process.execPath, [`tests/e2e/${file}`], { env });
      const timeout = setTimeout(() => { child.kill(); reject(new Error(`${file} exceeded four minutes`)); }, 240000);
      child.on('error', error => { clearTimeout(timeout); reject(error); });
      child.on('exit', code => { clearTimeout(timeout); code === 0 ? resolve() : reject(new Error(`${file} failed (${code})`)); });
    });
  }
} finally {
  try {
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise(resolve => { socket.once('error', resolve); socket.once('open', () => socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }))); socket.once('close', resolve); });
  } catch { browser?.kill(); }
  server?.kill();
  const resolvedProfile = resolve(profile);
  if (dirname(resolvedProfile) === resolve(tmpdir()) && basename(resolvedProfile).startsWith('toolbox-browser-ci-')) {
    await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(error => console.warn('Test profile cleanup:', error.message));
  }
}
