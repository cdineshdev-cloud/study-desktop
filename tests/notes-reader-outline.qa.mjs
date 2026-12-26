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
const scrollProof=[];dom.window.HTMLElement.prototype.scrollIntoView=function(opts){if(/^H[1-6]$/.test(this.tagName))scrollProof.push({element:this,tag:this.tagName,text:this.textContent,opts})}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
const width=Number(process.argv[3]||1280);set('innerWidth',width);set('innerHeight',width<=650?720:800)
const media=q=>({matches:width<=650&&q.includes('max-width:650px'),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
const until=async(fn,label='',ms=15000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}




let module
const rows=[{id:'notes',parentId:'',type:'notes',name:'Outline fixture',order:1,updated:1700000000000},{id:'multiple',parentId:'notes',type:'note',name:'Mixed headings note',html:'<h2>Repeated தமிழ்</h2><p>First distinct body</p><h3>Mixed <strong>English</strong> தமிழ்</h3><p>Middle body</p><h2>Repeated தமிழ்</h2><p>Third distinct body</p><h4>   </h4><h2>Final chapter</h2><p>End exact</p>',order:2,updated:1700000000000},{id:'single',parentId:'notes',type:'note',name:'Single heading note',html:'<h2>Only one heading</h2><p>One body தமிழ்</p>',order:3,updated:1700000000000},{id:'many',parentId:'notes',type:'note',name:'Many headings note',html:Array.from({length:81},(_,i)=>'<h2>Heading '+i+' தமிழ்</h2><p>Body '+i+'</p>').join(''),order:4,updated:1700000000000}]
try{
 const source="import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import Notes,{StandaloneNoteWindow} from './src/features/notes/notes-collection';export * from './src/storage/store';const root=createRoot(document.getElementById('root'));function Harness(){const [child,setChild]=useState('multiple');const [standalone,setStandalone]=useState('multiple');return <><section id='embedded'><Notes id='notes' childId={child} onOpenChild={setChild} active={true}/></section><button id='standalone-single' onClick={()=>setStandalone('single')}>Switch standalone to single</button><button id='standalone-multiple' onClick={()=>setStandalone('multiple')}>Switch standalone to multiple</button><section id='standalone'><StandaloneNoteWindow id={standalone} onOpenCollection={()=>{}} onOpenFile={()=>{}} onEdit={()=>{}}/></section></>;}export function mount(){flushSync(()=>root.render(<Harness/>))}export function unmount(){root.unmount()}"
 await build({stdin:{contents:source,resolveDir:checkout,loader:'tsx',sourcefile:'outline-readers-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init();await module.put(...rows)
 const before=await module.db.entries.toArray();module.mount()
 const scope=id=>document.getElementById(id),outline=id=>scope(id).querySelector('.notes-reader-outline'),body=id=>scope(id).querySelector('.notes-reader-body .rich')
 const expected=['Repeated தமிழ்','Mixed English தமிழ்','Repeated தமிழ்','Final chapter']
 const proofs=[]
 const assertOutline=async(id)=>{
  const panel=await until(()=>outline(id),'outline '+id);assert.equal(panel.open,false);assert.equal(panel.querySelector('summary').textContent,'Contents (4)')
  assert.equal(panel.querySelector('nav').getAttribute('aria-label'),'Note contents')
  const buttons=[...panel.querySelectorAll('nav ol button')];assert.deepEqual(buttons.map(b=>b.textContent),expected)
  assert.equal(scope(id).querySelector('.editor.tiptap'),null);assert.equal(body(id).getAttribute('contenteditable'),null)
  const actualHeadings=[...body(id).querySelectorAll(':scope>h1,:scope>h2,:scope>h3,:scope>h4,:scope>h5,:scope>h6')]
  assert.equal(actualHeadings.length,5);assert.equal(actualHeadings[3].textContent.trim(),'');assert.equal(actualHeadings[4].textContent,'Final chapter')
  for(const [buttonIndex,headingIndex] of [[0,0],[1,1],[2,2],[3,4]]){
   const summary=panel.querySelector('summary');summary.click();await until(()=>panel.open,'details opened '+id);const count=scrollProof.length
   buttons[buttonIndex].click();await until(()=>scrollProof.length===count+1,'heading scroll command '+id);assert.equal(panel.open,false)
   const sc=scrollProof.at(-1);assert.equal(sc.element,actualHeadings[headingIndex]);assert.equal(document.activeElement,actualHeadings[headingIndex]);assert.deepEqual(sc.opts,{block:'start',behavior:'auto'});assert.equal(sc.element.tabIndex,-1)
   proofs.push({mode:id,buttonIndex,headingIndex,text:sc.text,focused:document.activeElement===sc.element,scrollOptions:sc.opts,detailsCollapsed:!panel.open})
  }
  assert.equal(actualHeadings[0].id,'');assert.equal(actualHeadings[2].id,'')
 }
 await assertOutline('embedded');await assertOutline('standalone')
 scope('embedded').querySelector('button[aria-label="All notes"]').click();await until(()=>scope('embedded').querySelector('button[aria-label="Open note Single heading note"]'),'single note tile')
 scope('embedded').querySelector('button[aria-label="Open note Single heading note"]').click();await until(()=>body('embedded')?.querySelector('h2')?.textContent==='Only one heading','embedded single reader');await sleep(100);assert.equal(outline('embedded'),null)
 document.getElementById('standalone-single').click();await until(()=>body('standalone')?.querySelector('h2')?.textContent==='Only one heading','standalone single reader');await sleep(100);assert.equal(outline('standalone'),null)
 document.getElementById('standalone-multiple').click();await until(()=>outline('standalone'),'standalone restored outline');assert.equal(outline('standalone').open,false);assert.deepEqual([...outline('standalone').querySelectorAll('nav ol button')].map(x=>x.textContent),expected)
 scope('embedded').querySelector('button[aria-label="All notes"]').click();await until(()=>scope('embedded').querySelector('button[aria-label="Open note Mixed headings note"]'),'multiple note tile');scope('embedded').querySelector('button[aria-label="Open note Mixed headings note"]').click();await until(()=>outline('embedded'),'embedded restored outline');assert.equal(outline('embedded').open,false)
 scope('embedded').querySelector('button[aria-label="All notes"]').click();await until(()=>scope('embedded').querySelector('button[aria-label="Open note Many headings note"]'),'many note tile');scope('embedded').querySelector('button[aria-label="Open note Many headings note"]').click();const many=await until(()=>outline('embedded'),'many outline');assert.equal(many.querySelector('summary').textContent,'Contents (81)');many.querySelector('summary').click();await until(()=>many.open,'many open');assert.equal(many.querySelectorAll('nav ol button').length,80)
 const more=[...many.querySelectorAll('nav>button')].find(b=>b.textContent==='Show more headings');assert.ok(more);more.click();await until(()=>many.querySelectorAll('nav ol button').length===81,'more headings');many.querySelectorAll('nav ol button')[80].click();await until(()=>document.activeElement?.textContent==='Heading 80 தமிழ்','last heading focus');assert.equal(scrollProof.at(-1).text,'Heading 80 தமிழ்');assert.equal(many.open,false)
 assert.deepEqual(await module.db.entries.toArray(),before);assert.equal(await module.db.assets.count(),0);assert.equal(module.unsaved(),false)
 console.log('SAVED_NOTE_OUTLINE_MOUNTED_PASS '+JSON.stringify({checks:proofs.length,proofs,singleNoOutlineBoth:true,noteSwitchResetBoth:true,moreHeadings80To81:true,lastHeadingFocused:true,persistedRowsUnchanged:true,zeroAssets:true,noDraft:true}))
 module.unmount()
}finally{module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
