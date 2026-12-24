/** Actual Store purge of disposable synthetic saved rows in JSDOM + fake IDB.
 * Count real visits and template parses, not a simulated set-difference loop.
 */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json')),{JSDOM,VirtualConsole}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-asset-purge.invalid/',virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','localStorage','location','CustomEvent','Event','BroadcastChannel'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
const locks=new Set()
set('navigator',{locks:{request(name,_opts,cb){if(locks.has(name))return Promise.resolve(cb(null));locks.add(name);return Promise.resolve(cb({name})).finally(()=>locks.delete(name))}}})
const dir=await mkdtemp(join(tmpdir(),'study-purge-bounds-')),root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),bundle=join(dir,'store.mjs')
let m
try{
 await build({stdin:{contents:"export * from './src/storage/store'",resolveDir:root,loader:'tsx'},format:'esm',platform:'node',bundle:true,outfile:bundle,logLevel:'error'})
 m=await import(pathToFileURL(bundle).href)
 const count=1500,pad=i=>String(i).padStart(5,'0'),bytes=Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAfQ//73v/+BiOh/AAA=','base64')
 const row=(id,name,html,extra={})=>({id,parentId:'',type:'note',name,html,updated:1,order:1,...extra})
 const figure=id=>'<figure data-asset="'+id+'" data-media="image"></figure>'
 const unrelated=Array.from({length:count},(_,i)=>row('u-'+pad(i),'Retained '+i,'<p>தமிழ் fixture '+i+'</p>'+figure('unrelated-'+pad(i))))
 const retained=row('a-restorable','Separately trashed reference',figure('shared')+figure('shared'),{trash:3})
 const plain=row('z-plain','Text only','<p>தமிழ் no media</p>',{trash:3})
 const shared=row('z-shared','Shared ref',figure('shared'),{trash:3})
 const wall=row('z-wall','Wallpaper ref',figure('wallpaper'),{trash:3})
 const parent={id:'z-folder',parentId:'',type:'folder',name:'Delete subtree',updated:1,order:1,trash:3}
 const nested=row('z-child','Deleted descendant',figure('exclusive')+figure('shared')+figure('wallpaper'),{parentId:parent.id})
 const failure=row('z-failure','Transaction rollback',figure('rollback'),{trash:3})
 const assetIds=['shared','wallpaper','exclusive','rollback','orphan',...Array.from({length:count},(_,i)=>'unrelated-'+pad(i))]
 await m.db.open()
 await m.db.assets.bulkPut(assetIds.map(id=>({id,name:id+'.webp',blob:new Blob([bytes],{type:'image/webp'})})))
 await m.db.entries.bulkPut([retained,...unrelated,plain,shared,wall,parent,nested,failure])
 await m.db.preferences.put({...m.prefs,custom:'wallpaper'});m.db.close();await m.init()
 assert.equal(m.items.size,count+7);assert.equal(m.prefs.custom,'wallpaper')
 const inspect=async(id,action=()=>m.purge(id))=>{
  const originalCreate=document.createElement,originalValues=m.items.values
  let parse=0,visits=0
  document.createElement=function(name,...args){if(name==='template')parse++;return originalCreate.call(this,name,...args)}
  m.items.values=function*(){for(const x of originalValues.call(this)){visits++;yield x}}
  const start=performance.now()
  try{await action()}finally{document.createElement=originalCreate;m.items.values=originalValues}
  return {visits,parse,elapsedMs:Math.round((performance.now()-start)*10)/10}
 }
 const verifyAsset=async id=>assert.deepEqual(Buffer.from(await (await m.db.assets.get(id)).blob.arrayBuffer()),bytes)
 const plainStats=await inspect(plain.id);assert.equal(await m.db.entries.get(plain.id),undefined)
 const sharedStats=await inspect(shared.id);assert.equal(await m.db.entries.get(shared.id),undefined);await verifyAsset('shared')
 const wallpaperStats=await inspect(wall.id);assert.equal(await m.db.entries.get(wall.id),undefined);await verifyAsset('wallpaper')
 console.log('PURGE_BOUNDS',JSON.stringify({rows:count,plain:plainStats,shared:sharedStats,wallpaper:wallpaperStats}))
 assert.equal(plainStats.visits,0,'text-only purge must not traverse other saved rows')
 assert.equal(plainStats.parse,0,'text-only purge must not parse unrelated attachments')
 assert.equal(sharedStats.visits,1,'shared candidate proven by first retained row; no remaining candidates')
 assert.equal(sharedStats.parse,2,'parse deleted row and proving retained row only')
 assert.equal(wallpaperStats.visits,0,'wallpaper preference already proves retention')
 assert.equal(wallpaperStats.parse,1)
 const mixedStats=await inspect(parent.id);assert.equal(await m.db.entries.get(parent.id),undefined);assert.equal(await m.db.entries.get(nested.id),undefined);assert.equal(await m.db.assets.get('exclusive'),undefined)
 await verifyAsset('shared');await verifyAsset('wallpaper');await verifyAsset('orphan')
 // Stale selected-library pointer rejects without altering either committed
 // rows or asset bytes. No new async boundary in the optimized scan.
 const pointerKey='study.desktop.active-library.v1',priorPointer=localStorage.getItem(pointerKey)
 localStorage.setItem(pointerKey,'synthetic-other-selection')
 try{await assert.rejects(m.purge(failure.id),/active local library changed/)}finally{priorPointer===null?localStorage.removeItem(pointerKey):localStorage.setItem(pointerKey,priorPointer)}
 assert.deepEqual(await m.db.entries.get(failure.id),failure);await verifyAsset('rollback')
 const originalDelete=m.db.assets.bulkDelete
 m.db.assets.bulkDelete=()=>Promise.reject(Error('QA atomic transaction failure'))
 try{await assert.rejects(m.purge(failure.id),/QA atomic transaction failure/)}finally{m.db.assets.bulkDelete=originalDelete}
 assert.deepEqual(await m.db.entries.get(failure.id),failure);assert.deepEqual(m.get(failure.id),failure);await verifyAsset('rollback')
 await m.purge(failure.id);assert.equal(await m.db.assets.get('rollback'),undefined)
 assert.deepEqual(await m.db.entries.get(retained.id),retained)
 const remaining=await m.db.entries.orderBy('id').toArray()
 assert.deepEqual(remaining,[retained,...unrelated])
 assert.deepEqual((await m.db.assets.toCollection().primaryKeys()).sort(),assetIds.filter(id=>!['exclusive','rollback'].includes(id)).sort())
 for(const id of assetIds)if(!['exclusive','rollback'].includes(id))await verifyAsset(id)
 await m.restoreTrash(retained.id);assert.equal(m.get(retained.id).trash,undefined);assert.equal(m.get(retained.id).html,retained.html);await verifyAsset('shared')
 console.log('PASS mixed subtree scans survivors only as needed; exact asset IDs/bytes retained; Trash restoration and failed atomic purge safe',mixedStats)
 // Deterministic generated fixture variation: compare each actual delete
 // transaction's asset IDs with the original library-wide exact parser/set
 // difference oracle. No timing assertion and no persistent external test data.
 let state=0x78512ab
 const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state}
 const refs=html=>{if(!html.includes('data-asset'))return [];const t=document.createElement('template');t.innerHTML=html;return Array.from(t.content.querySelectorAll('figure[data-asset]'),f=>f.getAttribute('data-asset')).filter(Boolean)}
 for(let trial=0;trial<5;trial++){
  const stem='oracle-'+trial,ids=Array.from({length:5},(_,i)=>stem+'-asset-'+i)
  const randomRefs=()=>ids.filter(()=>next()>>>30!==0).map(id=>figure(id)+(next()>>>31?figure(id):'')).join('')
  const rootRow={id:stem+'-folder',parentId:'',type:'folder',name:stem+' folder',updated:1,order:1,trash:3}
  const goneRows=[row(stem+'-child-a',stem+' child A',randomRefs()+figure('wallpaper'),{parentId:rootRow.id}),row(stem+'-child-b',stem+' child B',randomRefs(),{parentId:rootRow.id})]
  const keepRows=[row(stem+'-live',stem+' live',randomRefs()),row(stem+'-trashed',stem+' separately trashed',randomRefs(),{trash:3})]
  for(const id of ids)await m.saveAsset({id,name:id+'.webp',blob:new Blob([bytes],{type:'image/webp'})})
  await m.put(rootRow,...goneRows,...keepRows)
  const subtree=m.tree([rootRow.id]),removed=new Set(subtree),retainedRefs=new Set([m.prefs.custom])
  for(const x of m.items.values())if(!removed.has(x.id))for(const id of refs(x.html||''))retainedRefs.add(id)
  const expectedDelete=new Set();for(const id of subtree)for(const asset of refs(m.get(id)?.html||''))if(!retainedRefs.has(asset))expectedDelete.add(asset)
  const underlying=m.db.assets.bulkDelete;let actual
  m.db.assets.bulkDelete=function(keys){actual=[...keys];return underlying.call(this,keys)}
  try{await m.purge(rootRow.id)}finally{m.db.assets.bulkDelete=underlying}
  assert.deepEqual(actual,[...expectedDelete]);for(const id of subtree)assert.equal(await m.db.entries.get(id),undefined)
  for(const x of keepRows)assert.deepEqual(await m.db.entries.get(x.id),x)
  for(const id of ids)if(expectedDelete.has(id))assert.equal(await m.db.assets.get(id),undefined);else await verifyAsset(id)
  await verifyAsset('wallpaper')
 }
 console.log('PASS five generated actual delete transactions exactly match original full-library asset set-difference oracle')

}finally{m?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}
