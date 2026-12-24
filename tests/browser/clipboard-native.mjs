/** Actual browser proof of trusted native Ctrl+C into session tray (never
 * reads OS clipboard), 44px edge handle, and manual note-only persistence.
 * Caller supplies a new modern Note draft with unique title, disposable
 * profile, no previous clipboard rows. Linux Playwright runner. */
import assert from 'node:assert/strict'
async function countChildren(page,owner){return page.evaluate(async owner=>{
 const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=pointer?.active.name||'study-desktop'
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected database creation'))}})
 try{return await new Promise((resolve,reject)=>{const r=db.transaction('entries','readonly').objectStore('entries').index('parentId').count(IDBKeyRange.only(owner));r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{db.close()}
 },owner)}
export async function runClipboardNativeGate({page,win}){
 const owner=await win.getAttribute('data-entry-id'),before=await countChildren(page,owner)
 const editor=win.locator('.editor.tiptap[contenteditable=true]'),trigger=page.getByRole('button',{name:'Study Clipboard',exact:true}),tray=page.getByRole('complementary',{name:'Temporary clipboard',exact:true})
 const fixture='தமிழ் clipboard native QA'
 assert.equal(await trigger.count(),0,'new session must have no clipboard history')
 await editor.click();await editor.press('Control+a');await page.keyboard.insertText(fixture)
 await editor.press('Control+a');await editor.press('Control+c')
 await trigger.waitFor();assert.equal(await trigger.getAttribute('aria-expanded'),'false','copy never forces tray open');assert.equal(await trigger.locator('span').textContent(),'1','one trusted rich Copy is captured exactly once')
 const hit=await trigger.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {w:r.width,h:r.height,left:r.left,right:r.right,width:innerWidth,hit:el.contains(hit)}})
 assert.ok(hit.w>=43.9&&hit.h>=43.9&&hit.left>=0&&hit.right<=hit.width+1&&hit.hit,JSON.stringify(hit))
 const original=await win.boundingBox()
 await editor.press('End');await trigger.click();await tray.waitFor()
 assert.deepEqual(await win.boundingBox(),original,'tray must not resize window')
 assert.ok((await tray.innerText()).includes(fixture),'trusted copy captures exact Tamil text')
 await tray.getByRole('button',{name:/^Paste into /}).click()
 await page.waitForFunction(text=>document.querySelector('.window.active .editor.tiptap')?.textContent?.split(text).length===3,fixture)
 assert.equal(await countChildren(page,owner),before,'tray paste is draft only')
 await tray.getByRole('button',{name:'Close clipboard',exact:true}).click()
 assert.deepEqual(await win.boundingBox(),original)
 await win.getByRole('button',{name:'Save note',exact:true}).click();await win.getByRole('button',{name:'Edit note',exact:true}).waitFor()
 assert.equal(await countChildren(page,owner),before+1,'explicit Save only')
 await trigger.click();await tray.getByRole('button',{name:'Clear all',exact:true}).click();await trigger.waitFor({state:'detached'})
 console.log('CLIPBOARD_NATIVE trusted copy/edge hit/manual Save/clear PASS')
}
