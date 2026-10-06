// Pure state model. Progress is emitted by running code, never a timer simulation.
export class PipelineState {
  constructor(){ this.reset(); }
  reset(name='Machine learning'){ this.name=String(name).slice(0,160); this.status='running'; this.stages=[]; this.metrics=new Map(); this.started=Date.now(); this.finished=null; }
  update(m){
    if(m.event==='reset'){this.reset(m.name);return;}
    if(this.status!=='running') return;
    if(m.event==='finish'){
      this.status=['complete','failed','stopped'].includes(m.status)?m.status:'failed'; this.finished=Date.now();
      for(const s of this.stages) if(s.status==='running'){s.status=this.status==='complete'?'failed':this.status; s.ended=this.finished;}
      for(const s of this.stages) if(s.status==='pending') s.status='skipped';
      if(this.status==='complete' && this.stages.some(s=>s.status==='failed')) this.status='failed';
      return;
    }
    if(m.event==='metric'){
      const value=Number(m.value), name=String(m.name||'Metric').slice(0,80);
      if(Number.isFinite(value) && (this.metrics.has(name)||this.metrics.size<24)) this.metrics.set(name,{value,history:[...(this.metrics.get(name)?.history||[]),value].slice(-100)});
      return;
    }
    if(m.event==='stage'){
      const id=String(m.id||m.name||'stage').slice(0,80);
      let stage=this.stages.find(s=>s.id===id);
      if(!stage){if(this.stages.length>=32)return;stage={id,name:String(m.name||id).slice(0,100),status:'pending',progress:null};this.stages.push(stage);}
      if(['running','complete','failed'].includes(m.status)) stage.status=m.status;
      if(stage.status==='running' && !stage.started) stage.started=Date.now();
      if(stage.status==='complete'||stage.status==='failed') stage.ended=Date.now();
      if(m.progress!=null && Number.isFinite(Number(m.progress))) stage.progress=Math.max(0,Math.min(1,Number(m.progress)));
      stage.detail=String(m.detail||'').slice(0,240);
    }
  }
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderPipeline(state){
  const duration=((state.finished||Date.now())-state.started)/1000;
  return `<div class="cpg-ml-head"><div><strong>${esc(state.name)}</strong><p>Runs on your device · Python / scikit-learn</p></div><span class="cpg-ml-status is-${state.status}" role="status">${esc(state.status)} · ${duration.toFixed(1)}s</span><div class="cpg-ml-actions"><button type="button" class="cpg-btn-sm" data-ml-log>View log</button><button type="button" class="cpg-btn-sm" data-ml-stop ${state.status !== 'running' ? 'disabled' : ''}>Stop training</button></div></div>
    <ol class="cpg-ml-stages">${state.stages.map((s,i)=>`<li class="is-${s.status}"><span class="cpg-ml-node">${s.status==='complete'?'✓':s.status==='failed'?'!':i+1}</span><div><strong>${esc(s.name)}</strong><small>${esc(s.detail||s.status)}</small>${s.progress!==null?`<progress max="1" value="${s.progress}" aria-label="${esc(s.name)} progress"></progress>`:''}</div></li>`).join('')}</ol>
    ${state.metrics.size?`<div class="cpg-ml-metrics">${[...state.metrics].map(([name,m])=>`<div><span>${esc(name)}</span><strong>${Number(m.value.toPrecision(5))}</strong><svg viewBox="0 0 120 24" role="img" aria-label="${esc(name)} history"><polyline points="${m.history.map((v,i)=>{const lo=Math.min(...m.history),hi=Math.max(...m.history);return `${i*120/Math.max(1,m.history.length-1)},${22-(v-lo)*20/(hi-lo||1)}`;}).join(' ')}"/></svg></div>`).join('')}</div>`:''}
    ${!state.stages.length?'<p class="cpg-ml-empty">Run <code>ml pipeline.py</code> to see data preparation, training and evaluation as they happen. Add stages to any script with <code>from toolbox_pipeline import stage, metric, progress</code>.</p>':''}`;
}
