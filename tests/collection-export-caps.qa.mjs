/** Bounded full-file export regression; small valid SVGs and deterministic text budget, never OOM. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json')),{JSDOM,VirtualConsole}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','navigator','localStorage','location'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['HTMLElement','HTMLInputElement','Element','Text','Node','DOMParser','XMLSerializer','MutationObserver','CustomEvent','Event','Blob'])if(k!=='Blob')set(k,dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
set('FileReader',class{async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
let m
try{
 const bundled=await build({stdin:{contents:"export * from './src/shared/collection-export';export * from './src/storage/store';export * from './src/features/concepts/concept-collection-export';",resolveDir:checkout,loader:'tsx'},platform:'node',format:'esm',bundle:true,write:false,jsx:'automatic',logLevel:'error'})
 m=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));await m.init()
 const owner=m.fresh('flowcharts','','Diagram limits');await m.put(owner)
 const rows=Array.from({length:241},(_,i)=>({...m.fresh('flowchart',owner.id,'Diagram '+i),answer:'flowchart LR\n A-->B',updated:1700000000000+i}))
 const raw={svg:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x="0" y="0" width="16" height="16" fill="#123456"/></svg>',width:16,height:16,diagramType:'flowchart',warnings:[]}
 const buildRow=async r=>({id:r.id,title:r.name,richHtml:r.html??'',diagram:{source:r.answer??'',raw}})
 await m.put(...rows.slice(0,240))
 let exported=await m.prepareCollectionExport(owner.id,{buildRow});assert.equal(exported.rows,240);assert.equal(exported.article.querySelectorAll('img').length,240);assert.match(exported.article.textContent,/Diagram 239/);exported=null
 await m.put(rows[240]);let before=await m.db.entries.toArray()
 await assert.rejects(m.prepareCollectionExport(owner.id,{buildRow}),/Too many image bytes for a safe full-file export/)
 assert.deepEqual(await m.db.entries.toArray(),before)
 console.log('PASS exactly 240 tiny valid diagrams; 241 rejected before URI conversion, unchanged committed rows')
 // Saved normal raster plus raw diagrams share the same image counter.
 const mix=m.fresh('flowcharts','','Mixed visual limit');await m.put(mix)
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6D6YAAAAASUVORK5CYII=','base64')
 const asset={id:'qa-cap-raster',name:'fixture.png',blob:new Blob([png],{type:'image/png'})};await m.saveAsset(asset)
 const mixed=Array.from({length:240},(_,i)=>({...m.fresh('flowchart',mix.id,'Mixed '+i),answer:'flowchart LR\n A-->B',html:i===0?'<figure data-asset="qa-cap-raster" data-media="image"></figure>':'',updated:1700000010000+i}))
 await m.put(...mixed.slice(0,239));exported=await m.prepareCollectionExport(mix.id,{buildRow});assert.equal(exported.article.querySelectorAll('img').length,240);exported=null
 await m.put(mixed[239]);before=await m.db.entries.toArray();await assert.rejects(m.prepareCollectionExport(mix.id,{buildRow}),/Too many image bytes/);assert.deepEqual(await m.db.entries.toArray(),before)
 console.log('PASS normal raster+239 diagrams share 240 limit; extra diagram rejected')
 const textOwner=m.fresh('concepts','','Text limit');await m.put(textOwner);await m.put({...m.fresh('concept',textOwner.id,'Ordinary title'),html:'<p>Ordinary content</p>',label:'தமிழ்',trick:'Memory trick exact'})
 const large='a'.repeat(8000001);before=await m.db.entries.toArray()
 await assert.rejects(m.prepareCollectionExport(textOwner.id,{buildRow:async r=>({id:r.id,title:r.name,fields:[{label:'Large',value:large}]})}),/too large for a single safe visual export/)
 await assert.rejects(m.prepareCollectionExport(textOwner.id,{buildRow:async r=>({id:r.id,title:r.name,diagram:{source:large,warning:'Preview unavailable'}})}),/too large for a single safe visual export/)
 for(const field of ['topic','memory','explanation']) await assert.rejects(m.prepareCollectionExport(textOwner.id,{buildRow:async r=>({id:r.id,title:r.name,concept:{topic:'',memory:'',explanation:'',[field]:large}})}),/too large for a single safe visual export/)
 await assert.rejects(m.prepareCollectionExport(textOwner.id,{buildRow:async r=>({id:r.id,title:r.name,fields:[{label:'Topic',value:'தமிழ்'}]})}),/concept attachment or content is unavailable/)
 const ordinary=await m.prepareCollectionExport(textOwner.id,{buildRow:m.buildConceptExportRow});assert.equal(ordinary.rows,1);assert.match(ordinary.article.textContent,/தமிழ்/);assert.match(ordinary.article.textContent,/Ordinary content/)
 assert.deepEqual(await m.db.entries.toArray(),before);console.log('PASS deterministic field, diagram-source and concept content text cap; ordinary complete Tamil export unchanged')
}finally{m?.db.close();dom.window.close()}
