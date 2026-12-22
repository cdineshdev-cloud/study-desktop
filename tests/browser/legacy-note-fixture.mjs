// Disposable synthetic browser QA: explicitly seed a historical standalone note,
// reload via normal application startup, then open it through the real Finder.
export async function seedLegacyNote(page,name,parentId=''){
 await page.evaluate(async({name,parentId})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{const now=Date.now(),row={id:crypto.randomUUID(),type:'note',parentId,name,updated:now,order:now,html:''};await new Promise((resolve,reject)=>{const tx=db.transaction('entries','readwrite');tx.objectStore('entries').add(row);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}
 },{name,parentId})
 await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Create or manage desktop',exact:true}).waitFor({state:'visible',timeout:60000})
}
