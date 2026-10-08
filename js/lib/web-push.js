import {getCurrentUser} from './supabase.js';
import {getSettings,updateSettings} from './settings.js';

const CACHE='toolbox-push-consent';
const consentUrl=()=>`${location.origin}/__toolbox_push_owner`;
let prepared=null;
async function consent(value) {
  const cache=await caches.open(CACHE);
  if(value!==undefined) {await cache.put(consentUrl(),Response.json(value));return value;}
  const response=await cache.match(consentUrl());
  return response ? response.json() : null;
}
async function api(path,method='GET',body,user=getCurrentUser()) {
  const response=await fetch(`/api/notifications/${path}`,{method,headers:{'Content-Type':'application/json',...(user?.token?{Authorization:`Bearer ${user.token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  if(!response.ok) throw new Error(data.error||'Notification service is unavailable.');
  return data;
}
export async function prepareWebPush(getRegistration) {
  prepared=null;
  if(!getCurrentUser()?.token) return 'Sign in to enable closed-app notifications.';
  if(!globalThis.PushManager || !globalThis.caches || !globalThis.isSecureContext) return 'Not supported by this browser. On iPhone, install Toolbox on your Home Screen and open it there.';
  if(Notification.permission==='denied') return 'Blocked in your browser’s site settings.';
  const userId=getCurrentUser().id;
  try {
    const [config,reg]=await Promise.all([api('config'),getRegistration()]);
    if(userId!==getCurrentUser()?.id) return 'Account changed. Open these settings again.';
    if(!config.ready || !config.publicKey) return 'Closed-app notifications need server setup. In-app alerts still work.';
    if(!reg?.active || !reg.pushManager) return 'Notification worker is unavailable. Try again.';
    const key=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    prepared={reg,key,userId};
    return '';
  } catch {return 'Notification service is unavailable. Try again.';}
}
export async function enableWebPush() {
  const state=prepared, user=getCurrentUser();
  if(!state || state.userId!==user?.id) return 'Notification service is not ready. Open these settings again.';
  // This call must happen directly in the toggle gesture, before any await,
  // so Home Screen Safari can present its notification permission prompt.
  let subscription;
  try {
    subscription=await state.reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:state.key});
    if(user.id!==getCurrentUser()?.id) throw new Error('Account changed. Try again.');
    await api('subscription','POST',{subscription:subscription.toJSON()},user);
    if(user.id!==getCurrentUser()?.id) throw new Error('Account changed. Try again.');
    await consent({userId:user.id});
    updateSettings({notificationsPush:true});
    return 'granted';
  } catch(error) {
    await subscription?.unsubscribe().catch(()=>{});
    if(subscription) await api('subscription','DELETE',{endpoint:subscription.endpoint},user).catch(()=>{});
    updateSettings({notificationsPush:false});
    return Notification.permission==='denied'?'Blocked in your browser’s site settings.':error.message||'Could not enable system alerts.';
  }
}
export async function disableWebPush(getRegistration) {
  prepared=null;
  updateSettings({notificationsPush:false});
  await consent(null).catch(()=>{});
  const reg=await getRegistration();
  const subscription=await reg?.pushManager?.getSubscription();
  if(!subscription) return;
  const user=getCurrentUser();
  await subscription.unsubscribe();
  await api('subscription','DELETE',{endpoint:subscription.endpoint},user).catch(()=>{});
}
export async function webPushEnabled(getRegistration) {
  if(!getSettings().notificationsPush || !getCurrentUser()?.id || !globalThis.caches) return false;
  try {
    const owner=await consent(),reg=await getRegistration();
    return owner?.userId===getCurrentUser()?.id && Boolean(await reg?.pushManager?.getSubscription());
  } catch {return false;}
}
export async function reconcileWebPush(getRegistration) {
  if(!globalThis.caches) return;
  const owner=await consent().catch(()=>null);
  if(owner && (owner.userId!==getCurrentUser()?.id || !getSettings().notificationsPush)) await disableWebPush(getRegistration);
}
export async function sendWebPushTest() {await api('test','POST',{});return true;}
