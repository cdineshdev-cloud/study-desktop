/** Test-only reproduction of context-menu dismissal focus behavior.
 * Synthetic disposable data, actual keyboard + CDP trusted mouse/touch.
 * No frame freezing, focus injection after dismissal, or app source edits. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin,btn=(s,n)=>s.getByRole('button',{name:n,exact:true})
const ts=1700000000000,row=(id,parentId,type,name,x={})=>({id,parentId,type,name,updated:ts,order:ts,...x})
const rows=[row('terms','','deck','Focus Terms'),row('term','terms','card','Focus term',{trick:'MemoryMarker saved memory',answer:'MeaningMarker தமிழ் saved meaning',html:'<p>Extra detail</p>'}),row('notes','','notes','Focus Notes'),row('note','notes','note','Focus note',{html:'<p>NotebookMarker தமிழ் saved note phrase.</p>'})]
const active=(p,id)=>p.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']'),menu=p=>p.locator('.app-context-menu[role=menu]'),issues=[]
async function readFocus(p){return p.evaluate(()=>{const el=document.activeElement;return{tag:el?.tagName,label:el?.getAttribute('aria-label')||el?.textContent?.trim().slice(0,70),win:el?.closest('.window')?.dataset.entryId,dialog:!!el?.closest('dialog[open]'),insideMenu:!!el?.closest('.app-context-menu'),id:el?.getAttribute('data-card-id'),selection:getSelection()?.toString(),activeWindow:document.querySelector('.window.active:not([hidden])')?.dataset.entryId}})}
async function resetTrace(p){await p.evaluate(()=>window.__focusTrace.length=0)}
async function trace(p){return p.evaluate(()=>window.__focusTrace.slice(-35))}
async function prepare(p){
 await p.goto(url);await p.locator('#desktop .finder-desktop').waitFor()
 await p.evaluate(async rows=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('unexpected test database'))}});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');const store=tx.objectStore('entries'),q=store.count();q.onsuccess=()=>{if(q.result!==0){tx.abort();return}rows.forEach(r=>store.put(r))};tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(Error('test database was not fresh'))})}finally{db.close()}},rows)
 await p.reload();await p.locator('#desktop .finder-desktop').waitFor()
 await p.evaluate(()=>{window.__focusTrace=[];const describe=e=>{const el=e.target;return{time:performance.now(),type:e.type,key:e.key,trust:e.isTrusted,tag:el?.tagName,label:el?.getAttribute?.('aria-label')||el?.textContent?.trim().slice(0,50),win:el?.closest?.('.window')?.dataset.entryId,insideMenu:!!el?.closest?.('.app-context-menu'),id:el?.getAttribute?.('data-card-id')}};for(const event of ['focusin','keydown','pointerdown','pointerup'])document.addEventListener(event,e=>window.__focusTrace.push(describe(e)),true)})
}
async function snapshot(p){return p.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const q=db.transaction('entries','readonly').objectStore('entries').getAll();q.onsuccess=()=>ok(q.result.sort((a,b)=>a.id.localeCompare(b.id)));q.onerror=()=>bad(q.error)})}finally{db.close()}})}
async function open(p,id,label,touch){const tile=btn(p,label);if(touch)await tile.tap();else await tile.dblclick();const w=active(p,id);await w.waitFor();return w}
async function nativeFieldMenu(p,field){await field.click();await field.press('Home');await field.press('Shift+End');const before=await field.evaluate(e=>[e.selectionStart,e.selectionEnd,e.value]);assert.ok(before[1]>before[0]);await field.press('Shift+F10');await menu(p).waitFor();assert.ok((await readFocus(p)).insideMenu);return before}
async function settled(p){await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))}
async function dispatchKey(cdp,key,code,vk,modifiers=0){await cdp.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers})}
// Actual pointer click, no programmatic focus. When the newer field was not
// hit/focused (e.g. old overlay still intercepts), don't classify as stale.
async function dispatchClick(cdp,box){const x=box.x+box.width/2,y=box.y+box.height/2;await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1})}
async function wordPoint(loc,word){await loc.scrollIntoViewIfNeeded();return loc.evaluate((el,word)=>{const it=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);for(let n=it.nextNode();n;n=it.nextNode()){const at=n.textContent.indexOf(word);if(at<0)continue;const r=document.createRange();r.setStart(n,at);r.setEnd(n,at+word.length);const b=r.getBoundingClientRect();return{x:(b.left+b.right)/2,y:(b.top+b.bottom)/2}}throw Error('Missing word')},word)}
async function focusByTab(p,locator){for(let i=0;i<75;i++){if(await locator.evaluate(e=>e===document.activeElement))return true;await p.keyboard.press('Tab')}return false}
const browser=await chromium.launch({headless:true})
try{
 // Desktop existing editable menu: legitimate Escape/Tab restore, then
 // subsequent ordinary Tab, plus actual fresh target/menu race attempts.
 {
  const c=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'}),p=await c.newPage(),errors=[];p.setDefaultTimeout(40000);p.on('pageerror',e=>errors.push(e.message));await prepare(p);const before=await snapshot(p)
  const w=await open(p,'terms','Focus Terms.terms — Terms File',false);await btn(w,'Add term').click();const d=p.getByRole('dialog',{name:'Add term'});await d.waitFor();const a=d.getByRole('textbox',{name:'Text',exact:true}),b=d.getByRole('textbox',{name:'Meaning',exact:true});await a.fill('Alpha selection');await b.fill('Beta selection')
  await a.click();await p.keyboard.press('Tab');const normalNext=await readFocus(p)
  for(const key of ['Escape','Tab','Shift+Tab']){
   const captured=await nativeFieldMenu(p,a);await resetTrace(p);await p.keyboard.press(key);await menu(p).waitFor({state:'hidden'});await settled(p);const final=await readFocus(p),actual=await a.evaluate(e=>[e.selectionStart,e.selectionEnd,e.value]);const restored=await a.evaluate(e=>e===document.activeElement);console.log('CONTEXT_FIELD_DISMISS '+JSON.stringify({key,captured,actual,restored,final,trace:await trace(p)}));if(!restored||JSON.stringify(captured)!==JSON.stringify(actual))issues.push({case:'field-dismiss',key,final})
   if(restored){await p.keyboard.press('Tab');const next=await readFocus(p);console.log('CONTEXT_FIELD_NEXT '+JSON.stringify({key,normalNext,next}));if(normalNext.label!==next.label||normalNext.tag!==next.tag)issues.push({case:'field-following-tab',key,expected:normalNext,actual:next})}
  }
  const cdp=await c.newCDPSession(p),box=await b.boundingBox();assert.ok(box)
  let conclusive=0
  for(let i=0;i<8;i++){
   await nativeFieldMenu(p,a);await resetTrace(p)
   // Consecutive native key/pointer events, not injected focus, fake
   // requestAnimationFrame or blocked event loop. If no new target gains
   // focus, classify as inconclusive rather than invent a regression.
   await dispatchKey(cdp,'Escape','Escape',27);await dispatchClick(cdp,box);if(i%2===1)await dispatchKey(cdp,'F10','F10',121,8);await settled(p)
   const log=await trace(p),final=await readFocus(p),newer=log.findIndex(e=>e.type==='focusin'&&e.label==='Meaning'),stolen=newer>=0&&log.slice(newer+1).some(e=>e.type==='focusin'&&e.label==='Text')&&final.label==='Text';if(newer>=0)conclusive++
   console.log('CONTEXT_RAPID_FOCUS '+JSON.stringify({attempt:i,freshMenu:i%2===1,conclusive:newer>=0,stolen,final,trace:log}));if(stolen)issues.push({case:'stale-field-restore',attempt:i,final,trace:log})
   if(await menu(p).isVisible()){await p.keyboard.press('Escape');await menu(p).waitFor({state:'hidden'});await settled(p)}
  }
  console.log('CONTEXT_RAPID_FOCUS_SUMMARY '+JSON.stringify({attempts:8,conclusive,stolen:issues.filter(x=>x.case==='stale-field-restore').length}));assert.ok(conclusive>=4,'Too few actual newer-focus attempts; cannot verify the race guard')
  await cdp.detach();await btn(d,'Cancel').click();const discard=btn(d,'Discard');if(await discard.isVisible())await discard.click();await d.waitFor({state:'hidden'});assert.deepEqual(await snapshot(p),before);assert.deepEqual(errors,[]);await c.close()
 }
 // Mobile selected-text fallback: start with real keyboard focus inside
 // the current reader/card, native long hold, then Escape or Tab. Record
 // focus timeline + subsequent real Tab; don't call focus() after menu.
 {
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'}),p=await c.newPage(),errors=[];p.setDefaultTimeout(40000);p.on('pageerror',e=>errors.push(e.message));await prepare(p);const before=await snapshot(p),cdp=await c.newCDPSession(p)
  for(const kind of ['terms','notes']){
   const w=await open(p,kind,kind==='terms'?'Focus Terms.terms — Terms File':'Focus Notes.notes — Notes File',true);if(kind==='notes')await btn(w,'Open note Focus note').tap()
   const logical=kind==='terms'?w.locator('[data-card-id=term]'):btn(w,'All notes'),word=kind==='terms'?'MeaningMarker':'NotebookMarker',loc=kind==='terms'?logical.locator('.term-study-group p').first():w.locator('.notes-reader-body .rich p').first();await loc.waitFor()
   for(const key of ['Escape','Tab','Shift+Tab']){
    assert.ok(await focusByTab(p,logical),'Real keyboard Tab never reached reader/card anchor');const prior=await readFocus(p);await resetTrace(p)
    const pt=await wordPoint(loc,word);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pt.x,y:pt.y}]});await new Promise(r=>setTimeout(r,800));await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(300)
    const fallback=p.getByRole('menu',{name:'Selected text',exact:true});if(!await fallback.isVisible()){console.log('CONTEXT_READER_NATIVE_HANDLES_OR_NO_FALLBACK '+JSON.stringify({kind,key,prior,actual:await readFocus(p),trace:await trace(p)}));continue}
    const inMenu=await readFocus(p);assert.ok(inMenu.insideMenu);assert.ok(inMenu.selection?.includes(word));await p.keyboard.press(key);await fallback.waitFor({state:'hidden'});await settled(p);const after=await readFocus(p)
    // Following actual Tab should remain at a reasonable point in the
    // open reader. A focus reset to BODY + next focus outside the active
    // reader is a concrete displaced keyboard context, not an assumption
    // that tapping text must preserve the exact earlier button focus.
    await p.keyboard.press(key==='Shift+Tab'?'Shift+Tab':'Tab');const next=await readFocus(p),lost=after.tag==='BODY'&&next.win!==kind&&after.activeWindow===kind
    console.log('CONTEXT_READER_DISMISS '+JSON.stringify({kind,key,prior,inMenu,after,next,lost,trace:await trace(p)}));if(lost)issues.push({case:'reader-focus-displaced',kind,key,prior,after,next});if(!after.selection?.includes(word))issues.push({case:'reader-selection-lost',kind,key,after})
   }
   await btn(w,'Close window').tap();await w.waitFor({state:'hidden'})
  }
  await cdp.detach();assert.deepEqual(await snapshot(p),before);assert.deepEqual(errors,[]);await c.close()
 }
 console.log('CONTEXT_FOCUS_NATIVE_RESULT '+JSON.stringify({issues}))
 // An actual focus displacement is an observed failure, not source-only
 // suspicion. If no attempt is conclusive, output remains non-reproduction.
 assert.deepEqual(issues,[])
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
