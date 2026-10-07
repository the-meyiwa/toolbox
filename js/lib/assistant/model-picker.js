import {getCurrentUser,refreshUserSession} from '../supabase.js';
import {usesAutomaticAssistant} from '../account-policy.js';
const permissions=new Map();
const key=scope=>'toolbox_assistant_model_'+scope+'_'+(getCurrentUser()?.id||'guest');
export function modelSelection(scope='main') {
  const user=getCurrentUser();if(!user||usesAutomaticAssistant(user)||!permissions.get(user.id))return null;
  try {const value=JSON.parse(localStorage.getItem(key(scope)));return value?.provider&&value?.model?value:null;}catch{return null;}
}
export function mountModelPicker(host,scope='main') {
  let dead=false,revision=0;
  const load=async()=>{
    const ticket=++revision;host.innerHTML="";host.hidden=true;
    const user=getCurrentUser();if(!user)return;
    if(usesAutomaticAssistant(user)){permissions.delete(user.id);return;}
    try {
      let res=await fetch('/api/assistant/v2/providers',{headers:{Authorization:'Bearer '+user.token}});
      if(res.status===401&&user.refreshToken){const fresh=await refreshUserSession();res=await fetch('/api/assistant/v2/providers',{headers:{Authorization:'Bearer '+fresh.token}});}
      if(!res.ok)throw Error('Unavailable');const data=await res.json();
      if(dead||ticket!==revision||getCurrentUser()?.id!==user.id)return;
      permissions.set(user.id,data.canSelect===true);
      if(!data.canSelect)return;
      const select=document.createElement('select');select.className='tb-model-select';select.setAttribute('aria-label','Assistant model');select.title='Choose an individual model';
      select.add(new Option('Automatic',''));
      for(const provider of data.providers||[]){const group=document.createElement('optgroup');group.label=provider.label;for(const model of provider.models||[provider.model])group.append(new Option(model,JSON.stringify({provider:provider.id,model})));select.append(group);}
      const saved=modelSelection(scope);if(saved)select.value=JSON.stringify(saved);
      if(select.selectedIndex<0){select.value='';localStorage.removeItem(key(scope));}
      select.addEventListener('change',()=>{if(select.value)localStorage.setItem(key(scope),select.value);else localStorage.removeItem(key(scope));});
      host.append(select);host.hidden=false;
    }catch{permissions.delete(user.id);}
  };
  window.addEventListener('toolbox:authchange',load);load();
  return()=>{dead=true;window.removeEventListener('toolbox:authchange',load);};
}
