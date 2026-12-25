import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM,VirtualConsole}=req('jsdom')
const fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('navigator',dom.window.navigator);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}
const blobs=new Map();let downloaded
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download)downloaded={blob:blobs.get(this.href),filename:this.download}}
const originalClick=dom.window.HTMLInputElement.prototype.click
dom.window.HTMLInputElement.prototype.click=function(){if(this.type!=='file')originalClick.call(this)}
const bundleDir=await mkdtemp(join(tmpdir(),'study-app-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('.window.active:not([hidden])')
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){label=await openNewFilesDOM(label,until);const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 const parent=root?document:await until(active,'active folder')
 await click(root?'Desktop actions':'Create item',parent)
 await menu('New '+kind)
 const input=await until(()=>dialog()?.querySelector('input[name=name]'),'name input')
 setValue(input,name);await submit('Create');await until(()=>!dialog(),'dialog saved')
}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
try{
 await build({stdin:{contents:"export * from './src/shared/collection-export';export * from './src/shared/individual-study-card-export';export * from './src/storage/store';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-collection-export.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init()
 await test('Full saved collection snapshot includes all rows, every field, rich content and excludes Trash/foreign',async()=>{
  const dir=module.fresh('folder','','Folder');await module.put(dir)
  const owner=module.fresh('deck',dir.id,'QA export Terms');await module.put(owner)
  const other=module.fresh('deck','','Other');await module.put(other)
  for(let n=0;n<35;n++)await module.put({...module.fresh('card',owner.id,'வார்த்தை '+n),answer:'Meaning '+n,trick:'Memory '+n,html:'<p><strong>Extra '+n+'</strong></p>',updated:1700000000000+n})
  await module.put({...module.fresh('card',owner.id,'Trashed'),trash:1});await module.put(module.fresh('card',other.id,'Foreign'))
  const before=await module.db.entries.toArray()
  const buildRow=async r=>({id:r.id,title:r.name,group:'All saved',fields:[{label:'Meaning',value:r.answer||''},{label:'Memory Trick',value:r.trick||''}],richHtml:r.html})
  const ex=await module.prepareCollectionExport(owner.id,{buildRow});assert.equal(ex.rows,35);assert.equal(ex.article.querySelectorAll('.collection-export-row').length,35)
  assert.match(ex.article.textContent,/Meaning 34/);assert.match(ex.article.textContent,/Extra 0/);assert.doesNotMatch(ex.article.textContent,/Trashed|Foreign/);assert.equal(ex.article.querySelectorAll('.collection-export-group').length,0);assert.equal(ex.article.querySelectorAll('.term-export-card').length,35);assert.doesNotMatch(ex.article.textContent,/All saved|QA export Terms|saved entries/)
  assert.deepEqual(await module.db.entries.toArray(),before)
  const snap=module.snapshotCollectionExportRows(owner.id);assert.equal(snap.rows.length,35);const a=snap.rows[0];await module.put({...module.get(a.id),name:'Changed after snapshot',updated:1700000001000});assert.equal(snap.stillCurrent(),false)
 })
 await test('Corrupt local image stops full-file export instead of silently omitting it',async()=>{
  const owner=module.fresh('notes','','QA missing image');await module.put(owner)
  await module.saveAsset({id:'qa-visual-spoof',name:'invalid.png',blob:new Blob(['not a raster'],{type:'image/png'})})
  await module.put({...module.fresh('note',owner.id,'Text'),html:'<p>Saved content</p><figure data-asset="qa-visual-spoof" data-media="image"></figure>'})
  const before=await module.db.entries.toArray()
  await assert.rejects(module.prepareCollectionExport(owner.id,{buildRow:async r=>({id:r.id,title:r.name,richHtml:r.html})}),/Image unavailable/)
  assert.deepEqual(await module.db.entries.toArray(),before)
 })
 await test('Notes export includes committed linked sticky text; Sticky export snapshot detects target rename/move',async()=>{
  const folder=module.fresh('folder','','QA shared folder');await module.put(folder)
  const notes=module.fresh('notes',folder.id,'Notes A');await module.put(notes)
  const sticks=module.fresh('stickies','','Sticky B');await module.put(sticks)
  const note={...module.fresh('note',notes.id,'Tamil note'),html:'<p>தமிழ் note full detail</p>'};await module.put(note)
  const sticky={...module.fresh('note',sticks.id,'Reminder'),label:'Study Desktop Sticky Note v1',trick:module.stickyNoteMarker(note.id),html:'<p>Linked sticky exact content</p>'};await module.put(sticky)
  const notesOut=await module.prepareCollectionExport(notes.id,{buildRow:async r=>({id:r.id,title:r.name,richHtml:r.html})})
  assert.equal(notesOut.rows,1);assert.match(notesOut.article.textContent,/தமிழ் note full detail/);assert.match(notesOut.article.textContent,/Linked sticky exact content/)
  const ss=module.snapshotCollectionExportRows(sticks.id);assert.equal(ss.rows.length,1);await module.put({...module.get(note.id),name:'Renamed',updated:Date.now()});assert.equal(ss.stillCurrent(),false)
  const dirty=module.markDraftPending(notes.id);await assert.rejects(module.prepareCollectionExport(notes.id,{buildRow:async r=>({id:r.id,title:r.name,richHtml:r.html})}),/pending changes|Save or cancel/);module.markDraftSaved(notes.id)
 })
 await test('Sticky full and individual exports retain authored titles, body and exact pastel cards; no synthetic metadata',async()=>{
  const owner=module.fresh('stickies','','Revision sticky collection');await module.put(owner)
  const noteOwner=module.fresh('notes','','Linked note file'),note=module.fresh('note',noteOwner.id,'DO NOT PRINT LINK TARGET');await module.put(noteOwner,note)
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII=','base64')
  await module.saveAsset({id:'sticky-visual-png',name:'original.png',blob:new Blob([bytes],{type:'image/png'})})
  const a={...module.fresh('note',owner.id,'Authored sticky title A'),label:module.STICKY_LABEL,trick:module.stickyNoteMarker(note.id),color:'aqua',html:'<h2>Authored heading தமிழ்</h2><p><strong>bold text</strong> <em>italic</em></p><figure data-asset="sticky-visual-png" data-media="image"></figure>',updated:2}
  const b={...module.fresh('note',owner.id,'Second card body'),label:module.STICKY_LABEL,color:'rose',html:'<p>Second card body</p>',updated:1};await module.put(a,b)
  const before=await module.db.entries.toArray(),builder=async row=>({id:row.id,title:row.name,group:'Standalone DO NOT PRINT',fields:[{label:'Linked note',value:note.name},{label:'Colour',value:row.color},{label:'Updated',value:'Visible? no'}],richHtml:row.html})
  const full=await module.prepareCollectionExport(owner.id,{buildRow:builder})
  assert.ok(full.article.classList.contains('sticky-export'));assert.equal(full.rows,2);assert.equal(full.article.children.length,3);assert.equal(full.article.querySelector('.sticky-export-header h1').textContent,'Revision sticky collection')
  const cards=[...full.article.querySelectorAll(':scope>.sticky-export-card')];assert.equal(cards.length,2);assert.ok(cards.every(c=>c.classList.contains('sticky-export-card')))
  assert.equal(cards[0].style.backgroundColor,'rgb(195, 234, 231)');assert.equal(cards[1].style.backgroundColor,'rgb(245, 197, 215)');assert.ok(cards.every(c=>c.style.borderRadius==='14px'));assert.ok(cards.every(c=>!c.hasAttribute('data-colour')))
  assert.equal(cards[0].querySelector('.sticky-authored-title').textContent,'Authored sticky title A');assert.equal(cards[1].querySelector('.sticky-authored-title'),null);assert.equal(cards[0].querySelector('h2:not(.sticky-authored-title)').textContent,'Authored heading தமிழ்');assert.equal(cards[0].querySelector('strong').textContent,'bold text');assert.equal(cards[0].querySelector('em').textContent,'italic')
  assert.equal(cards[0].querySelector('img').dataset.exportSource,'data:image/png;base64,'+bytes.toString('base64'))
  assert.doesNotMatch(full.article.textContent,/DO NOT PRINT|saved entries|Full file|Linked note:|Colour:|Updated:/)
  const single=await module.prepareSavedStudyCard(owner.id,module.get(a.id),builder)
  assert.ok(single.article.classList.contains('sticky-export-individual'));assert.equal(single.article.children.length,1);assert.equal(single.article.firstElementChild.outerHTML,cards[0].outerHTML)
  assert.doesNotMatch(single.article.textContent,/Second card body|DO NOT PRINT|Linked note:|Colour:|Updated:/)
  assert.deepEqual(await module.db.entries.toArray(),before)
  // Prove the exporter snapshots live themed appearance, not hard-coded
  // colour-only logic, and uses a safe opaque equivalent for translucent fill.
  const themed=document.createElement('style');themed.textContent='.sticky-collection-paper{background-color:rgba(40,80,120,.5);color:rgb(15,25,35);border:1px solid rgb(50,60,70);border-radius:17px}'
  document.head.append(themed)
  try{
   const styled=await module.prepareCollectionExport(owner.id,{buildRow:async row=>{themed.textContent='.sticky-collection-paper{background-color:red;color:blue;border:1px solid black;border-radius:2px}';return builder(row)}})
   assert.ok([...styled.article.querySelectorAll(':scope>.sticky-export-card')].every(c=>c.style.backgroundColor==='rgb(148, 168, 188)'&&c.style.color==='rgb(15, 25, 35)'&&c.style.borderColor==='rgb(50, 60, 70)'&&c.style.borderRadius==='14px'))
   assert.equal(document.querySelectorAll('.sticky-collection-paper[aria-hidden=true]').length,0)
  }finally{themed.remove()}
  assert.deepEqual(await module.db.entries.toArray(),before)
  await module.patch(b.id,{html:'<p>Still present</p><figure data-asset="sticky-visual-png" data-media="file"></figure>'})
  await assert.rejects(module.prepareCollectionExport(owner.id,{buildRow:builder}),/attachment is unavailable/)
  assert.equal((await module.db.entries.get(a.id)).name,a.name)
 })
 await test('PNG ZIP includes every sheet with valid offsets and CRC and rejects non-PNG',async()=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW3sAAAAASUVORK5CYII=','base64')
  const zip=await module.zipPngSheets([new Blob([png]),new Blob([png])],'தமிழ்');const b=Buffer.from(await zip.arrayBuffer());assert.equal(zip.type,'application/zip')
  const end=b.length-22;assert.equal(b.readUInt32LE(end),0x06054b50);assert.equal(b.readUInt16LE(end+10),2)
  let central=b.readUInt32LE(end+16);let crc0
  for(let i=0;i<2;i++){assert.equal(b.readUInt32LE(central),0x02014b50);const nameLen=b.readUInt16LE(central+28),local=b.readUInt32LE(central+42);assert.equal(b.readUInt32LE(local),0x04034b50);assert.equal(b.readUInt16LE(local+6),0x800);const len=b.readUInt32LE(local+18),n=b.readUInt16LE(local+26);assert.equal(len,png.length);assert.deepEqual(b.subarray(local+30+n,local+30+n+len),png);const checksum=b.readUInt32LE(local+14);assert.equal(b.readUInt32LE(central+16),checksum);if(i===0)crc0=checksum;else assert.equal(checksum,crc0);central+=46+nameLen}
  assert.equal(central,end);await assert.rejects(module.zipPngSheets([new Blob(['bad'])],'bad'),/invalid/)
 })
 await test('Individual Notes PNG names are UTF-8 safe, case/NFC collision-proof and retain explicit page suffixes',async()=>{
  const names=new Set(),reserve=(title,page=1,total=1)=>module.uniqueNotePngName(title,page,total,names)
  assert.equal(reserve('தமிழ் Note'),'தமிழ் Note.png');assert.equal(reserve('தமிழ் NOTE'),'தமிழ் NOTE (2).png')
  assert.equal(reserve('Cafe\u0301'),'Cafe\u0301.png');assert.equal(reserve('Café'),'Café (2).png')
  assert.equal(reserve('CON'),'_CON.png');assert.equal(reserve('..'),'Note.png')
  assert.ok(!/[\/\\:*?"<>|]/.test(reserve('../folder\\note:bad?')))
  const big=reserve('😀தமிழ்'.repeat(80),2,5);assert.ok(big.endsWith(' - Sheet 002 of 005.png'));assert.ok(Buffer.byteLength(big,'utf8')<=240);assert.ok(!big.includes('�'))
  const owner=module.fresh('notes','','Broken media note collection');await module.put(owner)
  await module.saveAsset({id:'qa-broken-zip-raster',name:'invalid.png',blob:new Blob(['not a raster'],{type:'image/png'})})
  await module.put({...module.fresh('note',owner.id,'Note'),html:'<p>saved</p><figure data-asset="qa-broken-zip-raster" data-media="image"></figure>'})
  const before=await module.db.entries.toArray();await assert.rejects(module.exportNotesPngZip(owner.id),/Image unavailable/);assert.deepEqual(await module.db.entries.toArray(),before);assert.equal(downloaded,undefined)
 })
 await test('PNG sheet ZIP reserves unique ordered suffixes under UTF-8/title bounds',async()=>{
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW3sAAAAASUVORK5CYII=','base64')
  const titles=['தமிழ் Study '.repeat(13).slice(0,150),'க'.repeat(150),'x'.repeat(112)+'😀tail','😀'.repeat(78),'prefix\ud800invalid\udc00suffix','Folder/தமிழ்\\path:unsafe?','Short தமிழ்']
  const read=async(name,count)=>{
   const zip=await module.zipPngSheets(Array.from({length:count},()=>new Blob([png])),name),b=Buffer.from(await zip.arrayBuffer()),end=b.length-22;assert.equal(b.readUInt16LE(end+10),count)
   let central=b.readUInt32LE(end+16),priorLocal=-1,names=[]
   for(let i=0;i<count;i++){
    assert.equal(b.readUInt32LE(central),0x02014b50);const n=b.readUInt16LE(central+28),local=b.readUInt32LE(central+42);assert.ok(local>priorLocal);priorLocal=local
    const member=b.subarray(central+46,central+46+n),decoded=new TextDecoder('utf-8',{fatal:true}).decode(member);assert.ok(n<=240,'UTF-8 extraction name budget');assert.ok(!/[\/\\:\u0000-\u001f\ufffd]/.test(decoded));assert.ok(decoded.endsWith('-'+String(i+1).padStart(3,'0')+'.png'))
    assert.equal(b.readUInt32LE(local),0x04034b50);const localN=b.readUInt16LE(local+26),len=b.readUInt32LE(local+18);assert.equal(n,localN);assert.deepEqual(b.subarray(local+30,local+30+n),member);assert.equal(b.readUInt32LE(local+14),b.readUInt32LE(central+16));assert.equal(len,png.length);assert.deepEqual(b.subarray(local+30+n,local+30+n+len),png)
    names.push(decoded);central+=46+n
   }
   assert.equal(central,end);assert.equal(new Set(names).size,count);return names
  }
  for(const title of titles)await read(title,3)
  assert.deepEqual(await read('Short தமிழ்',3),['Short தமிழ்-001.png','Short தமிழ்-002.png','Short தமிழ்-003.png'])
  const last=await read('தமிழ்'.repeat(30),150);assert.ok(last.at(-1).endsWith('-150.png'))
 })
}finally{module?.db.close();console.log(JSON.stringify(results,null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
