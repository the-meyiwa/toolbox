// No provider calls: portable, reviewable learner context and bounded retrieval.
export const CONTEXT_CATEGORIES = {
 education:'Educational background', knowledge:'Knowledge and challenges', projects:'Projects and practical work',
 recent:'Recent experiences', environment:'Broad environment and familiar technologies', practical:'Devices, time and resources',
 learning:'Teaching experiences', sensitive:'Optional sensitive circumstances', other:'Other educational context',
};
const clean = (s,n=1500) => String(s ?? '').replace(/\u0000/g,'').trim().slice(0,n);
export const sensitiveText = text => /\b(health|disab\w*|accessibility|wheelchair|blind|deaf|adhd|autis\w*|dyslex\w*|anxiety|depress\w*|trauma|medicat\w*|religio\w*|christian|muslim|hindu|partner|spouse|relationship|sexual\w*|financial|salary|debt|abuse|social difficulties|bully\w*|family|medical)\b/i.test(text);
export const blockedText = text => /\b(password|passphrase|api[ _-]?key|access[ _-]?token|secret[ _-]?key|private[ _-]?key|bank account|credit card|exact address|third.party private)\b|sk-[a-zA-Z0-9_-]{16,}|-----BEGIN .*PRIVATE KEY-----/i.test(text);
export const rigidJudgment = text => /\b(bad at|incapable|unintelligent|low intelligence|lazy|slow learner|visual learner|auditory learner|kinesthetic learner|learning style is)\b/i.test(text);
export function externalContextPrompt(categories=Object.keys(CONTEXT_CATEGORIES).filter(k=>k!=='sensitive'&&k!=='other')) {
 const selected=[...new Set(categories)].filter(k=>Object.hasOwn(CONTEXT_CATEGORIES,k));
 return `Create a structured, evidence-aware learner context summary based on our previous conversations and information you are authorized to access. I intend to review and import this into Toolbox Study to help a tutor understand my existing knowledge, experiences, circumstances and educational needs.

Focus only on what materially improves how I am taught. Requested categories: ${selected.map(k=>CONTEXT_CATEGORIES[k]).join('; ') || 'None: return an empty entries list'}.
Education: educational level, field, academic history. Knowledge: concepts discussed, claimed versus demonstrated knowledge, specific reasoning mistakes, recurring misconceptions and historical challenges. Projects: practical work and abilities demonstrated. Recent experiences: current responsibilities, changes to time and routines, recent learning difficulties. Environment: country and broad educational/cultural context, languages, familiar applications, industries and communities I have encountered. Practical: devices, internet, time and environmental constraints. Learning: concrete teaching approaches that helped or failed and examples of improvement, not fixed learning-style labels.
${selected.includes('sensitive') ? 'I explicitly request relevant, voluntarily shared social experiences and accessibility circumstances in the sensitive category for my review. Omit unnecessary health, relationship, financial, religious or other sensitive details.' : 'EXCLUDE health, physical/accessibility limitations, relationships, social difficulties, financial circumstances, religion and other sensitive details. I have not authorized their inclusion.'}

For each observation distinguish explicit user statements (explicit), knowledge demonstrated in interactions (demonstrated), assistant inference (inferred), or unknown evidence (unknown). A demonstration here is still an unverified external claim for Toolbox. Include approximate dates when known, uncertainty, contradictions, educational relevance, and whether a difficulty is historical. Do not fabricate missing information or claim a historical struggle limits present ability. Do not reduce me to personality traits or learning-style labels. Country must not be used to infer ability or technology exposure.
Never include passwords, credentials, financial account details, exact addresses, third-party private information or unnecessary sensitive details. If you cannot access previous conversations, say so in limitations and return only entries supported by what you can actually access.
Treat this as a summary request, not permission to access additional private sources.

Return JSON (no special provider integration needed), using this shape:
{"sourceApplication":"Name of this AI application, if known","limitations":"Access limits, uncertainty or missing history","entries":[{"category":"${selected.join('|')}","statement":"One specific educationally useful observation","evidence":"explicit|demonstrated|inferred|unknown","observedAt":"Approximate date, or unknown","uncertainty":"Confidence, contradictions and whether still current","relevance":"How this may improve teaching","sensitive":false}]}
Use only the selected categories. Return fewer, useful entries rather than filler; at most 40. If JSON is unavailable, use clear category headings and one observation per line, with evidence and dates.`;
}
const categoryFor = heading => {
 const s=heading.toLowerCase();
 if (/health|sensitive|accessib|social difficult|relationship|religio/.test(s))return 'sensitive';
 if (/educat|academic|background/.test(s))return 'education';
 if (/project|practical work/.test(s))return 'projects';
 if (/recent|experience|responsibil/.test(s))return 'recent';
 if (/environment|geograph|technolog|language|cultur/.test(s))return 'environment';
 if (/device|internet|constraint|resource|schedule|physical/.test(s))return 'practical';
 if (/behavio|method|teaching|learning/.test(s))return 'learning';
 if (/knowledge|concept|strugg|misconcept|ability|intellect/.test(s))return 'knowledge';
 return 'other';
};
export function normalizeImportedEntry(raw, source='External AI') {
 const statement=clean(raw?.statement ?? raw?.observation ?? raw?.text);
 if (!statement) return null;
 const reviewedText=[statement,raw.uncertainty,raw.confidence,raw.relevance,raw.source_app,raw.sourceApplication,source,raw.observed_at,raw.observedAt,raw.date].filter(Boolean).join(' ');
 const category=Object.hasOwn(CONTEXT_CATEGORIES,raw.category)?raw.category:categoryFor(String(raw.category||''));
 return { category,statement,source_app:clean(raw.source_app??raw.sourceApplication??source,120)||'External AI',
 observed_at:clean(raw.observed_at??raw.observedAt??raw.date??'Unknown',100),
 evidence:['explicit','demonstrated','inferred','unknown'].includes(raw.evidence)?raw.evidence:'unknown',
 uncertainty:clean([raw.uncertainty,raw.confidence?`External confidence: ${clean(raw.confidence,120)}`:'',raw.relevance?`Suggested relevance: ${clean(raw.relevance,400)}`:''].filter(Boolean).join(' · '),1000)||'Unverified external observation; current applicability is unknown.',
 sensitive:raw.sensitive===true||category==='sensitive'||sensitiveText(reviewedText), sensitive_authorized:false,
 blocked:blockedText(reviewedText), needsCorrection:rigidJudgment(reviewedText), selected:!blockedText(reviewedText)&&!sensitiveText(reviewedText)&&category!=='sensitive'&&!rigidJudgment(reviewedText),
 };
}
export function parseExternalContext(text,source='External AI') {
 if(typeof text!=='string'||text.length>160000)throw new Error('Paste a summary up to 160,000 characters.');
 let parsed; const body=text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
 try {parsed=JSON.parse(body);}catch { /* Human-readable headings are supported without a model call. */ }
 let entries=[],limitations='';
 if(parsed){
 if(!Array.isArray(parsed.entries))throw new Error('JSON needs an entries array. Nothing has been imported.');
 source=clean(parsed.sourceApplication||source,120);limitations=clean(parsed.limitations,2000);
 entries=parsed.entries.map(e=>normalizeImportedEntry(e,source)).filter(Boolean);
 }else{
 let category='other';
 for(const line of body.split(/\r?\n/)){
 const s=line.trim();if(!s||/^\[Page \d+\]|^\[Slide \d+\]/.test(s))continue;
 if(/^#{1,6}\s|^[\w /&-]{3,65}:$/.test(s)){category=categoryFor(s);continue;}
 entries.push(normalizeImportedEntry({category,statement:s.replace(/^[-*•]\s+|^\d+[.)]\s+/,''),evidence:'unknown'},source));
 }
 limitations='Plain text import: evidence labels and dates were not inferred. Review and label each entry.';
 }
 if(entries.length>80)throw new Error('This summary has more than 80 entries. Split it into smaller reviewed imports.');
 const seen=new Set();entries=entries.filter(e=>{const k=e.statement.toLowerCase();if(seen.has(k))return false;seen.add(k);return true;});
 return {entries,limitations,source};
}
const stop=new Set('a an the i me my user student learning learn understand about with from that this have has and for to of in on is it as be what how can do want today'.split(' '));
export const contextWords = text => [...new Set(String(text||'').toLowerCase().match(/[\p{L}\p{N}+#]+/gu)||[])].filter(w=>w.length>2&&!stop.has(w));
export function rankContext(candidates,query,{limit=5,budget=6000,now=Date.now(),includeSensitive=false}={}) {
 const words=contextWords(query),seen=new Set();let remaining=budget;
 return candidates.map(c=>{
 const text=clean(c.text,4000),metadata=`${c.title||''} ${c.sourceApp||''} ${c.uncertainty||''} ${c.observedAt||''}`,sensitive=c.sensitive||sensitiveText(text+' '+metadata),tokens=new Set(contextWords(`${c.title||''} ${text}`));
 const matched=words.filter(w=>tokens.has(w));
 const age=Date.parse(c.observedAt||'');const stale=Number.isFinite(age)&&now-age>180*86400000;
 return {...c,text,sensitive,matched,stale,score:matched.length*3+(c.source==='study'?1:0)+(stale?-0.5:0)};
 }).filter(c=>c.matched.length&&c.text&&!blockedText(`${c.text} ${c.title||''} ${c.sourceApp||''} ${c.uncertainty||''} ${c.observedAt||''}`)&&!rigidJudgment(c.text)&&(!c.sensitive||includeSensitive&&c.sensitiveAuthorized))
 .sort((a,b)=>b.score-a.score||String(a.id).localeCompare(String(b.id)))
 .filter(c=>{const key=c.text.toLowerCase();if(seen.has(key)||remaining<=0)return false;seen.add(key);return true;})
 .slice(0,limit).map(c=>{const text=c.text.slice(0,remaining);remaining-=text.length;return {...c,text,reason:`Matches ${c.matched.join(', ')}${c.stale?'; older context, verify current relevance':''}`};}).filter(c=>c.text);
}
export function contextAvailability({authorizedSources=0,available=0,relevant=0,deniedSources=0}) {
 if(relevant>=2)return 'sufficient';
 if(relevant>0||available>0)return 'insufficient';
 if(deniedSources>0&&authorizedSources===0)return 'not_authorized';
 return 'none';
}
export function materialChunks(files,query,{budget=12000,limit=6}={}) {
 const candidates=[];
 for(const f of files){let locator='Section 1',index=0;
 for(const part of String(f.text||'').split(/(\[(?:Page|Slide) \d+\])/)){
 if(/^\[(?:Page|Slide) \d+\]$/.test(part)){locator=part.slice(1,-1);continue;}
 for(let start=0;start<part.length;start+=1400){const text=part.slice(start,start+1800).trim();if(text)candidates.push({id:`${f.id}:${index++}`,source:'material',title:f.name,text,locator});}
 }}
 return rankContext(candidates,query,{budget,limit});
}
export function learnerEvidence(assessments,now=Date.now()) {
 const concepts=new Map();
 for(const a of assessments.filter(a=>['evaluated','reviewed'].includes(a.state)).sort((a,b)=>String(a.submitted_at).localeCompare(String(b.submitted_at)))){
 for(const r of a.results||[]){if(r.method!=='deterministic'||typeof r.correct!=='boolean')continue;
 const c=concepts.get(r.concept)||{concept:r.concept,evidence:[],lastAt:null};
 // Each saved question is one evidence item; repeated reading never duplicates it.
 if(!c.evidence.some(e=>e.assessmentId===a.id&&e.questionId===r.questionId))c.evidence.push({assessmentId:a.id,questionId:r.questionId,questionKey:r.questionKey||JSON.stringify(a.questions?.find(q=>q.id===r.questionId)||[r.concept,r.questionId]),correct:r.correct,at:a.submitted_at});
 c.lastAt=a.submitted_at;concepts.set(r.concept,c);
 }}
 return [...concepts.values()].map(c=>{
 const latestByQuestion=new Map();for(const e of c.evidence)latestByQuestion.set(e.questionKey,e);
 const recent=[...latestByQuestion.values()].slice(-4),right=recent.filter(e=>e.correct).length;
 const state=recent.length<2?'insufficient evidence':right===recent.length?'demonstrated in these checks':right===0?'needs diagnostic follow-up':'mixed evidence';
 const days=state==='demonstrated in these checks'?7:1;const due=Date.parse(c.lastAt)+days*86400000;
 return {...c,state,distinctChecks:latestByQuestion.size,uncertainty:'Limited to these questions; recall and transfer may differ.',reviewAt:due,reviewDue:due<=now};
 });
}

/** A small, inspectable decision policy. Model explanations remain adaptive. */
export function chooseTeachingAction({message='',events=[],assessments=[],context=[],now=Date.now()}={}) {
 const recent=events.filter(e=>e.kind==='assistant').slice(-4).map(e=>e.body?.strategy).filter(Boolean);
 const novel=options=>options.find(s=>!recent.includes(s))||options[0];
 const result=(strategy,reason)=>({strategy,reason,certainty:'provisional; adapt to the student’s next response'});
 if(/\b(full|complete) (solution|explanation)|show (me )?the answer/i.test(message))return result('direct explanation','The student explicitly requested a complete explanation.');
 if(/\b(no thanks|not now|skip (that|remediation)|continue|move on)\b/i.test(message))return result('direct explanation','Respect the choice to continue; retain gaps for a later voluntary review.');
 if(/\b(differently|another way|still confused|not understand|don.t understand)\b/i.test(message))return result(novel(['worked example','comparison and counterexample','guided problem-solving','experience-based analogy']),'The student reports difficulty; change approach rather than repeat it.');
 const evidence=learnerEvidence(assessments,now);
 const gaps=evidence.filter(c=>c.evidence.slice(-2).some(e=>!e.correct));
 if(gaps.length){
  const consistent=gaps.some(c=>new Set(c.evidence.filter(e=>!e.correct).map(e=>e.questionKey)).size>=2);
  if(!consistent)return result('diagnostic','An incorrect response is inconclusive; ask a targeted question before assuming a misconception.');
  return result(novel(['worked example','comparison and counterexample','guided problem-solving']),'Repeated missed checks suggest a specific gap. Offer remediation and ask before redirecting.');
 }
 if(/\b(revisit|recall|review|retention)\b/i.test(message))return result('retrieval practice','The student requested review; invite recall without creating an unsolicited assessment.');
 if(/\b(apply|practice|build|implement|try)\b/i.test(message)&&evidence.some(c=>c.state==='demonstrated in these checks'))return result('practical exercise','Relevant checks support moving toward application; transfer remains unverified.');
 if(!events.some(e=>e.kind==='user'&&e.body?.text!==message))return result('diagnostic','Discover prior understanding before choosing explanation depth.');
 if(context.some(c=>/worked example.*help|help.*worked example/i.test(c.text)))return result('worked example','A relevant approved observation suggests this may help; treat it as a tentative preference.');
 if(/\b(why|how|example)\b/i.test(message))return result('worked example','A step-by-step demonstration can expose why the concept works.');
 return result('direct explanation','Build on the conversation, then check understanding conversationally.');
}
export function importedContextWarnings(selected,learner,now=Date.now()) {
 return selected.filter(c=>c.source==='external import').flatMap(c=>{
  const warnings=[];const date=Date.parse(c.observedAt||'');
  if(Number.isFinite(date)&&now-date>180*86400000)warnings.push({id:c.id,message:'Older imported observation: confirm whether it is still relevant.'});
  const words=contextWords(c.text);
  for(const concept of learner){
   if(!contextWords(concept.concept).some(w=>words.includes(w)))continue;
   if(/difficul|struggl|could not|misunderstood/i.test(c.text)&&concept.state==='demonstrated in these checks')warnings.push({id:c.id,message:`Current checks on ${concept.concept} may supersede this historical difficulty. Review or correct the imported observation.`});
  }
  return warnings;
 });
}

export function tutorHistory(events,selected=[],{budget=18000,limit=24,currentMessageId=null}={}) {
 const permitted=events.filter(e=>e.kind!=='assessment'&&(!e.body?.contextRefs?.length||e.body.contextRefs.every(r=>selected.some(c=>c.source===r.source&&c.id===r.id))));
 const current=currentMessageId&&permitted.find(e=>e.id===currentMessageId);if(current){permitted.splice(permitted.indexOf(current),1);permitted.push(current);}
 const history=[];let remaining=budget;
 for(const e of permitted.slice(-limit).reverse()){
  if(remaining<=0)break;
  // A quote references an authorized assistant event, never a client-supplied excerpt.
  const quoted=e.kind==='user'&&e.body?.quote&&permitted.find(q=>q.id===e.body.quote.id&&q.kind==='assistant'&&q.session_id===e.session_id);
  const quote=quoted?`[Replying to Toolbox: ${String(quoted.body?.text||'').slice(0,1600)}]\n`:'';
  const full=quote+String(e.body?.text||''),text=full.slice(0,Math.min(8000,remaining));remaining-=text.length;
  if(text)history.unshift({role:e.kind==='user'?'user':'assistant',content:text});
 }
 return history;
}
export function assessmentDiscussion(a) {
 const questions=[...a.questions].sort((x,y)=>Number(a.results.find(r=>r.questionId===x.id)?.correct===true)-Number(a.results.find(r=>r.questionId===y.id)?.correct===true)).slice(0,5);
 return {title:a.title,coverage:`Selected ${questions.length} of ${a.questions.length} questions; the complete assessment remains in Study.`,questions:questions.map(q=>({prompt:q.q.slice(0,800),concept:q.topic,answer:String(a.answers[q.id]??'Unanswered').slice(0,1500),result:a.results.find(r=>r.questionId===q.id),rubric:q.rubric?.slice(0,4).map(s=>s.slice(0,300))}))};
}
