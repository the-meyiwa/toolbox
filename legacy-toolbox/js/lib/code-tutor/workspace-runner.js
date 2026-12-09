import {WorkspaceFS} from '../playground/vfs.js';
import {Shell,EMPTY_INPUT} from '../playground/shell.js';
import {registerCoreCommands} from '../playground/commands-core.js';
import {registerDevCommands,runCommandFor} from '../playground/commands-dev.js';
import {buildPreview,staticSource} from '../playground/preview.js';
export function workspaceChecks(tests,source,output,ok=true){return tests.map(t=>{let pass=false;try{pass=ok&&(t.src?new RegExp(t.src,'m').test(source):t.nosrc?!new RegExp(t.nosrc,'m').test(source):t.out?new RegExp(t.out,'m').test(output):false);}catch{}return {pass,message:pass?'':t.msg||'The running result does not match this check yet.'};});}
export async function runWorkspace(path,code,tests,{signal,frame,onStatus,onPipeline}={}){
 const files={...path.files,[path.file]:code};
 if(path.template==='blank'){delete files['README.md'];}
 const vfs=new WorkspaceFS({files});
 let output='',errors='',status=0;
 const append=s=>{output=(output+s).slice(-200000);};
 if(path.lang==='stack-web'){
  const channel='ct-'+Math.random().toString(36).slice(2);
  const document=await buildPreview({source:staticSource(vfs),vfs,channel});
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
  frame.setAttribute('sandbox','allow-scripts');
  const result=await new Promise((resolve,reject)=>{
    let timer;
    const finish=()=>{frame.contentWindow?.postMessage({stopTutor:channel},'*');clearTimeout(timer);window.removeEventListener('message',receive);signal?.removeEventListener('abort',abort);};
    const abort=()=>{finish();frame.srcdoc='';reject(new DOMException('Cancelled','AbortError'));};
    const receive=e=>{
      if(e.source!==frame.contentWindow)return;
      if(e.data?.__pg===channel&&e.data.type==='console'){append(e.data.text+'\n');if(e.data.level==='error')errors+=e.data.text+'\n';}
      if(e.data?.tutor!==channel)return;
      const text=(e.data.text||'')+'\n'+output;
      if(tests.filter(t=>t.out).every(t=>new RegExp(t.out,'m').test(text))&&!errors){finish();resolve(text);}
    };
    window.addEventListener('message',receive);signal?.addEventListener('abort',abort,{once:true});
    timer=setTimeout(()=>{finish();resolve(output);},25000);
    const probe='<script>var n=0,t=setInterval(function(){parent.postMessage({tutor:'+JSON.stringify(channel)+',text:document.body.innerText},"*");if(++n>170)clearInterval(t)},150);addEventListener("message",function(e){if(e.source===parent&&e.data&&e.data.stopTutor==='+JSON.stringify(channel)+')clearInterval(t)});</script>';
    frame.srcdoc=document.html.replace(/<\/body>/i,probe+'</body>');
  });
  output=result;status=errors?1:0;
 }else{
  const host={status:onStatus,pipeline:onPipeline};const shell=new Shell({vfs,host});registerCoreCommands(shell);registerDevCommands(shell,host);
  onStatus?.(path.remote?'Compiling with the Playground compiler…':'Starting the Playground runtime…');
  status=await shell.execute(runCommandFor(vfs,path.file),{stdout:{write:append},stderr:{write:s=>{errors=(errors+s).slice(-200000);append(s);}},stdin:EMPTY_INPUT,signal});
 }
 const clean=output.replace(/\x1b\[[0-9;]*m/g,'');
 return {results:workspaceChecks(tests,code,clean,status===0),logs:[{kind:status?'error':'log',text:clean}],error:status?errors||'The program did not finish successfully.':null};
}
