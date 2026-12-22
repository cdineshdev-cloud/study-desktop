import assert from 'node:assert/strict'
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

// Read-only independent IDB proof, keyed by the actual open legacy window.
// Assets are optional and only enumerated in tiny synthetic media fixtures.
export async function legacySnapshot(win,includeAssets=false){
 const id=await win.getAttribute('data-entry-id')
 if(!id)throw Error('Missing exact legacy window owner')
 return win.page().evaluate(async({id,includeAssets})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{
   const tx=db.transaction(includeAssets?['entries','assets']:['entries'],'readonly')
   const read=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const [row,assets]=await Promise.all([read(tx.objectStore('entries').get(id)),includeAssets?read(tx.objectStore('assets').getAll()):Promise.resolve([])])
   if(!row||row.type!=='note')throw Error('Expected exact legacy note')
   const text=new DOMParser().parseFromString(row.html||'','text/html').body.textContent
   return {row,text,assets:assets.map(a=>({id:a.id,name:a.name,mime:a.blob.type,size:a.blob.size})).sort((a,b)=>a.id.localeCompare(b.id))}
  }finally{db.close()}
 },{id,includeAssets})
}
export async function saveLegacyManual(win,before,expectedText,includeAssets=false){
 const actions=win.locator('.legacy-manual-actions')
 await actions.getByText('Unsaved changes',{exact:true}).waitFor({state:'visible',timeout:60000})
 assert.deepEqual(await legacySnapshot(win,includeAssets),before,'manual edit must not persist before explicit Save')
 await actions.getByRole('button',{name:'Save',exact:true}).click()
 await actions.getByText('Saved · This browser only',{exact:true}).waitFor({state:'visible',timeout:60000})
 const after=await legacySnapshot(win)
 assert.equal(after.row.id,before.row.id)
 if(expectedText!==undefined)assert.ok(after.text.includes(expectedText),'Expected manually committed text')
 return after
}
