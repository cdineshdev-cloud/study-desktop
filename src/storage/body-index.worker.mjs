import {SessionBodyIndex} from './body-index-core.mjs';
// One canonical row per cursor callback: no array of oversized rich bodies.
const readPage=(db,from,accept)=>new Promise((resolve,reject)=>{const tx=db.transaction('entries','readonly'),req=tx.objectStore('entries').openCursor(from===undefined?null:IDBKeyRange.lowerBound(from,true));let count=0,last=from,failure;
 req.onsuccess=()=>{const c=req.result;if(!c)return;try{accept(c.value);last=c.primaryKey;if(++count<32)c.continue()}catch(e){failure=e;try{tx.abort()}catch{reject(e)}}};
 tx.oncomplete=()=>resolve({count,last});tx.onabort=()=>reject(failure??tx.error??Error('read aborted'));tx.onerror=()=>{}
});
function openExisting(name){return new Promise((resolve,reject)=>{const request=indexedDB.open(name);request.onupgradeneeded=()=>{request.transaction.abort();reject(Error('Canonical library absent'))};request.onblocked=()=>reject(Error('Canonical library blocked'));request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('entries')){db.close();reject(Error('Canonical library schema changed'));return}resolve(db)}})}
let index=null,busy=false;
self.onmessage=async({data:m})=>{
 if(busy){self.postMessage({id:m.id,error:'busy'});return}busy=true;
 try{
  if(m.kind==='build'){
   index=null;const db=await openExisting(m.name),candidate=new SessionBodyIndex(),start=performance.now();
   try{let from;for(;;){if(performance.now()-start>180000)throw Error('build time cap');const page=await readPage(db,from,row=>candidate.append(row));from=page.last;if(page.count<32)break}const result=candidate.finish();if(result.docs!==m.expectedCount)throw Error('Canonical count changed');index=candidate;self.postMessage({id:m.id,result})}finally{db.close()}
  }else if(m.kind==='query')self.postMessage({id:m.id,result:index?.candidates(m.query,m.dirty)??null})
  else throw Error('Unknown search operation')
 }catch(e){index=null;self.postMessage({id:m.id,error:String(e?.message??e)})}finally{busy=false}
};
