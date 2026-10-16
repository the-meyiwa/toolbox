import test from 'node:test';
import assert from 'node:assert/strict';
import {setupDOMEnvironment} from '../helpers/dom-env.js';
setupDOMEnvironment();
const {refreshAdminAccess,adminAccess,canUseAdminTool,toolVisibilityDecision}=await import('../../js/lib/admin-access.js');
const {BY_ID,canUseTool,setToolGate,setToolVisibilityGate}=await import('../../js/registry/index.js');
setToolGate(canUseAdminTool);setToolVisibilityGate(toolVisibilityDecision);
const signin=id=>id?localStorage.setItem('toolbox_supabase_session',JSON.stringify({id,email:id+'@example.test',token:'fixture-'+id})):localStorage.removeItem('toolbox_supabase_session');
test('public visibility and private overrides reach the shared catalogue for guests and signed-in people',async()=>{
 const original=globalThis.fetch;
 try{
 let rules={study:true,calculator:false,'toolbox-admin':true},personal={owner:false,tools:[],deniedTools:[]};
 globalThis.fetch=async url=>Response.json(String(url).endsWith('/tool_visibility')?rules:personal);
 signin(null);await refreshAdminAccess();
 assert.equal(canUseTool(BY_ID.get('study')),true);
 assert.equal(canUseTool(BY_ID.get('calculator')),false);
 assert.equal(canUseTool(BY_ID.get('toolbox-admin')),false,'Admin cannot be published through a forged policy response');
 signin('ada');personal={owner:false,trusted:true,tools:[],deniedTools:['calculator']};rules={study:false,calculator:false};await refreshAdminAccess();
 assert.equal(canUseTool(BY_ID.get('study')),true);
 assert.equal(canUseTool(BY_ID.get('calculator')),false,'an explicit private revocation overrides trusted status');
 personal={owner:false,tools:['calculator'],deniedTools:[]};await refreshAdminAccess();
 assert.equal(canUseTool(BY_ID.get('calculator')),true);
 assert.equal(canUseTool(BY_ID.get('study')),false);
 rules={study:false,calculator:true};await refreshAdminAccess();assert.equal(canUseTool(BY_ID.get('calculator')),true);
 signin(null);await refreshAdminAccess();assert.equal(canUseTool(BY_ID.get('study')),false);assert.equal(adminAccess().userId,null);
 }finally{globalThis.fetch=original;signin(null);}
});
test('late requests cannot install another account’s grants and failed refreshes clear private authority',async()=>{
 const original=globalThis.fetch;let release;
 try{
 signin('ada');globalThis.fetch=async url=>String(url).endsWith('/tool_visibility')?Response.json({study:false}):new Promise(resolve=>{release=()=>resolve(Response.json({owner:false,tools:['study']}));});
 const old=refreshAdminAccess();
 signin('ben');globalThis.fetch=async url=>Response.json(String(url).endsWith('/tool_visibility')?{study:false}:{owner:false,tools:[]});await refreshAdminAccess();release();await old;
 assert.equal(adminAccess().userId,'ben');assert.equal(canUseTool(BY_ID.get('study')),false);
 globalThis.fetch=async url=>Response.json(String(url).endsWith('/tool_visibility')?{study:false}:{owner:false,tools:['study']});await refreshAdminAccess();assert.equal(canUseTool(BY_ID.get('study')),true);
 globalThis.fetch=async()=>{throw Error('offline');};await refreshAdminAccess();assert.equal(canUseTool(BY_ID.get('study')),false,'a failed permission check cannot retain a stale grant');
 }finally{globalThis.fetch=original;signin(null);}
});
