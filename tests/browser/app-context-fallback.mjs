import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Focused actual Chromium collection touch layout; synthetic local-only fixture.
 * This does not repeat the full responsive matrix, persistence or backup suite.
 * Actual main 84b01c modern collection types only; no legacy behavior changes or future queue.
 * Coarse pointer/viewport emulation is not physical-device/native certification. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
const fixture={version:2,entries:[row('terms','','deck','Context Terms'),row('term','terms','card','Alpha',{trick:'Memory',answer:'Meaning',html:'<p>Extra</p>'}),row('notes','','notes','Context Notes'),row('note','notes','note','Read text',{html:'<p>Selected note phrase</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
let browser,context,page;const errors=[]
const menu=()=>page.locator('.app-context-menu[role=menu]')
const item=name=>menu().getByRole('menuitem',{name,exact:true})
async function closeMenu(){await page.keyboard.press('Escape');await menu().waitFor({state:'hidden'})}
async function openAt(locator){await locator.click({button:'right'});await menu().waitFor();assert.equal(await page.getByRole('menu').count(),1)}
const clipboardTrigger=()=>page.getByRole('button',{name:'Study Clipboard',exact:true})
const clipboardTray=()=>page.getByRole('complementary',{name:'Temporary clipboard',exact:true})
async function historyCount(n){await page.waitForFunction(n=>{const count=document.querySelector('[aria-label="Study Clipboard"] span');return n===0?!count:count?.textContent===String(n)},n)}
async function checkHistory(text,n){await historyCount(n);await clipboardTrigger().click();await clipboardTray().waitFor();assert.ok(await clipboardTray().locator('.clipboard-preview').filter({hasText:text}).count());assert.equal(await clipboardTray().locator(':scope > ul > li').count(),n);await clipboardTray().getByRole('button',{name:'Close clipboard',exact:true}).click()}

try{
 browser=await chromium.launch({headless:true})
 for(const phone of [false,true]){
  context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:800},isMobile:phone,hasTouch:phone,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin})
  page=await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#files').waitFor();await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'context-fixture.json'));await activateVerifiedFixture(page)
  const tile=btn(page,'Context Terms.terms — Terms File');await tile.waitFor()
  // Finder has first refusal; fallback must not replace or duplicate it.
  await tile.click({button:'right'});const finder=page.getByRole('menu',{name:'File actions'});await finder.waitFor();assert.equal(await menu().count(),0)
  // Actual Rename field native Ctrl+C and explicit app context Copy capture
  // once each, while native clipboard behavior and Cancel stay unchanged.
  await finder.getByRole('menuitem',{name:'Rename',exact:true}).click()
  const rename=page.getByRole('form',{name:'Rename Terms File'}),renameField=rename.locator('input[name=name]');await rename.waitFor();assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(await renameField.evaluate(el=>document.activeElement===el),true)
  const copiedByKey='தமிழ் rename keyboard',copiedByMenu='தமிழ் rename context',cutByKey='தமிழ் rename cut'
  await renameField.fill(copiedByKey);await renameField.press('Control+a');await renameField.press('Control+c');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),copiedByKey)
  await btn(rename,'Cancel').click();await rename.waitFor({state:'hidden'});await checkHistory(copiedByKey,1)
  await tile.click({button:'right'});await finder.getByRole('menuitem',{name:'Rename',exact:true}).click();await renameField.fill(copiedByMenu);await renameField.press('Control+a');await renameField.click({button:'right',position:{x:20,y:15}});assert.equal(await menu().count(),0);await renameField.press('Shift+F10');await menu().waitFor();await item('Copy').click();assert.equal(await renameField.inputValue(),copiedByMenu)
  await btn(rename,'Cancel').click();await rename.waitFor({state:'hidden'});await checkHistory(copiedByMenu,2)
  await tile.click({button:'right'});await finder.getByRole('menuitem',{name:'Rename',exact:true}).click();await renameField.fill(cutByKey);await renameField.press('Control+a');await renameField.press('Control+x');await page.waitForFunction(()=>document.querySelector('.finder-inline-rename input[name=name]').value==='');await btn(rename,'Cancel').click();await rename.waitFor({state:'hidden'});await checkHistory(cutByKey,3)
  // An explicit native copy from outside the app, or a marked private field,
  // remains normal OS clipboard behavior and adds no Study Clipboard row.
  for(const privateField of [false,true]){
   const text=privateField?'SYNTHETIC_PRIVATE_NOT_CAPTURED':'SYNTHETIC_OUTSIDE_NOT_CAPTURED'
   await page.evaluate(({privateField,text})=>{const el=document.createElement('textarea');el.id='qa-copy-outside';el.value=text;el.style.cssText='position:fixed;left:10px;top:20px;z-index:40000;width:200px;height:50px';if(privateField){el.dataset.private='true';document.querySelector('#root').append(el)}else document.body.append(el)}, {privateField,text})
   const outside=page.locator('#qa-copy-outside');await outside.focus();await outside.press('Control+a');await outside.press('Control+c');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),text);await historyCount(3);await outside.evaluate(el=>el.remove())
  }
  assert.ok(await tile.isVisible(),'Cancel did not rename the saved file')

  if(phone)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active:not([hidden])[data-entry-id="terms"]');await win.waitFor()
  if(phone){
   // A real stationary touch on unhandled header text is app-owned. Release
   // must not click an underlying menu action; subsequent fresh tap works.
   const header=win.locator(':scope > header > strong'),r=await header.boundingBox();assert.ok(r)
   const cdp=await context.newCDPSession(page)
   try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2}]});await menu().waitFor();await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}
   assert.equal(await page.locator('[data-win]').count(),1);assert.ok(await item('Close window').isVisible());const box=await item('Minimize window').boundingBox();assert.ok(box&&box.width>=44&&box.height>=44)
   await closeMenu()
  }else{
   await openAt(win.locator(':scope > header > strong'));for(const label of ['Minimize window','Maximize / restore window','Close window'])assert.ok(await item(label).isVisible());await page.keyboard.press('End');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Close window');await closeMenu()
  }
  // A blank list area offers only real collection commands.
  const blank=win.locator('.term-scroll');await blank.click({button:'right',position:{x:15,y:Math.max(100,(await blank.boundingBox()).height-30)}});await menu().waitFor()
  for(const label of ['Search','Add term','Export'])assert.ok(await item(label).isVisible(),label)
  assert.equal(await page.getByRole('menu').count(),1)
  assert.equal(await menu().getByRole('menuitem',{name:/reload|inspect|browser back/i}).count(),0)
  await item('Search').click();const input=win.getByRole('searchbox',{name:'Search terms'});await input.waitFor();assert.ok(await input.evaluate(el=>document.activeElement===el))
  // Real keyboard context on a controlled input preserves the selected range.
  await input.fill('alpha beta');await input.press('Home');await input.press('Shift+End');await input.press('Shift+F10');await menu().waitFor()
  for(const label of ['Copy','Cut','Paste','Select All'])assert.ok(await item(label).isVisible(),label)
  await item('Cut').click();await page.waitForFunction(()=>document.querySelector('[aria-label="Search terms"]').value==='');await input.press('Shift+F10');await menu().waitFor();await item('Paste').click();await page.waitForFunction(()=>document.querySelector('[aria-label="Search terms"]').value==='alpha beta')
  await input.fill('');await input.press('Escape');await btn(win,'Add term').click()
  const dialog=page.getByRole('dialog',{name:'Add term'});await dialog.waitFor();const field=dialog.getByRole('textbox',{name:'Text',exact:true});await field.fill('Context term')
  await field.press('Home');await field.press('Shift+End');await field.press('Shift+F10');await menu().waitFor();assert.equal(await dialog.locator('.app-context-menu').count(),1,'top-layer menu must belong to dialog');await item('Copy').click();assert.equal(await field.inputValue(),'Context term')
  const editor=dialog.locator('.term-extra .tiptap[contenteditable=true]');const richTamil='தமிழ் Rich clipboard';await editor.fill(richTamil)
  const beforePrompt=Number(await clipboardTrigger().locator('span').textContent());await btn(dialog,'AI Prompt').click();await historyCount(beforePrompt+1);assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/^Word: Context term/)

  const beforeRich=Number(await clipboardTrigger().locator('span').textContent());await editor.press('Control+a');await editor.press('Control+c');await historyCount(beforeRich+1);assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),richTamil);await editor.press('Shift+F10');await menu().waitFor();assert.ok(await item('Cut').isVisible());await item('Cut').click();await page.waitForFunction(()=>!document.querySelector('.term-extra .tiptap').textContent)
  await editor.press('Shift+F10');await menu().waitFor();await item('Paste').click();await page.waitForFunction(()=>document.querySelector('.term-extra .tiptap').textContent==='தமிழ் Rich clipboard')
  await editor.press('Shift+F10');await menu().waitFor();assert.ok(await item('Undo').isVisible());await closeMenu()
  await btn(dialog,'Cancel').click();await btn(dialog,'Discard').click();await dialog.waitFor({state:'hidden'})
  // No draft Save occurred; the original saved term is untouched.
  assert.equal(await win.locator('[data-card-id="term"]').count(),1)
  const durable=await page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=pointer?.active.name||'study-desktop';return new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,q=db.transaction('entries','readonly').objectStore('entries').getAll();q.onerror=()=>reject(q.error);q.onsuccess=()=>{db.close();resolve(q.result)}}})})
  assert.equal(durable.find(x=>x.id==='terms').name,'Context Terms');assert.equal(durable.filter(x=>x.parentId==='terms').length,1);assert.ok(!JSON.stringify(durable).includes(copiedByKey)&&!JSON.stringify(durable).includes(copiedByMenu)&&!JSON.stringify(durable).includes(richTamil))
  assert.equal(await page.evaluate(()=>Object.values(localStorage).some(x=>x.includes('rename keyboard')||x.includes('rename context'))),false)
  // Selecting rendered reader text is also an explicit native Copy even
  // though it is not an editable document. Select the exact visible phrase.
  const beforeReader=Number(await clipboardTrigger().locator('span').textContent());await btn(win.locator(':scope > header'),'Close window').click();await win.waitFor({state:'detached'})
  const notesTile=btn(page,'Context Notes.notes — Notes File');if(phone)await notesTile.tap();else await notesTile.dblclick()
  const notesWin=page.locator('.window.active:not([hidden])[data-entry-id="notes"]');await btn(notesWin,'Open note Read text').click()
  const reader=notesWin.locator('.notes-reader-body .rich p').first();await reader.waitFor();await reader.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const s=window.getSelection();s.removeAllRanges();s.addRange(range)})
  await page.keyboard.press('Control+c');await historyCount(beforeReader+1);assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Selected note phrase');await checkHistory('Selected note phrase',beforeReader+1)


  assert.deepEqual(errors,[]);console.log('APP_CONTEXT_NATIVE '+JSON.stringify({phone,viewport:page.viewportSize(),finder:true,header:true,collection:true,inputCutPaste:true,richCutPaste:true,dialog:true,recordsUnchanged:true,trustedRenameCopy:true,contextRenameCopy:true,richCopyDedup:true,privateOutsideExcluded:true,readerCopy:true}))
  await context.close();context=undefined
 }
}finally{await context?.close();await browser?.close();server.close()}
