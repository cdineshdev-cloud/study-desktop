/** Real app Trash + shared modal focus regression; synthetic JSDOM/IDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {createHash} from 'node:crypto'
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
// Emulate native implicit focus restoration and asynchronous close events.
// All focus calls use real JSDOM elements; no focus state is injected.
const origins=new WeakMap();let closeQueue=[],immediate=false,implicitConnected=false
dom.window.HTMLDialogElement.prototype.showModal=function(){origins.set(this,document.activeElement);this.setAttribute('open','');this.querySelector('button:not(:disabled)')?.focus()}
dom.window.HTMLDialogElement.prototype.close=function(){
 this.removeAttribute('open');const origin=origins.get(this);implicitConnected=!!origin?.isConnected
 if(origin?.isConnected)origin.focus();else if(this.contains(document.activeElement))document.activeElement.blur()
 const deliver=()=>this.dispatchEvent(new Event('close'));if(immediate)deliver();else closeQueue.push({dialog:this,deliver})
}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}

set('BroadcastChannel',dom.window.BroadcastChannel)


const dir=await mkdtemp(join(tmpdir(),'trash-focus-')),root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'bundle.mjs')
let m
try{
 await build({stdin:{contents:"export * from './src/storage/store';export {modal} from './src/shared/common';export const startApp=()=>import('./src/app/main');",resolveDir:root,loader:'tsx',sourcefile:'trash-focus.ts',},platform:'node',format:'esm',bundle:true,outfile:target,logLevel:'error'})
 m=await import(pathToFileURL(target).href);await m.startApp()
 const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{const start=Date.now();while(Date.now()-start<15000){const value=fn();if(value)return value;await sleep(20)}throw Error('Timed out '+label+' '+document.body.textContent.slice(-300))}
 const btn=(scope,name)=>scope.querySelector('button[aria-label="'+name+'"]:not(:disabled)')
 const focusClick=(b)=>{assert.ok(b);b.focus();assert.equal(document.activeElement,b);b.click()}
 const desktop=await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop')
 await sleep(100)

 const bytes=Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAfQ//73v/+BiOh/AAA=','base64'),unrelatedBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64')
 const exclusive='qa-irrevocable-exclusive',unrelatedAsset='qa-irrevocable-unrelated'
 const rowA={...m.fresh('note','','Stale restored note'),id:'qa-trash-stale-root',trash:10,html:'<p>Old trash body</p><figure data-asset="'+exclusive+'" data-media="image"></figure>'}
 const survivor={...m.fresh('note','','Independent survivor'),id:'qa-trash-survivor',html:'<p>Unrelated body</p><figure data-asset="'+unrelatedAsset+'" data-media="image"></figure>'}
 await m.saveAsset({id:exclusive,name:'exclusive.webp',blob:new Blob([bytes],{type:'image/webp'})});await m.saveAsset({id:unrelatedAsset,name:'unrelated.png',blob:new Blob([unrelatedBytes],{type:'image/png'})});await m.put(rowA,survivor)
 const original=await m.db.entries.get(rowA.id),unrelatedBefore=await m.db.entries.get(survivor.id),exclusiveBefore=await m.db.assets.get(exclusive),unrelatedAssetBefore=await m.db.assets.get(unrelatedAsset)
 assert.deepEqual(Buffer.from(await exclusiveBefore.blob.arrayBuffer()),bytes);assert.deepEqual(Buffer.from(await unrelatedAssetBefore.blob.arrayBuffer()),unrelatedBytes)
 focusClick(btn(document.querySelector('#dock-shell'),'Trash'));const trash=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash open')
 const opener=await until(()=>btn(trash,'Permanently delete '+rowA.name),'actual Trash delete control');focusClick(opener)
 const dialog=await until(()=>document.querySelector('dialog[open][aria-label="Permanently delete?"]'),'actual permanent-delete confirmation')
 assert.ok(dialog.contains(document.activeElement));assert.ok(dialog.textContent.includes(rowA.name));assert.ok(m.get(rowA.id).trash)
 // Synthetic independent durable restoration while a pre-existing confirmation
 // remains visible: intentionally bypasses cooperating app lock to model the
 // same stale durable record used in previous CAS regression fixtures.
 const restored={...original,trash:undefined,star:true,updated:original.updated+1,html:'<p>Restored independently தமிழ் <strong>new body</strong></p><figure data-asset="'+exclusive+'" data-media="image"></figure>'}
 await m.db.entries.put(restored);assert.deepEqual(await m.db.entries.get(rowA.id),restored);assert.equal(m.get(rowA.id).trash,10);assert.ok(opener.isConnected&&dialog.open)
 const submit=[...dialog.querySelectorAll('button')].find(b=>b.textContent==='Delete permanently'&&!b.disabled);assert.ok(submit);focusClick(submit)
 const outcome=await until(()=>{const error=dialog.querySelector('[role=alert]')?.textContent.trim();return error?{status:'refused',error}:!dialog.open?{status:'closed'}:null},'actual permanent delete settled')
 if(!dialog.open){const queued=closeQueue.find(e=>e.dialog===dialog);queued?.deliver()}
 const durable=await m.db.entries.get(rowA.id),other=await m.db.entries.get(survivor.id),asset=await m.db.assets.get(exclusive),otherAsset=await m.db.assets.get(unrelatedAsset)
 const bytesPreserved=!!asset&&Buffer.from(await asset.blob.arrayBuffer()).equals(bytes),otherBytesPreserved=!!otherAsset&&Buffer.from(await otherAsset.blob.arrayBuffer()).equals(unrelatedBytes)
 console.log('STALE_TRASH_PURGE_RESULT',JSON.stringify({assetHashBefore:createHash('sha256').update(bytes).digest('hex'),assetHashAfter:asset?createHash('sha256').update(Buffer.from(await asset.blob.arrayBuffer())).digest('hex'):null,outcome,materializedBefore:original,independentDurableRestoration:restored,actualDurable:durable??null,exclusiveAssetExists:!!asset,exclusiveBytesPreserved:bytesPreserved,unrelatedRowPreserved:JSON.stringify(other)===JSON.stringify(unrelatedBefore),unrelatedAssetPreserved:otherBytesPreserved}))
 assert.deepEqual(durable,restored,'Stale confirmation must never delete or modify an independently restored durable record')
 assert.ok(bytesPreserved,'Exclusive original binary must remain byte-for-byte')
 assert.deepEqual(other,unrelatedBefore);assert.ok(otherBytesPreserved)
 assert.equal(outcome.status,'refused','Stale confirmation must visibly refuse, not falsely report success')
 assert.match(outcome.error,/Trash changed while deleting/,'Refusal must indicate changed durable state, not unrelated recovery blocker')
 console.log('PASS actual stale purge confirmation refused; exact restored row/body/assets and unrelated data preserved')

 // Close a failed confirmation via actual Cancel, then reproduce a legitimate
 // successful delete after resetting only the synthetic independent mutation.
 const cancel=()=>{focusClick(btn(dialog,'Cancel'));const queued=closeQueue.find(e=>e.dialog===dialog);queued?.deliver()}
 cancel();assert.deepEqual(await m.db.entries.get(rowA.id),restored);assert.deepEqual(Buffer.from(await (await m.db.assets.get(exclusive)).blob.arrayBuffer()),bytes)
 await m.db.entries.put(original)
 const confirm=async(name)=>{const origin=await until(()=>btn(trash,'Permanently delete '+name),'current delete opener');focusClick(origin);return until(()=>document.querySelector('dialog[open][aria-label="Permanently delete?"]'),'new confirm')}
 const submitDelete=d=>focusClick([...d.querySelectorAll('button')].find(b=>b.textContent==='Delete permanently'&&!b.disabled))
 const outcomeFor=d=>until(()=>{const error=d.querySelector('[role=alert]')?.textContent.trim();return error?{status:'refused',error}:!d.open?{status:'closed'}:null},'actual purge settles')
 const dismiss=d=>{if(d.open)focusClick(btn(d,'Cancel'));const queued=closeQueue.find(e=>e.dialog===d);queued?.deliver()}
 let d=await confirm(rowA.name);submitDelete(d);const positive=await outcomeFor(d);assert.equal(positive.status,'closed');dismiss(d);assert.equal(await m.db.entries.get(rowA.id),undefined);assert.equal(await m.db.assets.get(exclusive),undefined);assert.deepEqual(await m.db.entries.get(survivor.id),unrelatedBefore);assert.deepEqual(Buffer.from(await (await m.db.assets.get(unrelatedAsset)).blob.arrayBuffer()),unrelatedBytes)
 console.log('PASS legitimate actual permanent purge deletes only confirmed row and exclusive original binary')
 // A newly added durable descendant or child moved outside the confirmed
 // subtree must cause an atomic refusal before deleting the parent/children.
 const folder={...m.fresh('folder','','Stale Trash folder'),id:'qa-stale-folder',trash:20},child={...m.fresh('note',folder.id,'Known child'),id:'qa-stale-child',html:'<p>original child</p>'}
 await m.put(folder,child);d=await confirm(folder.name)
 const newChild={...m.fresh('note',folder.id,'New durable child'),id:'qa-stale-new-child',html:'<p>new durable child</p>'}
 await m.db.entries.put(newChild);assert.equal(m.get(newChild.id),undefined);submitDelete(d);const newOutcome=await outcomeFor(d)
 assert.match(newOutcome.error??'',/Trash changed while deleting/);assert.deepEqual(await m.db.entries.get(folder.id),folder);assert.deepEqual(await m.db.entries.get(child.id),child);assert.deepEqual(await m.db.entries.get(newChild.id),newChild);dismiss(d)
 await m.db.entries.delete(newChild.id);d=await confirm(folder.name);const moved={...child,parentId:''};await m.db.entries.put(moved);submitDelete(d);const movedOutcome=await outcomeFor(d);assert.match(movedOutcome.error??'',/Trash changed while deleting/);assert.deepEqual(await m.db.entries.get(folder.id),folder);assert.deepEqual(await m.db.entries.get(child.id),moved);dismiss(d)
 console.log('PASS new durable descendant and moved child refuse entire confirmed subtree deletion')
 // If the confirmed subtree is still exact, a new independent durable
 // reference from a surviving row protects that asset at commit time.
 const shared='qa-late-shared-reference';await m.saveAsset({id:shared,name:'late-ref.webp',blob:new Blob([bytes],{type:'image/webp'})})
 const deleting={...m.fresh('note','','Late-reference Trash target'),id:'qa-late-shared-source',trash:30,html:'<p>old body</p><figure data-asset="'+shared+'"></figure>'};await m.put(deleting)
 d=await confirm(deleting.name);const newSurvivor={...unrelatedBefore,html:unrelatedBefore.html+'<figure data-asset="'+shared+'"></figure>'};await m.db.entries.put(newSurvivor)
 submitDelete(d);const sharedOutcome=await outcomeFor(d);assert.equal(sharedOutcome.status,'closed');dismiss(d);assert.equal(await m.db.entries.get(deleting.id),undefined);assert.deepEqual(await m.db.entries.get(survivor.id),newSurvivor);assert.deepEqual(Buffer.from(await (await m.db.assets.get(shared)).blob.arrayBuffer()),bytes);assert.deepEqual(Buffer.from(await (await m.db.assets.get(unrelatedAsset)).blob.arrayBuffer()),unrelatedBytes)
 console.log('PASS legitimate purge preserves exact newly referenced durable surviving image bytes')
}finally{m?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}
