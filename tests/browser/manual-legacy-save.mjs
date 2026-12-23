import assert from 'node:assert/strict'
export async function legacyCommitted(win){
 const id=await win.getAttribute('data-entry-id');assert.ok(id,'Legacy window missing entry ID')
 return win.page().evaluate(async id=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((r,j)=>{const q=indexedDB.open(pointer?.active.name||'study-desktop');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);q.onupgradeneeded=()=>{q.transaction.abort();j(Error('Unexpected new database'))}})
  try{const tx=db.transaction(['entries','assets'],'readonly'),read=q=>new Promise((r,j)=>{q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)})
   const [row,assetIds]=await Promise.all([read(tx.objectStore('entries').get(id)),read(tx.objectStore('assets').getAllKeys())]);if(!row)throw Error('Missing committed legacy row');return {row,assetIds:assetIds.sort()}
  }finally{db.close()}
 },id)
}
const actions=win=>win.locator('.legacy-manual-actions')
export async function assertLegacyUncommitted(win,before){
 await actions(win).getByText('Unsaved changes',{exact:true}).waitFor({timeout:60000})
 await win.page().waitForTimeout(950)
 assert.deepEqual(await legacyCommitted(win),before,'Legacy draft/attachment reached persistent storage before Save')
}
export async function saveLegacyDraft(win,before,allowClean=false){
 const control=actions(win)
 if(allowClean&&before===undefined&&await control.getByText('Saved · This browser only',{exact:true}).isVisible())return
 await control.getByText('Unsaved changes',{exact:true}).waitFor({timeout:60000})
 const committed=before??await legacyCommitted(win)
 await assertLegacyUncommitted(win,committed)
 await control.getByRole('button',{name:'Save',exact:true}).click()
 await control.getByText('Saved · This browser only',{exact:true}).waitFor({timeout:60000})
 const after=await legacyCommitted(win);assert.notDeepEqual(after,committed,'Explicit Save did not commit the draft')
 return after
}
export async function cancelLegacyDraft(win,before){
 await assertLegacyUncommitted(win,before)
 const page=win.page(),confirm=page.waitForEvent('dialog');const click=actions(win).getByRole('button',{name:'Cancel',exact:true}).click()
 const dialog=await confirm;assert.match(dialog.message(),/Discard unsaved changes/);await dialog.accept();await click
 await actions(win).getByText('Saved · This browser only',{exact:true}).waitFor({timeout:60000})
 assert.deepEqual(await legacyCommitted(win),before,'Cancel changed durable data')
}
