const text=(v,n=700)=>String(v||'').trim().slice(0,n);
const ids=['eye-section','taste-bud','animal-cell'];
export const VISUAL_CATALOG=Object.freeze({anatomy:ids,simulation:['diffusion','lens-focus'],model3d:['water','unit-cell','cube','sphere','body-system']});
export function normalizeVisual(block){
 const base={type:block.type,title:text(block.title,120),description:text(block.description)};
 if(!base.description)return null;
 if(block.type==='anatomy'&&ids.includes(block.subject))return {...base,subject:block.subject};
 if(block.type==='simulation'&&VISUAL_CATALOG.simulation.includes(block.model))return {...base,model:block.model};
 if(block.type==='model3d'&&VISUAL_CATALOG.model3d.includes(block.model))return {...base,model:block.model,system:['skeletal','muscular','nervous','cardiovascular','digestive','respiratory','endocrine','urinary'].includes(block.system)?block.system:'nervous'};
 if(block.type==='chart'&&Array.isArray(block.series)){
  const series=block.series.filter(s=>s&&typeof s==='object').slice(0,4).map(s=>({label:text(s.label,80),pts:(Array.isArray(s.points)?s.points:[]).filter(p=>Array.isArray(p)&&p.length===2&&p.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e9)).slice(0,120)})).filter(s=>s.pts.length);
  if(series.length)return {...base,style:block.style==='bars'?'bars':'points',xLabel:text(block.xLabel,100),yLabel:text(block.yLabel,100),dataNote:text(block.dataNote,300)||'Illustrative data supplied by the tutor; not a measured experiment.',series};
 }
 if(block.type==='process'&&Array.isArray(block.frames)){
  const frames=block.frames.slice(0,8).filter(f=>f&&f.svg&&f.description).map(f=>({label:text(f.label,100),description:text(f.description),svg:text(f.svg,6000)}));
  if(frames.length>1)return {...base,frames};
 }
 if(block.type==='generated-image'&&block.prompt)return {...base,prompt:text(block.prompt,1600)};
 return null;
}
export const VISUAL_INSTRUCTIONS=`
Choose a representation because it explains THIS concept, not because a lesson has started. Everyday entry questions usually need no visual yet. Never default to boxes joined by arrows for anatomy or physical processes. Choose a curated anatomy illustration for structure, a labelled component SVG for inspection, a process timeline for change over time, a graph for numerical relationships, a simulation for exploring a variable, a 3D model for spatial relationships, and generated educational imagery only when these are insufficient. State simplifications, data provenance and limits; no representation guarantees scientific accuracy.
Additional block types:
{"type":"anatomy","subject":"eye-section|taste-bud|animal-cell","title":"...","description":"Why this anatomical view helps"}. These are built-in, labelled, selectable anatomical cross-sections, not generated flowcharts.
{"type":"illustration","svg":"...","description":"...","parts":[{"id":"retina","label":"Retina","description":"What this component does"}]}. Mark selectable SVG groups with data-part="retina"; use only listed parts. Never place controls, scripts or resources inside SVG.
{"type":"process","title":"...","description":"...","frames":[{"label":"Step","description":"What changes and why","svg":"..."},...]}. At most 8 accurate frames. User-controlled playback, no autoplay.
{"type":"chart","title":"...","description":"...","xLabel":"Quantity (units)","yLabel":"Quantity (units)","dataNote":"Measured source or explicitly illustrative data","style":"points|bars","series":[{"label":"...","points":[[0,1],[1,2]]}]}.
{"type":"simulation","model":"diffusion|lens-focus","title":"...","description":"What to vary and observe"}. Diffusion is a simplified random-particle model; lens-focus is an ideal thin lens, not an anatomical eye or clinical model. Ask for a prediction before an experiment when useful, then WAIT for their answer before revealing the outcome.
{"type":"model3d","model":"water|unit-cell|cube|sphere|body-system","system":"nervous","title":"...","description":"What spatial feature to inspect"}. body-system loads the real BodyParts3D atlas system after a tap; it is not a source of detailed eyeball geometry. Water shows approximate ball-and-stick bond geometry, not actual atom sizes. Use only supported models.
{"type":"generated-image","prompt":"Non-identifying, specific educational illustration request","title":"...","description":"What it must explain, and why existing representations are insufficient"}. Generated images require a configured image service; do not promise an image was created or fabricate its source. Never use a generated image as verified evidence or a diagnostic reference.
Every meaningful learner question MUST use a question block with kind direction|experience|understanding|prediction|application|transfer|reflection|clarification and a concept ID when known. Put it LAST. Do not put learner questions in text blocks, automatically answer them, or include the next teaching step after them. You may include a visual before a question when the learner needs it to answer.
In addition to blocks, return teaching:{introduced:true,focus:"concept-id",addressedOutcomes:["verified-outcome-id"],observation:{concept:"concept-id",kind:"partial|misconception|reasoned",quote:"literal excerpt from the current substantive learner answer",explanation:"optional concise feedback addressing that exact reasoning"},experienceRef:{source:"authorized source",id:"record id actually used"},knowledgeMap:{subject:"...",concepts:[{id:"...",title:"...",prerequisites:[],essential:true}]}}. introduced is true only if you actually explained the focus concept, not merely asked about it. observation is optional; omit it for interests, agreement or unsupported inferences. knowledgeMap is only needed for a new subject without a map. This metadata is internal and never shown as an administrative form.
`;
