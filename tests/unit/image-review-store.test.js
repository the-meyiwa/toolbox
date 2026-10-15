import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanReview,readReview,writeReview,reviewKey} from '../../js/lib/image-review-store.js';
const storage=()=>{const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};};
test('image reviews preserve marks/comments across reopening and isolate accounts',async()=>{
 const db=storage(),blob=new Blob(['image'],{type:'image/png'}),key=await reviewKey({key:'msg:1'},blob);
 const review={strokes:[{color:'#e5484d',points:[[0,.5],[1,.5]]}],comments:[{text:'A useful detail',at:100}]};
 writeReview(db,'a',key,review);assert.deepEqual(readReview(db,'a',key),review);assert.deepEqual(readReview(db,'b',key),{strokes:[],comments:[]});
 assert.notEqual(await reviewKey({key:'msg:2'},blob),key);assert.notEqual(await reviewKey({key:'msg:1',version:2},blob),key);
 writeReview(db,'a',key,{strokes:[],comments:[]});assert.deepEqual(readReview(db,'a',key),{strokes:[],comments:[]});
});
test('review records bound memory and recover from malformed device storage',()=>{
 const db=storage();db.setItem('toolbox.image-reviews.v1:a','broken');assert.deepEqual(readReview(db,'a','file'),{strokes:[],comments:[]});
 assert.deepEqual(cleanReview(null),{strokes:[],comments:[]});
 const cleaned=cleanReview({strokes:[{color:'url(bad)',points:[[-1,2],[NaN,0]]}],comments:[{text:'a'.repeat(3000)}]});
 assert.deepEqual(cleaned.strokes,[{color:'#e5484d',points:[[0,1]]}]);assert.equal(cleaned.comments[0].text.length,2000);
 for(let i=0;i<45;i++)writeReview(db,'a',String(i),{comments:[{text:'ok'}]});assert.equal(JSON.parse(db.getItem('toolbox.image-reviews.v1:a')).length,30);
 const huge={strokes:Array.from({length:80},()=>({color:'#000000',points:Array.from({length:512},()=>[.123456,.654321])}))};
 writeReview(db,'a','huge',huge);assert.ok(db.getItem('toolbox.image-reviews.v1:a').length<=360000);
});
