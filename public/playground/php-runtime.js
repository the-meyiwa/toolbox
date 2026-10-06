// Worker-only PHP 8.3. No application code is sent to a compiler or Toolbox API.
let php, busy = false, initialFiles = [];
const send = m => self.postMessage(m);
const quote = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const safePath = p => { const parts = String(p).replace(/\\/g,'/').split('/'); if (parts.includes('..') || String(p).includes('\0')) throw new Error('Invalid workspace path'); return parts.filter(Boolean).join('/'); };
async function boot(msg) {
  send({type:'status',text:'Loading PHP 8.3 in your browser…'});
  const { PHP, loadPHPRuntime } = await import(msg.apiURL);
  const loader = await import(msg.loaderURL);
  php = new PHP(await loadPHPRuntime(loader));
  php.mkdir('/workspace');
  initialFiles = Object.keys(msg.files || {}).map(safePath);
  for (const [name, content] of Object.entries(msg.files || {})) {
    const path = '/workspace/' + safePath(name), parent = path.slice(0,path.lastIndexOf('/'));
    php.mkdir(parent); php.writeFile(path, typeof content === 'string' ? content : new Uint8Array(content));
  }
  send({type:'status',text:'PHP 8.3 · runs in your browser'});
}
function syncFiles() {
  let count = 0, total = 0;
  const present = new Set();
  const walk = dir => {
    for (const name of php.listFiles(dir)) {
      const path = dir + '/' + name;
      if (php.isSymlink(path)) continue;
      if (php.isDir(path)) walk(path);
      else if (php.isFile(path)) {
        const data = php.readFileAsBuffer(path);
        total += data.length; if (++count > 2000 || total > 32 * 1024 * 1024) throw new Error('PHP output exceeded the 32 MB / 2000-file workspace limit.');
        present.add(path.slice(11));
        send({type:'fs',op:'write',path:path.slice(11),content:data});
      }
    }
  }; walk('/workspace');
  initialFiles.forEach(path => { if (!present.has(path)) send({type:'fs',op:'rm',path}); });
}
self.onmessage = async ({data:msg}) => {
  if (busy || msg.type !== 'run') return;
  busy = true;
  let code = 0;
  try {
    await boot(msg);
    const cwd = '/workspace/' + safePath(msg.cwd || '');
    php.writeFile('/tmp/toolbox-stdin', msg.stdinText || '');
    const argv = [msg.entry || '-r', ...(msg.argv || [])];
    const setup = `<?php ini_set('memory_limit','128M'); ini_set('max_execution_time','20'); chdir(${quote(cwd)}); $argv=json_decode(${quote(JSON.stringify(argv))},true); $argc=count($argv); if(!defined('STDIN')) define('STDIN',fopen('/tmp/toolbox-stdin','r')); `;
    const body = msg.lint ? `try { token_get_all(file_get_contents(${quote('/workspace/'+safePath(msg.entry))}), TOKEN_PARSE); echo 'No syntax errors detected'; } catch (ParseError $e) { fwrite(fopen('php://stderr','w'),$e->getMessage()); exit(1); }` : msg.entry ? `require ${quote('/workspace/'+safePath(msg.entry))};` : String(msg.code || '').replace(/^\s*<\?php\s*/, '');
    const result = await php.run({code:setup+body});
    if (result.text) send({type:'stdout',data:result.text});
    if (result.errors) send({type:'stderr',data:result.errors});
    code = Number(result.exitCode) || 0;
    syncFiles();
  } catch (err) {
    send({type:'stderr',data:`PHP: ${err.message}\n`}); code = 1;
  } finally {
    try { php?.exit(); } catch {}
    send({type:'exit',code});
  }
};
