// VE_TEST_MEDIA is a local source supplied by the user. Sources and outputs are never committed.
import WebSocket from 'ws';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const base = process.env.VE_BASE_URL || 'http://127.0.0.1:3001';
const cdp = `http://127.0.0.1:${process.env.VE_CDP_PORT || 9236}`;
const target = await (await fetch(`${cdp}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.once('open', r));
let id = 0; const pending = new Map();
ws.on('message', bytes => { const m = JSON.parse(bytes); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
const call = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => {
  const r = await call('Runtime.evaluate', { expression: `{${expression}}`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value;
};
const wait = async (expression, seconds = 300) => {
  for (let i = 0; i < seconds * 5; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 200)); }
  throw new Error(`Timed out: ${expression}; ${await evaluate('document.querySelector(".ve-status")?.textContent')}`);
};
try {
  await call('Page.navigate', { url: `${base}/#video-editor` }); await wait('!!document.querySelector(".ve")', 30);
  await evaluate(`window.confirm=()=>true;document.querySelector('[data-action=new]').click();document.querySelector('[data-action=mode-pro]').click();window.__downloads=[];HTMLAnchorElement.prototype.click=function(){if(this.download)window.__downloads.push(fetch(this.href).then(r=>r.blob()).then(blob=>({blob,name:this.download})));};`);
  if (process.env.VE_TEST_MEDIA) {
    await evaluate(`const input=document.createElement('input');input.type='file';input.id='fixture-input';input.hidden=true;document.body.append(input);`);
    const doc = await call('DOM.getDocument'), input = await call('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fixture-input' });
    await call('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [process.env.VE_TEST_MEDIA] });
    await evaluate(`window.__source=document.querySelector('#fixture-input').files[0];const transfer=new DataTransfer();transfer.items.add(window.__source);const input=document.querySelector('.ve-file-input');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));`);
    await wait(`!document.querySelector('.ve-import-state').hidden || document.querySelectorAll('.ve-asset').length===1`);
    if (await evaluate(`!document.querySelector('.ve-import-state').hidden`)) {
      await evaluate(`document.querySelector('[data-action=cancel-import]').click()`);
      await wait(`document.querySelector('.ve-status').textContent.includes('Import cancelled')`);
      assert.equal(await evaluate('document.querySelectorAll(".ve-asset").length'), 0, 'cancelled preparation never adds an incomplete asset');
      await evaluate(`const transfer=new DataTransfer();transfer.items.add(window.__source);const input=document.querySelector('.ve-file-input');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));`);
    }
    await wait(`document.querySelectorAll('.ve-asset').length===1 || (!document.querySelector('.ve-import-state:not([hidden])') && document.querySelector('.ve-status').classList.contains('is-error'))`);
    assert.equal(await evaluate('document.querySelectorAll(".ve-asset").length'), 1, await evaluate('document.querySelector(".ve-status").textContent'));
    await evaluate(`document.querySelector('[data-action=add-asset]').click();const d=document.querySelector('[data-prop=duration]');d.value=1;d.dispatchEvent(new Event('change',{bubbles:true}));const seek=document.querySelector('.ve-scrub');seek.value=.5;seek.dispatchEvent(new Event('input',{bubbles:true}));`);
    await wait(`(()=>{const c=document.querySelector('.ve-screen canvas');return c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[0]>8;})()`);
    await fs.mkdir('.chrome/video-editor-artifacts', { recursive: true });
    const screenshot = await call('Page.captureScreenshot', { format: 'png' }); await fs.writeFile('.chrome/video-editor-artifacts/user-mov.png', Buffer.from(screenshot.data, 'base64'));
    await evaluate(`document.querySelector('[data-action=save]').click()`); await wait(`document.querySelector('.ve-status').textContent.startsWith('Project saved')`);
    const saved = await evaluate(`(async()=>{const {default:JSZip}=await import('/node_modules/.vite/deps/jszip.js');const archive=window.__archive=(await window.__downloads.at(-1)).blob;const zip=await JSZip.loadAsync(archive);const data=JSON.parse(await zip.file('project.json').async('string'));const asset=data.assets[0];const original=await zip.file(asset.path).async('uint8array');const hash=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');return {width:asset.width,height:asset.height,codec:asset.codec,preview:!!asset.previewPath,originalUnchanged:await hash(original)===await hash(await window.__source.arrayBuffer())};})()`);
    assert.equal(saved.originalUnchanged, true); assert.ok(saved.width > 0 && saved.height > 0);
    console.log('Attached MOV import/preview/archive:', saved);
    await evaluate(`const transfer=new DataTransfer();transfer.items.add(new File([window.__archive],'Roundtrip.toolbox-video'));const input=document.querySelector('.ve-project-input');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));`);
    await wait(`document.querySelector('.ve-status').textContent.startsWith('Project restored')`);
    await evaluate(`document.querySelector('[data-action=export]').click();document.querySelector('[data-action=render-export]').click()`);
    await wait(`!document.querySelector('[data-action=download-export]').hidden || !document.querySelector('[data-action=render-export]').hidden`);
    assert.match(await evaluate('document.querySelector(".ve-export-progress span").textContent'), /Ready/);
    await evaluate(`document.querySelector('[data-action=download-export]').click()`);
    const output = await evaluate(`(async()=>{const {blob}=await window.__downloads.at(-1);const v=document.createElement('video');const url=URL.createObjectURL(blob);v.src=url;await new Promise((r,j)=>{v.onloadedmetadata=r;v.onerror=j;});await new Promise(r=>{v.onseeked=r;v.currentTime=.5;});const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);const pixel=[...ctx.getImageData(c.width/2,c.height/2,1,1).data];const audio=await new OfflineAudioContext(1,1,48000).decodeAudioData(await blob.arrayBuffer());const peak=Math.max(...audio.getChannelData(0).slice(0,48000));URL.revokeObjectURL(url);return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,pixel,peak,size:blob.size};})()`);
    assert.ok(Math.abs(output.duration - 1) < .15); assert.ok(output.pixel.slice(0, 3).some(n => n > 15)); assert.ok(output.peak > .001);
    console.log('Attached MOV edited/exported picture + sound:', output);
    await evaluate(`document.querySelector('[data-action=close-dialog]').click();document.querySelector('[data-action=new]').click()`);
  }
  // Actual encoded sources exercise both native decoding and automatic compatibility preparation.
  const results = await evaluate(`(async()=>{
    const {openEngine}=await import('/js/lib/video-editor/engine.js');const {readMedia}=await import('/js/lib/video-editor/media.js');const {buildExport,exportProject}=await import('/js/lib/video-editor/export.js');const {newProject,makeClip}=await import('/js/lib/video-editor/model.js');
    const controller=new AbortController(),engine=await openEngine(controller.signal);const results=[];let active='';
    try{
      const cases=[['H.264 MP4','mp4','video/mp4',['-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac']],['H.264 MKV','mkv','application/octet-stream',['-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac']],['MPEG4 AVI','avi','video/x-msvideo',['-c:v','mpeg4','-c:a','pcm_s16le']],['ProRes MOV','mov','video/quicktime',['-c:v','prores_ks','-profile:v','2','-pix_fmt','yuv422p10le','-c:a','pcm_s16le']],['VP9 WebM','webm','video/webm',['-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','8','-lag-in-frames','0','-c:a','libopus']],['ProRes 10-bit HDR','mov','video/quicktime',['-c:v','prores_ks','-profile:v','2','-pix_fmt','yuv422p10le','-color_primaries','bt2020','-color_trc','smpte2084','-colorspace','bt2020nc','-c:a','aac']],['AV1 WebM','webm','video/webm',[]]];
      for(let i=0;i<cases.length;i++){
        const [label,extension,mime,codec]=cases[i],name='case'+i+'.'+extension;
        active=label;
        const code=(i===4||i===6)?0:await engine.ff.exec(['-y','-f','lavfi','-i','testsrc2=size=96x64:rate=10','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','0.6',...codec,'-threads','1',name]);
        if(code!==0)throw new Error('Fixture encoder failed: '+label);
        let payload;
        if(i===4||i===6){
          const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;const ctx=canvas.getContext('2d');const stream=canvas.captureStream(10);
          let nativeAudio; if(i===6){nativeAudio=new AudioContext();await nativeAudio.resume();const oscillator=nativeAudio.createOscillator(),gain=nativeAudio.createGain(),destination=nativeAudio.createMediaStreamDestination();gain.gain.value=.08;oscillator.connect(gain);gain.connect(destination);oscillator.start();destination.stream.getAudioTracks().forEach(t=>stream.addTrack(t));}
          const chunks=[],recorder=new MediaRecorder(stream,{mimeType:i===6?'video/webm;codecs=av1,opus':'video/webm;codecs=vp9'});recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
          recorder.start();let frame=0;const timer=setInterval(()=>{ctx.fillStyle=frame++%2?'#ee4533':'#3345ee';ctx.fillRect(0,0,96,64)},50);
          await new Promise(resolve=>{recorder.onstop=resolve;setTimeout(()=>recorder.stop(),650)});clearInterval(timer);stream.getTracks().forEach(t=>t.stop());payload=new Blob(chunks,{type:mime});await nativeAudio?.close();
        }else payload=await engine.ff.readFile(name);
        const file=new File([payload],name,{type:mime});
        if(i===6)window.__av1File=file;
        const asset=await readMedia(file,{signal:controller.signal,id:'case'+i});
        const el=document.createElement('video');el.preload='auto';el.muted=true;el.src=asset.url;await new Promise((r,j)=>{el.onloadeddata=r;el.onerror=()=>j(new Error('Prepared playback failed: '+label+' type='+asset.type+' '+el.error?.message));});
        const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;canvas.getContext('2d').drawImage(el,0,0,96,64);
        const pixels=canvas.getContext('2d').getImageData(0,0,96,64).data;const rgb=[...pixels].filter((_,index)=>index%4!==3);const variance=Math.max(...rgb)-Math.min(...rgb);
        if(i===4||i===6)await engine.ff.writeFile(name,new Uint8Array(await file.arrayBuffer()));
        const project=newProject();project.width=project.height=256;const clip=makeClip(asset,'v1',0);clip.duration=.4;project.clips.push(clip);
        const job=buildExport(project,new Map([[asset.id,asset]]),[{clipId:clip.id,name,hasAudio:i!==4}]);
        let exportedSize,audioPeak; if(i===6){const {nativeCompatibility}=await import('/js/lib/video-editor/native-compat.js');const cancellation=new AbortController();let cancelled=false;try{await nativeCompatibility(file,cancellation.signal,()=>cancellation.abort(),asset.duration);}catch(error){cancelled=error.name==='AbortError';}if(!cancelled)throw new Error('Native codec preparation cancellation failed');const blob=await exportProject(project,new Map([[asset.id,asset]]),{format:'mp4',quality:'high'},{signal:controller.signal,progress:()=>{}});exportedSize=blob.size;const audio=await new OfflineAudioContext(1,1,48000).decodeAudioData(await blob.arrayBuffer());audioPeak=Math.max(...audio.getChannelData(0));}else{const exported=await engine.ff.exec(job.args);if(exported!==0)throw new Error('Original codec could not export: '+label);exportedSize=(await engine.ff.readFile(job.output)).length;await engine.ff.deleteFile(job.output);}
        results.push({label,prepared:!!asset.previewFile,width:asset.width,height:asset.height,duration:asset.duration,variance,exportedSize,nativeNormalized:!!asset.renderFile,audioPeak});
        el.removeAttribute('src');el.load();URL.revokeObjectURL(asset.url);await engine.ff.deleteFile(name);
      }
      return results;
    }catch(error){throw new Error(active+': '+(error?.stack||error?.message||String(error)));}finally{engine.dispose();}
  })()`);
  assert.equal(results.length, 7); for (const r of results) { assert.equal(r.width, 96); assert.equal(r.height, 64); assert.ok(r.duration > .4); assert.ok(r.variance > 50); assert.ok(r.exportedSize > 1000); }
  assert.equal(results.find(r => r.label === 'ProRes MOV').prepared, true);
  assert.equal(results.find(r => r.label === 'ProRes 10-bit HDR').prepared, true, 'HDR receives consistent SDR preparation even when native decoding is available');
  assert.equal(results.find(r=>r.label==='AV1 WebM').nativeNormalized,true);assert.ok(results.find(r=>r.label==='AV1 WebM').audioPeak>.01,'AV1 normalization preserves sound');
  console.log('Modern codec/container matrix:', results);
  const image = await evaluate(`(async()=>{
    const {readMedia}=await import('/js/lib/video-editor/media.js'),{openEngine}=await import('/js/lib/video-editor/engine.js'),{buildExport}=await import('/js/lib/video-editor/export.js'),{newProject,makeClip}=await import('/js/lib/video-editor/model.js');
    const signal=new AbortController().signal;const file=new File(['<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"><rect width="96" height="64" fill="#e94f35"/></svg>'],'Graphic.svg',{type:'image/svg+xml'});
    const asset=await readMedia(file,{id:'graphic',signal});const engine=await openEngine(signal);
    try{await engine.ff.writeFile('graphic.png',new Uint8Array(await asset.renderFile.arrayBuffer()));const p=newProject();p.width=p.height=256;const c=makeClip(asset,'v1');c.duration=.2;p.clips.push(c);const job=buildExport(p,new Map([[asset.id,asset]]),[{clipId:c.id,name:'graphic.png',hasAudio:false}]);const code=await engine.ff.exec(job.args);return {code,size:(await engine.ff.readFile(job.output)).length,mime:asset.renderFile.type};}finally{engine.dispose();URL.revokeObjectURL(asset.url);}
  })()`);
  assert.equal(image.code, 0); assert.equal(image.mime, 'image/png'); assert.ok(image.size > 1000);
  // Verify that the UI persists native-only codec preparation in a portable project.
  await evaluate(`const files=new DataTransfer();files.items.add(window.__av1File);const input=document.querySelector('.ve-file-input');input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));`);
  await wait(`document.querySelectorAll('.ve-asset').length===1`);
  await evaluate(`document.querySelector('[data-action=add-asset]').click();document.querySelector('[data-action=export]').click();document.querySelector('[data-action=render-export]').click()`);
  await wait(`!document.querySelector('[data-action=download-export]').hidden || !document.querySelector('[data-action=render-export]').hidden`);
  assert.match(await evaluate('document.querySelector(".ve-export-progress span").textContent'), /Ready/);
  await evaluate(`document.querySelector('[data-action=close-dialog]').click();document.querySelector('[data-action=save]').click()`);
  await wait(`document.querySelector('.ve-status').textContent.startsWith('Project saved')`);
  const cached = await evaluate(`(async()=>{const {default:JSZip}=await import('/node_modules/.vite/deps/jszip.js');window.__av1Archive=(await window.__downloads.at(-1)).blob;const zip=await JSZip.loadAsync(window.__av1Archive);const data=JSON.parse(await zip.file('project.json').async('string'));return !!data.assets[0].renderPath && !!zip.file(data.assets[0].renderPath);})()`);
  assert.equal(cached, true, 'native codec recording is saved beside the unchanged source');
  await evaluate(`const files=new DataTransfer();files.items.add(new File([window.__av1Archive],'AV1.toolbox-video'));const input=document.querySelector('.ve-project-input');input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));`);
  await wait(`document.querySelector('.ve-status').textContent.startsWith('Project restored')`);
  await evaluate('location.hash="tools"');
  console.log('PASS: codec/container preview and original-source export matrix; H.264 MP4/MKV, MPEG4 AVI, ProRes MOV, VP9 WebM, 10-bit HDR, AV1 with audio and cancellation.');
} finally { ws.close(); }
