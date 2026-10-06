import test from 'node:test';
import assert from 'node:assert/strict';
import { PipelineState, renderPipeline } from '../../js/lib/playground/ml-pipeline.js';
import { acquireHeavyRuntime, validateRuntimeFiles, boundedWorker } from '../../js/lib/playground/runtime-limits.js';
import { TEMPLATES, TEMPLATE_ORDER } from '../../js/lib/playground/templates.js';
import { WorkspaceFS } from '../../js/lib/playground/vfs.js';
import { runCommandFor, registerDevCommands } from '../../js/lib/playground/commands-dev.js';
import { Shell, BufferStream, StringInput } from '../../js/lib/playground/shell.js';
import { detectProject, attachWorker } from '../../js/lib/playground/runtimes.js';
import { LANGS, pickerGroups } from '../../js/lib/playground/languages.js';

test('PHP is local and all new templates run through the correct commands',()=>{
  assert.equal(LANGS.php.runner,'php');
  assert.ok(pickerGroups()[0].ids.includes('php'));
  const php=new WorkspaceFS({files:TEMPLATES.php.files()});
  assert.equal(runCommandFor(php,'index.php'),'php index.php');
  assert.equal(detectProject(php).php,'index.php');
  for(const key of ['ml-classification','ml-regression']){
    assert.ok(TEMPLATE_ORDER.includes(key));
    const fs=new WorkspaceFS({files:TEMPLATES[key].files()});
    assert.equal(detectProject(fs).ml,'pipeline.py');
    assert.equal(runCommandFor(fs,'pipeline.py'),'ml pipeline.py');
    assert.match(fs.readFile('pipeline.py'),/scaler.fit_transform\(X_train\)/);
    assert.match(fs.readFile('pipeline.py'),/with stage\("Evaluate"\)/);
    assert.match(fs.readFile('pipeline.py'),/results\/model.json/);
  }
});
test('pipeline follows real state and preserves failures and bounded metric histories',()=>{
  const s=new PipelineState();
  s.update({event:'stage',name:'Train',status:'running'});
  s.update({event:'stage',id:'Train',progress:0.5});
  assert.equal(s.stages[0].progress,0.5);
  for(let i=0;i<1000;i++)s.update({event:'metric',name:'loss',value:i});
  assert.equal(s.metrics.get('loss').history.length,100);
  s.update({event:'metric',name:'invalid',value:NaN});assert.ok(!s.metrics.has('invalid'));
  s.update({event:'finish',status:'stopped'});
  assert.equal(s.stages[0].status,'stopped');
  s.update({event:'stage',id:'Train',status:'complete'});assert.equal(s.stages[0].status,'stopped');
  s.update({event:'reset',name:'retry'});assert.equal(s.metrics.size,0);
  s.update({event:'stage',name:'Train',status:'failed'});s.update({event:'finish',status:'complete'});
  assert.equal(s.status,'failed');
});
test('pipeline escapes code-provided text',()=>{
  const s=new PipelineState();s.reset('<img onerror=alert(1)>');s.update({event:'stage',name:'<script>bad</script>',status:'running'});
  const html=renderPipeline(s);assert.ok(!html.includes('<script>'));assert.match(html,/&lt;img/);
});
test('runtime leases prevent simultaneous heavyweight jobs and validate file sizes',()=>{
  const owner={};const release=acquireHeavyRuntime(owner,'ML');
  assert.throws(()=>acquireHeavyRuntime(owner,'PHP'),/already running/);release();
  acquireHeavyRuntime(owner,'PHP')();
  assert.throws(()=>validateRuntimeFiles(Object.fromEntries(Array.from({length:2001},(_,i)=>[i,'x']))),/2000/);
  assert.throws(()=>validateRuntimeFiles({'data.csv':new Uint8Array(33*1024*1024)}),/32 MB/);
});
test('worker cancellation and deadline terminate a runaway runtime',async()=>{
  const controller=new AbortController();let terminated=0;
  const worker={terminate(){terminated++},postMessage(){}};
  const proc=attachWorker({worker,io:{write(){},writeErr(){},signal:controller.signal}});
  const done=boundedWorker(proc,10);const r=await done;
  assert.equal(r.code,130);assert.ok(terminated>0);
});
test('PHP command uses a bounded local worker and receives workspace output',async()=>{
  const old=globalThis.Worker;let message;
  globalThis.Worker=class {constructor(url){assert.match(url,/php-runtime/)} terminate(){} postMessage(m){message=m;queueMicrotask(()=>{this.onmessage({data:{type:'stdout',data:'PHP OK\n'}});this.onmessage({data:{type:'exit',code:0}});});}};
  try{
    const vfs=new WorkspaceFS({files:TEMPLATES.php.files()}); const shell=new Shell({vfs,host:{}}); registerDevCommands(shell,shell.host);
    const out=new BufferStream(),err=new BufferStream();
    assert.equal(await shell.execute('php index.php',{stdout:out,stderr:err,stdin:new StringInput('')}),0);
    assert.match(out.toString(),/PHP OK/);assert.match(message.apiURL,/@3.1.57/);assert.ok(message.files['helpers.php']);
    const absent=await shell.execute('php missing.php',{stdout:out,stderr:err});assert.equal(absent,2);
  }finally{globalThis.Worker=old;}
});
