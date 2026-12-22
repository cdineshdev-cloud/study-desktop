/** Narrow actual IndexedDB-store filename and hierarchy regression; synthetic JSDOM/fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qa=process.argv[2];if(!qa)throw Error('Pass QA dependency directory')
const req=createRequire(join(resolve(qa),'..','package.json')),{JSDOM}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><body><div id="warning" hidden></div><div id="toast" hidden></div></body>',{url:'https://study-filename-test.invalid/'})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','localStorage','location','CustomEvent','Event'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
set('navigator',{locks:{request:(name,_opts,cb)=>Promise.resolve(cb({name}))}})
const temp=await mkdtemp(join(tmpdir(),'study-filename-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(temp,'store.mjs')
let s
const results=[]
async function test(name,fn){try{await fn();results.push({name,status:'PASS'});console.log('PASS '+name)}catch(e){results.push({name,status:'FAIL',error:e.message});console.log('FAIL '+name+' '+e.message)}}
try{
 await build({stdin:{contents:"export * from './src/storage/store';export{displayFileName,collectionInputName}from'./src/desktop/collection-routing'",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 s=await import(pathToFileURL(target).href);await s.init()
 const root=s.fresh('folder','','தமிழ் workspace'),nested=s.fresh('folder',root.id,'Nested'),destination=s.fresh('folder',root.id,'Destination')
 await s.put(root,nested,destination)
 await test('Unicode nested duplicate appends copy before extension, preserves exact child HTML and source identity',async()=>{
  const imported=s.fresh('notes',nested.id,'தமிழ்.notes'),child={...s.fresh('note',imported.id,'குறிப்பு'),html:'<p>தமிழ் exact</p>'}
  await s.put(imported,child);const duplicate=await s.transfer([imported.id],nested.id,true),copy=duplicate[0]
  assert.notEqual(copy.id,imported.id);assert.equal(s.get(imported.id).name,'தமிழ்.notes');assert.equal(s.get(child.id).html,child.html)
  const copiedChild=s.kids(copy.id)[0];assert.notEqual(copiedChild.id,child.id);assert.equal(copiedChild.html,child.html)
  assert.equal(s.displayFileName(copy),'தமிழ் copy.notes')
 })
 await test('Unicode canonical-equivalent destination collision appends numeric suffix before collection extension',async()=>{
  const imported=s.fresh('notes',nested.id,'Café.NOTES'),child={...s.fresh('note',imported.id,'Keep me'),html:'<p>unchanged</p>'},existing=s.fresh('notes',destination.id,'Cafe\u0301')
  await s.put(imported,child,existing);assert.equal(s.nameTaken('Café',destination.id,'','notes'),true)
  const [moved]=await s.transfer([imported.id],destination.id)
  assert.equal(moved.id,imported.id);assert.equal(moved.parentId,destination.id);assert.equal(s.get(child.id).parentId,moved.id);assert.equal(s.get(child.id).html,child.html)
  assert.equal(s.get(existing.id).name,existing.name);assert.equal(s.displayFileName(moved),'Café 2.notes')
 })
 await test('Trash keep-both suggestion and restore preserve child identity and append suffix before extension',async()=>{
  const imported=s.fresh('concepts',nested.id,'வலை.concept'),child={...s.fresh('concept',imported.id,'Concept'),trick:'exact'}
  await s.put(imported,child);await s.patch(imported.id,{trash:Date.now()});const existing=s.fresh('concepts',nested.id,'வலை');await s.put(existing)
  const trashed=s.get(imported.id);assert.equal(s.restoreNameTaken(trashed),true);const suggestion=s.restoreSuggestedName(trashed)
  const result=await s.restoreTrash(trashed.id,{name:suggestion})
  assert.equal(result.id,imported.id);assert.equal(result.trash,undefined);assert.equal(s.get(child.id).parentId,imported.id);assert.equal(s.get(child.id).trick,'exact');assert.equal(s.get(existing.id).name,existing.name)
  assert.equal(s.displayFileName(result),'வலை 2.concept')
 })
 await test('Conflict-free movement and restoration preserve existing raw suffixed name; cycle rejected',async()=>{
  const imported=s.fresh('deck',nested.id,'Legacy.TERMS');await s.put(imported)
  const [moved]=await s.transfer([imported.id],destination.id);assert.equal(moved.name,'Legacy.TERMS')
  await s.patch(moved.id,{trash:Date.now()});const result=await s.restoreTrash(moved.id);assert.equal(result.name,'Legacy.TERMS');assert.equal(result.id,moved.id)
  await assert.rejects(s.transfer([root.id],nested.id),/destination|selection/i);assert.equal(s.get(root.id).parentId,'')
 })
 await test('Finder input suffix and search normalize Unicode without conflating distinct file types',async()=>{
  assert.equal(s.collectionInputName('தமிழ்.NOTES','notes'),'தமிழ்');assert.equal(s.collectionInputName('தமிழ்.notes','folder'),'தமிழ்.notes')
  const note=s.fresh('notes',root.id,'Cafe\u0301');await s.put(note)
  assert.equal(s.nameTaken('Café',root.id,'','notes'),true);assert.equal(s.nameTaken('Café',root.id,'','deck'),false);assert.equal(s.nameTaken('Café.notes',root.id,'','folder'),true)
  assert.equal(s.match(note,'café.notes'),true);assert.equal(s.match(note,'.notes'),true)
  const spaced=s.fresh('notes',nested.id,' Spaced.notes  ');await s.put(spaced)
  assert.equal(s.displayFileName(spaced),'Spaced.notes');assert.equal(s.nameTaken('Spaced',nested.id,'','notes'),true)
  assert.equal(s.uniqueName('Spaced.notes',nested.id,'','notes'),'Spaced 2')
  const [moved]=await s.transfer([spaced.id],destination.id);assert.equal(moved.name,spaced.name)
  assert.equal(s.displayFileName(moved),'Spaced.notes');assert.equal(s.nameTaken('Spaced',destination.id,'','notes'),true)
 })
}finally{s?.db.close();dom.window.close();await rm(temp,{recursive:true,force:true});console.log(JSON.stringify({results},null,2));process.exit(results.length!==5||results.some(r=>r.status!=='PASS')?1:0)}
