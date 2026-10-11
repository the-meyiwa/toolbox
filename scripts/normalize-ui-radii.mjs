// UI geometry migration. Exact circles, zero/flush corners and inheritance stay
// intact; every other numeric UI corner resolves to the same design token.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';

const tokens = new Set(['--radius-xs','--radius-sm','--radius-md','--radius-lg','--radius-control-sm','--radius-control','--radius-control-lg','--au-r','--cpg-radius','--mind-r','--mo-r','--mu-art-r','--mu-radius','--nt-radius','--mnav-r']);
const length=/\b(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)\b/g;
function corners(value) {
  if(/^\s*22%\s*$/.test(value)) return 'var(--radius-ui)';
  if(value.includes('%')) return value;
  return value.replace(length,number=>parseFloat(number)===0?number:'var(--radius-ui)').replace(/var\(--radius-pill\)/g,'var(--radius-ui)');
}
export function normalize(source,path) {
  if(path==='css/tokens.css') {
    source=source.replace(/\/\* Soft geometry:[^\n]+\*\//,'/* One radius for rectangular UI surfaces; circles keep their own geometry. */');
    if(!source.includes('--radius-ui:')) source=source.replace('  --radius-xs:', '  --radius-ui: 14px;\n  --radius-xs:');
  }
  source=source.replace(/(border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*)([^;\n}\"']+)/g,(_match,prefix,value)=>prefix+corners(value));
  source=source.replace(/(\.(?:borderRadius|borderTopLeftRadius|borderTopRightRadius|borderBottomLeftRadius|borderBottomRightRadius)\s*=\s*)(['\"])([^'\"]+)\2/g,(_match,prefix,quote,value)=>prefix+quote+corners(value)+quote);
  source=source.replace(/(--[\w-]+\s*:\s*)([^;\n}]+)/g,(match,prefix,value)=>tokens.has(prefix.split(':')[0].trim())?prefix+corners(value):match);
  return source;
}
const tracked=execFileSync('git',['ls-files','css','js','index.html'],{encoding:'utf8'}).trim().split('\n');
const paths=tracked.filter(path=>/\.(css|js|html)$/.test(path)&&!/(?:\/dist\/|\/vendor\/|\/docs\/|\/swiftling\/|\/playground\/(?:templates|preview|ide-preview)\.js|\/code-tutor\/course-[^/]+\.js|language-starters|code-examples)/.test(path));
const records=[];
for(const path of paths) {
  const current=fs.readFileSync(path,'utf8');
  if(!/border(?:-[\w-]+)?-radius|\.border\w*Radius|--radius-/.test(current)) continue;
  const next=normalize(current,path);
  const head=execFileSync('git',['show',`HEAD:${path}`],{encoding:'utf8',maxBuffer:16*1024*1024});
  const staged=normalize(head,path);
  if(current!==next) fs.writeFileSync(path,next);
  if(head!==staged) records.push({path,content:staged});
}
// Staging from HEAD keeps pending feature work out of this visual-only release.
if(process.argv.includes('--stage')) for(const record of records) {
  const object=execFileSync('git',['hash-object','-w','--stdin'],{input:record.content,encoding:'utf8'}).trim();
  const mode=execFileSync('git',['ls-files','-s','--',record.path],{encoding:'utf8'}).split(' ')[0];
  execFileSync('git',['update-index','--cacheinfo',`${mode},${object},${record.path}`]);
}
console.log(`Normalized shared UI corners in ${records.length} tracked files${process.argv.includes('--stage')?' and staged only radius changes':''}.`);
