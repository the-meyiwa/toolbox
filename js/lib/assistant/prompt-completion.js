import { getSetting, onSettingsChange } from '../settings.js';
const sensitive = /(?:password|secret|bearer|api[_ -]?key|token)\s*[:=]|eyJ[\w-]{8,}|[\w+/=-]{32,}|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i;
export function recentPromptCandidates(conversations,limit=60){
  const candidates=[];
  for(const chat of conversations){const messages=chat.messages || [];for(let index=messages.length-1;index>=0;index--){const message=messages[index];if(message.role!=='user')continue;const value=message.displayText || message.content;if(typeof value==='string' && value.length<=200)candidates.push(value);if(candidates.length>=limit)return candidates;}}
  return candidates;
}
export function promptCompletion(prefix, candidates = []) {
  if (prefix.length < 3 || prefix.length > 180 || sensitive.test(prefix)) return '';
  const match = candidates.find(value => typeof value==='string' && value.length>prefix.length && value.length<=200 && !/[\r\n]/.test(value) && !sensitive.test(value) && value.toLowerCase().startsWith(prefix.toLowerCase()));
  const suffix=match ? match.slice(prefix.length) : '';
  return suffix.trim() ? suffix : '';
}
export function installPromptCompletion(input, { candidates, ghost, accept }) {
  let suffix='',composing=false,dismissed='';
  const update=()=>{
    suffix = !composing && getSetting('usageLearning')!==false && input.selectionStart===input.value.length && input.selectionEnd===input.value.length && dismissed!==input.value ? promptCompletion(input.value,candidates()) : '';
    ghost.replaceChildren();
    if(suffix){const prefix=document.createElement('span');prefix.className='ast-ghost-prefix';prefix.textContent=input.value;ghost.append(prefix,document.createTextNode(suffix));}
    accept.hidden=!suffix;ghost.hidden=!suffix;ghost.scrollTop=input.scrollTop;
  };
  const apply=()=>{if(!suffix)return;input.value+=suffix;suffix='';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();};
  const key=event=>{if(event.key==='Tab'&&suffix&&!event.shiftKey&&!composing){event.preventDefault();event.stopImmediatePropagation();apply();}else if(event.key==='Escape'&&suffix){dismissed=input.value;update();}};
  const start=()=>{composing=true;update();},end=()=>{composing=false;update();};
  input.addEventListener('input',update);input.addEventListener('click',update);input.addEventListener('keyup',update);input.addEventListener('scroll',update);input.addEventListener('keydown',key);input.addEventListener('compositionstart',start);input.addEventListener('compositionend',end);accept.addEventListener('click',apply);
  const stopSettings=onSettingsChange(update);
  return ()=>{stopSettings();input.removeEventListener('input',update);input.removeEventListener('click',update);input.removeEventListener('keyup',update);input.removeEventListener('scroll',update);input.removeEventListener('keydown',key);input.removeEventListener('compositionstart',start);input.removeEventListener('compositionend',end);accept.removeEventListener('click',apply);};
}
