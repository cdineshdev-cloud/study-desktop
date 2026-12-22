// Independent proof: never opens an existing user database. Caller supplies a DB.
export const TABLE='entryQuery', SEARCH='entrySearch';
const NAME='[parentId+visible+nameKey+id]',ORDER='[parentId+visible+order+id]',UPDATED='[parentId+visible+updated+id]',GLOBAL='[visible+id]',LOCAL='[parentId+visible+id]';
export const dexieV2={entryQuery:'id,[parentId+visible+nameKey+id],[parentId+visible+order+id],[parentId+visible+updated+id]',entrySearch:'id,[visible+id],[parentId+visible+id]'};
export function installQueryStores(db) {
  const summary=db.createObjectStore(TABLE,{keyPath:'id'});
  summary.createIndex(NAME,['parentId','visible','nameKey','id']);
  summary.createIndex(ORDER,['parentId','visible','order','id']);
  summary.createIndex(UPDATED,['parentId','visible','updated','id']);
  const search=db.createObjectStore(SEARCH,{keyPath:'id'});
  search.createIndex(GLOBAL,['visible','id']);
  search.createIndex(LOCAL,['parentId','visible','id']);
}
// NFC preserves canonical comparison without touching original persisted text.
// No accent removal, no Tamil sign stripping, no ASCII-only tokenization.
export const normalizeSearch=s=>String(s??'').normalize('NFC').toLowerCase();
export function projectEntry(entry,visible,plainText='') {
  if(typeof entry.id!=='string'||typeof entry.parentId!=='string'||typeof entry.name!=='string'||!Number.isFinite(entry.order)||!Number.isFinite(entry.updated))throw new TypeError('Invalid entry projection');
  const visibility=visible?1:0;
  return {
    summary:{id:entry.id,parentId:entry.parentId,visible:visibility,name:entry.name,nameKey:normalizeSearch(entry.name.trim()),type:entry.type,order:entry.order,updated:entry.updated,star:!!entry.star,color:entry.color,symbol:entry.symbol},
    search:{id:entry.id,parentId:entry.parentId,visible:visibility,textKey:normalizeSearch([entry.name,entry.label,entry.answer,entry.trick,plainText].map(v=>v??'').join(' '))}
  };
}
// All writes must go through a transaction containing entries + both projections,
// not a separate eventual-consistency write.
export function writeProjectedEntry(tx,entry,visible,plainText) {
  const {summary,search}=projectEntry(entry,visible,plainText);
  tx.objectStore('entries').put(entry);tx.objectStore(TABLE).put(summary);tx.objectStore(SEARCH).put(search);
}
export function deleteProjectedEntry(tx,id) {
  tx.objectStore('entries').delete(id);tx.objectStore(TABLE).delete(id);tx.objectStore(SEARCH).delete(id);
}
const cancelled=()=>new DOMException('Query cancelled','AbortError');
const integer=(x,fallback,max)=>{if(x==null)return fallback;if(!Number.isSafeInteger(x)||x<1||x>max)throw new RangeError('Invalid page bound');return x};
function transaction(db,stores,signal,operation){
  if(signal?.aborted)return Promise.reject(cancelled());
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(stores,'readonly');let result,failure;
    const abort=()=>{failure=cancelled();try{tx.abort()}catch{}};
    const cleanup=()=>signal?.removeEventListener('abort',abort);
    tx.onabort=()=>{cleanup();reject(failure??tx.error??cancelled())};
    tx.onerror=()=>{failure??=tx.error};
    tx.oncomplete=()=>{cleanup();if(failure)reject(failure);else resolve(result)};
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted){abort();return}
    // IDB requests started synchronously, no external await between cursor steps.
    try{operation(tx,v=>{result=v},e=>{failure=e;try{tx.abort()}catch{reject(e)}})}
    catch(e){failure=e;try{tx.abort()}catch{cleanup();reject(e)}}
  });
}
const validKey=(key,prefix,length)=>Array.isArray(key)&&key.length===length&&prefix.every((p,i)=>Object.is(key[i],p))&&typeof key.at(-1)==='string';
function cursorRange(prefix,token,signature,direction,length){
  let key;
  if(token!=null){if(token.signature!==signature||!validKey(token.key,prefix,length))throw new TypeError('Continuation does not match query');key=token.key}
  // IDs and indexed values are scalar. Nested [] sorts above every scalar.
  const low=prefix,high=[...prefix,[]];
  return direction==='prev' ? IDBKeyRange.bound(low,key??high,false,true) : IDBKeyRange.bound(key??low,high,!!key,true);
}
export function createQueryAdapter(db) {
  const readFile=(id,{signal}={})=>transaction(db,['entries'],signal,(tx,done,fail)=>{
    const request=tx.objectStore('entries').get(id);request.onsuccess=()=>done(request.result??null);request.onerror=()=>fail(request.error);
  });
  function folderPage({parentId='',sort='order',direction='next',limit,after,signal}={}){
    const max=integer(limit,50,200),indexes={name:NAME,order:ORDER,updated:UPDATED};
    if(typeof parentId!=='string'||!Object.hasOwn(indexes,sort)||!['next','prev'].includes(direction))throw new TypeError('Invalid folder query');
    const prefix=[parentId,1],signature=JSON.stringify(['folder',parentId,sort,direction]);
    const range=cursorRange(prefix,after,signature,direction,4);
    return transaction(db,[TABLE],signal,(tx,done,fail)=>{
      const rows=[];let last=null;const r=tx.objectStore(TABLE).index(indexes[sort]).openCursor(range,direction);
      r.onerror=()=>fail(r.error);r.onsuccess=()=>{
        const c=r.result;if(!c){done({rows,next:null,scanned:rows.length});return}
        if(rows.length===max){done({rows,next:{signature,key:last},scanned:rows.length+1});return}
        rows.push(c.value);last=c.key;c.continue();
      }
    });
  }
  function searchPage({query,parentId,limit,scanLimit,after,signal}={}){
    if(typeof query!=='string'||(parentId!==undefined&&typeof parentId!=='string'))throw new TypeError('Invalid search query');
    const normalized=normalizeSearch(query.trim()),max=integer(limit,40,200),budget=integer(scanLimit,400,2000);
    if(signal?.aborted)return Promise.reject(cancelled());
    if(!normalized)return Promise.resolve({rows:[],next:null,scanned:0});
    const prefix=parentId===undefined?[1]:[parentId,1],index=parentId===undefined?GLOBAL:LOCAL;
    const signature=JSON.stringify(['search',parentId??null,normalized]),range=cursorRange(prefix,after,signature,'next',prefix.length+1);
    return transaction(db,[TABLE,SEARCH],signal,(tx,done,fail)=>{
      const rows=[];let scanned=0,last=null;const r=tx.objectStore(SEARCH).index(index).openCursor(range);
      r.onerror=()=>fail(r.error);r.onsuccess=()=>{
        const c=r.result;if(!c){done({rows,next:null,scanned});return}
        if(rows.length===max||scanned===budget){done({rows,next:{signature,key:last},scanned});return}
        scanned++;last=c.key;
        if(!c.value.textKey.includes(normalized)){c.continue();return}
        const summary=tx.objectStore(TABLE).get(c.primaryKey);
        summary.onerror=()=>fail(summary.error);summary.onsuccess=()=>{
          if(!summary.result||summary.result.visible!==1){fail(Error('Query projection inconsistent; rebuild required'));return}
          rows.push(summary.result);c.continue();
        }
      };
    });
  }
  return {readFile,folderPage,searchPage};
}
