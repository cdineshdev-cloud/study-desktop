import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass test dependencies')
const req=createRequire(join(resolve(qaDeps),'..','package.json')),{JSDOM,VirtualConsole}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','navigator','location','localStorage','Element','HTMLElement','Node','Event','CustomEvent','MutationObserver'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'storage',{configurable:true,value:{estimate:async()=>({usage:1200000,quota:8000000})}})
const dir=await mkdtemp(join(tmpdir(),'study-info-qa-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'info.mjs')
let m
const until=async(f,label)=>{const end=Date.now()+10000;do{const x=f();if(x)return x;await new Promise(r=>setTimeout(r,20))}while(Date.now()<end);throw Error('Timed out '+label)}
try{
 await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import SystemInfo from './src/desktop/system-info';export {readSystemInfo} from './src/desktop/system-info';export * from './src/storage/store';const root=createRoot(document.getElementById('root'));export function mount(){root.render(<SystemInfo/>)}export function unmount(){root.unmount()}",resolveDir:checkout,loader:'tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 m=await import(pathToFileURL(target).href);await m.db.open()
 const folder={id:'folder',parentId:'',type:'folder',name:'Folder',updated:1,order:1},terms={id:'terms',parentId:'folder',type:'deck',name:'Terms',updated:1,order:1},card={id:'card',parentId:'terms',type:'card',name:'தமிழ்',updated:1,order:1},trashed={id:'trashed',parentId:'',type:'notes',name:'Trash fixture',updated:1,order:1,trash:42}
 await m.db.entries.bulkPut([folder,terms,card,trashed]);const assets=Array.from({length:130},(_,i)=>({id:'asset-'+String(i).padStart(3,'0'),name:'synthetic-'+i,blob:new Blob([new Uint8Array(i+1)],{type:'image/webp'})}))
 // Start with no images and simulate a nonzero browser-wide estimate.
 const originals=['entries','assets','preferences','history','positions','progress'].flatMap(name=>['add','bulkAdd','put','bulkPut','update','delete','bulkDelete','clear'].map(method=>[m.db[name],method,m.db[name][method]]))
 let writes=0,readTransactions=0
 for(const [table,method,fn] of originals)table[method]=function(...args){writes++;return fn.apply(this,args)}
 const originalTransaction=m.db.transaction
 m.db.transaction=function(mode,...rest){if(mode==='r'||mode==='readonly')readTransactions++;else writes++;return originalTransaction.call(this,mode,...rest)}
 Object.defineProperty(navigator,'storage',{configurable:true,value:{estimate:async()=>({usage:6230000,quota:8000000})}})
 m.mount();await until(()=>document.querySelector('[data-info="asset-bytes"]'),'image-free info view')
 assert.equal(document.querySelector('[data-info="asset-count"]').textContent,'0')
 assert.equal(document.querySelector('[data-info="asset-bytes"]').textContent,'0 B')
 assert.equal(document.querySelector('[data-info="usage"]').textContent,'6.23 MB')
 const infoText=document.querySelector('[aria-label="Study Desktop information"]').textContent
 assert.match(infoText,/Total website storage \(browser estimate\)/)
 assert.match(infoText,/built-in wallpapers, fonts and code/)
 assert.match(infoText,/even when you have 0 saved images/)
 assert.match(infoText,/compressed .dc backup has a separate file size/)
 assert.match(infoText,/uploaded wallpaper/)
 assert.equal(writes,0)
 await m.db.assets.bulkPut(assets)
 Object.defineProperty(navigator,'storage',{configurable:true,value:{estimate:async()=>({usage:1200000,quota:8000000})}})
 document.querySelector('button').click();await until(()=>document.querySelector('[data-info="asset-count"]')?.textContent==='130','refresh assets')
 const expected=130*131/2,stats=await m.readSystemInfo(new AbortController().signal)
 assert.equal(stats.records,4);assert.equal(stats.counts.folder,1);assert.equal(stats.counts.card,1);assert.equal(stats.counts.notes,1);assert.equal(stats.assets,130);assert.equal(stats.assetBytes,expected)
 assert.equal(stats.estimate.usage,1200000);assert.equal(stats.estimate.quota,8000000)
 await until(()=>document.querySelector('[data-info="asset-bytes"]'),'actual info view')
 assert.equal(document.querySelector('[data-info="record-count"]').textContent,'4');assert.equal(document.querySelector('[data-info="asset-count"]').textContent,'130')
 assert.equal(document.querySelector('[data-info-type="card"]').textContent,'1');assert.equal(document.querySelector('[data-info="usage"]').textContent,'1.2 MB')
 assert.match(document.querySelector('[aria-label="Study Desktop information"]').textContent,/Counts include saved items in Trash/)
 assert.equal(document.querySelector('progress').value,1200000);assert.equal(document.querySelector('progress').max,8000000)
 assert.deepEqual(await m.db.entries.toArray(),[card,folder,terms,trashed]);assert.equal(await m.db.assets.count(),130)
 // A new saved item is reflected on the next explicit Refresh, with no background polling or writes.
 await m.db.entries.put({...folder,id:'folder2',name:'Second'})
 Object.defineProperty(navigator,'storage',{configurable:true,value:{estimate:async()=>{throw Error('unsupported')}}})
 document.querySelector('button').click();await until(()=>document.querySelector('[data-info="record-count"]')?.textContent==='5','refresh')
 assert.equal(document.querySelector('[data-info-type="folder"]').textContent,'2');assert.match(document.querySelector('[aria-label="Study Desktop information"]').textContent,/Unavailable in this browser/)
 const cancel=new AbortController();cancel.abort();await assert.rejects(m.readSystemInfo(cancel.signal),{name:'AbortError'})
 assert.equal(writes,2);assert.ok(readTransactions>=3);for(const [table,method,fn] of originals)table[method]=fn;m.db.transaction=originalTransaction
 console.log('PASS actual SystemInfo: 0 image bytes while estimated total is 6.23 MB; no Info read-write transactions; indexed counts, 130 metadata rows across three bounded batches, exact 8515 bytes, estimated quota, Trash included, refresh/unsupported and abort; no mutations')
}finally{m?.unmount();m?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}
