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
let phoneMode=false;const media=q=>({matches:phoneMode&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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

const manualControl=(label,scope=active())=>[...(scope?.querySelectorAll('.legacy-manual-actions button')||[])].find(b=>b.textContent===label)
const manualStatus=(scope=active())=>scope?.querySelector('.legacy-manual-actions [role=status]')?.textContent||''
async function legacyReady(scope){await until(()=>{const f=(scope??active())?.querySelector('.document-title,.study-file-fields input');return f&&!f.disabled},'legacy recovery inspected')}
async function manualClick(label,scope=active()){const b=await until(()=>{const x=manualControl(label,scope);return x&&!x.disabled&&x},'manual '+label);b.click();await sleep(45)}
async function saveLegacy(scope=active()){await manualClick('Save',scope);await until(()=>manualStatus(scope).includes('Saved ·'),'explicit legacy save and recovery cleanup')}
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){label=await openNewFilesDOM(label,until);const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 if(kind==='Note'){
  const parentId=root?'':active()?.getAttribute('data-entry-id')||'';
  const row=module.fresh('note',parentId,name);await module.put(row);
  const tile=await until(()=>document.querySelector('[data-file-id="'+row.id+'"] .file-tile'),'legacy note fixture tile');tile.click();
  await until(()=>active()?.getAttribute('data-entry-id')===row.id,'legacy note open');return;
 }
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
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let alpha, beta, folder, child, normal
 await test('Desktop maximize uses full window, toggle Dock does not change inline geometry',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  await create('Note','Alpha',true);alpha=await until(()=>[...module.items.values()].find(x=>x.name==='Alpha'),'alpha')
  await legacyReady();const e=await until(editor,'alpha editor'); e.commands.setContent('<p>தமிழ் alpha draft</p>',{emitUpdate:true})
  const w=await until(active,'alpha window')
  const saved={width:w.style.width,height:w.style.height,left:w.style.left,top:w.style.top}
  set('innerWidth',700);set('innerHeight',430);dom.window.innerWidth=700;dom.window.innerHeight=430;window.dispatchEvent(new Event('resize'));await sleep(45)
  assert.ok(parseFloat(w.style.left)+parseFloat(w.style.width)<=700);assert.ok(parseFloat(w.style.top)+parseFloat(w.style.height)<=430)
  assert.ok(parseFloat(w.style.width)>0&&parseFloat(w.style.height)>0)
  set('innerWidth',1280);set('innerHeight',800);dom.window.innerWidth=1280;dom.window.innerHeight=800;window.dispatchEvent(new Event('resize'));await sleep(45)
  assert.deepEqual({width:w.style.width,height:w.style.height,left:w.style.left,top:w.style.top},saved)
  await click('Maximize / restore window',w)
  assert.equal(w.style.height,'100%');assert.equal(w.style.width,'100%');assert.equal(w.style.left,'0px')
  assert.equal(document.querySelector('#dock').hidden,true)
  const geometry=w.getAttribute('style');await click('Show open windows',document.querySelector('#dock-shell'))
  assert.equal(document.querySelector('#dock').hidden,false);assert.equal(w.getAttribute('style'),geometry);assert.equal(document.querySelector('#dock-trigger'),null,'expanded desktop Dock has no redundant reveal');assert.ok(document.querySelector('#dock-shell>.dock-shell-actions>.dock-desktop'));assert.equal(document.querySelector('#dock .dock-desktop'),null,'utility not counted as open window')
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await sleep(40)
  assert.equal(document.querySelector('#dock').hidden,true);assert.equal(w.getAttribute('style'),geometry);assert.ok(document.querySelector('#dock-trigger'),'keyboard dismissal restores accessible reveal')
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show desktop',document.querySelector('#dock-shell'))
  assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,1)
 })
 await test('Mobile Back and explicit Minimize reveal desktop while preserving an open draft',async()=>{
  phoneMode=true;set('innerWidth',390);set('innerHeight',844);dom.window.innerWidth=390;dom.window.innerHeight=844;window.dispatchEvent(new Event('resize'));await sleep(40)
  await click('Show Alpha',document.querySelector('#dock'));const a=await until(active,'alpha restored');assert.equal(a.getAttribute('aria-label'),'Alpha')
  assert.equal(document.querySelector('#dock').hidden,true)
  await click('Show open windows',document.querySelector('#dock-shell'));assert.equal(document.querySelector('#dock').hidden,false)
  await click('Hide open windows',document.querySelector('#dock-shell'));assert.equal(document.querySelector('#dock').hidden,true)
  a.querySelector('.phone-minimize').click();await sleep(50);assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,1)
  await click('Show Alpha',document.querySelector('#dock'));const restored=await until(active,'alpha restored');assert.match((await until(editor,'alpha editor')).getHTML(),/தமிழ் alpha draft/)
  const min=restored.querySelector('.phone-minimize');assert.ok(min);min.click();await sleep(50);assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,1)
  await create('Note','Beta',true);beta=await until(()=>[...module.items.values()].find(x=>x.name==='Beta'),'beta')
  await legacyReady();const e=await until(editor,'beta editor');e.commands.setContent('<p>Beta content</p>',{emitUpdate:true})
  assert.equal(document.querySelectorAll('[data-win]').length,2)
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Alpha',document.querySelector('#dock'))
  assert.match((await until(editor,'alpha editor re-opened')).getHTML(),/தமிழ் alpha draft/)
  assert.equal(document.querySelectorAll('.window:not([hidden])').length,1);assert.equal(document.querySelectorAll('[data-win]').length,2)
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Beta',document.querySelector('#dock'))
  assert.match((await until(editor,'beta editor re-opened')).getHTML(),/Beta content/)
  assert.doesNotMatch(module.get(alpha.id).html||'',/தமிழ் alpha draft/);assert.doesNotMatch(module.get(beta.id).html||'',/Beta content/);await saveLegacy(active());await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Alpha',document.querySelector('#dock'));await saveLegacy(active());await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Beta',document.querySelector('#dock'));assert.match(module.get(alpha.id).html,/தமிழ் alpha draft/);assert.match(module.get(beta.id).html,/Beta content/)
  active().querySelector('.phone-minimize').click();await sleep(50);assert.equal(active(),null)
 })
 await test('Mobile nested folders have independent Open in New Window; normal tap continues same window',async()=>{
  await create('Folder','Parent',true);folder=[...module.items.values()].find(x=>x.name==='Parent')
  await click('Parent — Folder');assert.equal((await until(active,'parent window')).getAttribute('aria-label'),'Parent')
  await create('Folder','Child');child=[...module.items.values()].find(x=>x.name==='Child');assert.equal(child.parentId,folder.id)
  await create('Folder','Normal');normal=[...module.items.values()].find(x=>x.name==='Normal');assert.equal(normal.parentId,folder.id)
  const count=document.querySelectorAll('[data-win]').length
  await click('Normal — Folder',active());assert.equal((await until(active,'normal')).getAttribute('aria-label'),'Normal');assert.equal(document.querySelectorAll('[data-win]').length,count)
  await click('Back',active().querySelector('.finder-breadcrumb'));assert.equal((await until(active,'parent')).getAttribute('aria-label'),'Parent')
  await click('Actions for Child',active());await menu('Open in New Window');assert.equal((await until(active,'child')).getAttribute('aria-label'),'Child');assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Parent',document.querySelector('#dock'))
  assert.equal((await until(active,'parent')).getAttribute('aria-label'),'Parent');assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Child',document.querySelector('#dock'))
  const c=await until(active,'child');await click('Close window',c.querySelector('header'));await until(()=>!c.isConnected,'child explicitly closed');assert.equal(document.querySelectorAll('[data-win]').length,count)
 })
 await test('Mobile Back to a separately open history folder raises it without losing either window; normal Back/Forward still works',async()=>{
  const parent=await until(active,'parent active');assert.equal(parent.getAttribute('aria-label'),'Parent')
  await click('Normal — Folder',parent)
  assert.equal((await until(active,'normal active')).getAttribute('aria-label'),'Normal')
  active().querySelector('.phone-minimize').click();await sleep(50)
  assert.equal(active(),null);const count=document.querySelectorAll('[data-win]').length
  await click('Parent — Folder')
  await until(()=>active()?.getAttribute('aria-label')==='Parent','second parent window')
  assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Normal',document.querySelector('#dock'))
  await until(()=>active()?.getAttribute('aria-label')==='Normal','restore normal window')
  await click('Back',active().querySelector('.finder-breadcrumb'))
  await until(()=>active()?.getAttribute('aria-label')==='Parent','existing parent raised')
  assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  const parentWindow=active();await click('Close window',parentWindow.querySelector('header'));await until(()=>!parentWindow.isConnected,'separate parent closed')
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Normal',document.querySelector('#dock'))
  await click('Back',active().querySelector('.finder-breadcrumb'));await until(()=>active()?.getAttribute('aria-label')==='Parent','regular history back')
  await click('Forward',active().querySelector('.finder-breadcrumb'));await until(()=>active()?.getAttribute('aria-label')==='Normal','regular history forward')
  await click('Back',active().querySelector('.finder-breadcrumb'));await until(()=>active()?.getAttribute('aria-label')==='Parent','return to parent')
  assert.equal(document.querySelectorAll('[data-win]').length,count)
 })
 await test('Mobile center dash gesture opens Dock, cycles nearby windows, preserves draft and dismisses',async()=>{
  const synth=(el,type,x,y,id=7)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperty(ev,'pointerId',{value:id});Object.defineProperty(ev,'pointerType',{value:'touch'});el.dispatchEvent(ev)}
  const dash=()=>document.querySelector('#dock-trigger'),dock=()=>document.querySelector('#dock'),gesture=(dx,dy)=>{const d=dash();assert.ok(d);synth(d,'pointerdown',195,824);synth(d,'pointerup',195+dx,824+dy)}
  assert.ok(active());const count=document.querySelectorAll('[data-win]').length;assert.ok(!document.querySelector('.corner-gesture'));assert.equal(dash().querySelector('svg'),null)
  const area=active().querySelector('.panel');synth(area,'pointerdown',10,800);synth(area,'pointerup',60,740);await sleep(40);assert.equal(dock().hidden,true)
  gesture(2,7);await sleep(40);assert.equal(dock().hidden,true)
  gesture(0,-50);await until(()=>!dock().hidden,'up reveals Dock');assert.equal(dash(),null)
  assert.equal(dock().querySelectorAll('.dock-window').length,count)
  const identity=active();const close=button('Close window',identity.querySelector('header'));assert.equal(close.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1})),false,'release click retargeted to editor close is consumed');assert.equal(active(),identity);assert.equal(document.querySelectorAll('[data-win]').length,count)
  await click('Show Alpha',dock());assert.equal((await until(active,'alpha restored')).getAttribute('aria-label'),'Alpha');assert.match((await until(editor,'alpha editor')).getHTML(),/தமிழ் alpha draft/);assert.equal(dock().hidden,true);assert.ok(dash())
  const order=[...dock().querySelectorAll('.dock-window')].map(x=>x.getAttribute('aria-label').slice(5)),i=order.indexOf('Alpha');assert.ok(i>=0)
  gesture(55,0);await until(()=>active()?.getAttribute('aria-label')===order[(i+1)%order.length],'right neighboring window');gesture(-55,0);await until(()=>active()?.getAttribute('aria-label')==='Alpha','left cycles back');assert.equal(document.querySelectorAll('[data-win]').length,count)
  await sleep(530);await click('Show open windows');await until(()=>!dock().hidden,'tap reveals Dock');document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));await until(()=>dock().hidden,'outside dismiss')
  await click('Show open windows');window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await until(()=>dock().hidden,'Escape dismiss');assert.ok(dash())
 })
 await test('Folder tabs preserve independent history, one window, explicit New Window for files and Desktop tab',async()=>{
  const parent=module.fresh('folder','','Tab project'),a=module.fresh('folder',parent.id,'Tab A'),b=module.fresh('folder',parent.id,'Tab B'),deep=module.fresh('folder',a.id,'Tab deep'),note=module.fresh('note',deep.id,'Tab note');await module.put(parent,a,b,deep,note)
  active()?.querySelector('.phone-minimize')?.click();await until(()=>!active(),'return desktop')
  const count=document.querySelectorAll('[data-win]').length,desktop=await until(()=>button('Tab project — Folder'),'project desktop')
  desktop.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100}));await menu('Open in New Tab')
  const host=await until(()=>active()?.getAttribute('data-entry-id')===parent.id&&active(),'desktop-created Finder tabs');assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  const tabs=()=>[...host.querySelectorAll('[role=tab]')],names=()=>tabs().map(t=>t.textContent),tab=name=>tabs().find(t=>t.textContent===name)
  assert.deepEqual(names(),['Desktop','Tab project']);assert.equal(tab('Tab project').getAttribute('aria-selected'),'true')
  await click('Actions for Tab A',host);await menu('Open in New Tab');await until(()=>host.getAttribute('data-entry-id')===a.id,'A opened as tab');assert.equal(active(),host);assert.deepEqual(names(),['Desktop','Tab project','Tab A'])
  await click('Tab deep — Folder',host);await until(()=>host.getAttribute('data-entry-id')===deep.id,'A tab navigated');assert.deepEqual(names(),['Desktop','Tab project','Tab deep'])
  tab('Tab project').click();await until(()=>host.getAttribute('data-entry-id')===parent.id,'project switched');await click('Tab B — Folder',host);await until(()=>host.getAttribute('data-entry-id')===b.id,'B navigated independently')
  tab('Tab deep').click();await until(()=>host.getAttribute('data-entry-id')===deep.id,'A restored');await click('Back',host.querySelector('.finder-breadcrumb'));await until(()=>host.getAttribute('data-entry-id')===a.id,'A independent back')
  await click('Forward',host.querySelector('.finder-breadcrumb'));await until(()=>host.getAttribute('data-entry-id')===deep.id,'A independent forward')
  tab('Tab B').click();await until(()=>host.getAttribute('data-entry-id')===b.id,'B restored');await click('Back',host.querySelector('.finder-breadcrumb'));await until(()=>host.getAttribute('data-entry-id')===parent.id,'B independent back')
  tab('Tab deep').click();await until(()=>host.getAttribute('data-entry-id')===deep.id,'A restored again');assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await click('Actions for Tab note',host);const fileMenu=[...document.querySelectorAll('[role=menuitem]')].map(x=>x.textContent);assert.ok(fileMenu.includes('Open in New Window'));assert.ok(!fileMenu.includes('Open in New Tab'));await menu('Open in New Window');await until(()=>active()?.getAttribute('data-entry-id')===note.id,'file separate window')
  const fileWin=active();await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Tab deep',document.querySelector('#dock'));await until(()=>active()===host,'return tab host')
  await click('Actions for Tab note',host);await menu('Open in New Window');await until(()=>active()===fileWin,'existing file raised');assert.equal(document.querySelectorAll('[data-win]').length,count+2)
  await click('Close window',fileWin.querySelector('header'));await until(()=>!fileWin.isConnected,'close file');await until(()=>active()===host,'tab host survives')
  phoneMode=false;set('innerWidth',1280);set('innerHeight',800);dom.window.innerWidth=1280;dom.window.innerHeight=800;window.dispatchEvent(new Event('resize'));await sleep(50);assert.equal(names().length,3)
  await click('Close tab Tab deep',host);await until(()=>names().length===2,'close active tab leaves host');assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await module.put({...module.get(parent.id),trash:Date.now()});await until(()=>host.getAttribute('data-entry-id')===''&&!host.querySelector('.finder-tabs'),'invalid folder tab pruned, Desktop survives')
  assert.equal(document.querySelectorAll('[data-win]').length,count+1);assert.equal(await module.db.entries.count(),module.items.size)
  await click('Close window',host.querySelector('header'));await until(()=>!host.isConnected,'close host')
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
