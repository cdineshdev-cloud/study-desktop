/**
 * Synthetic storage regression suite for Study Desktop V2.
 *
 * Run from checkout:
 *   node tests/storage.qa.mjs /absolute/path/to/qa-deps/node_modules
 * Test-only dependencies (installed outside checkout): jsdom, fake-indexeddb.
 * esbuild and application dependencies come from checkout's locked npm install.
 * No browser/user data or Site credentials are accessed.
 */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const qaDeps=process.argv[2]
if(!qaDeps)throw Error('Pass the absolute path of QA-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
console.log('Loading QA dependencies');const {JSDOM}=req('jsdom')
const fake=req('fake-indexeddb')
console.log('Preparing synthetic DOM');const dom=new JSDOM('<!DOCTYPE html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',virtualConsole:new (req('jsdom').VirtualConsole)()})
// Node-native Blob/File for fake IndexedDB structured clones.
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
set('CustomEvent',dom.window.CustomEvent);set('Event',dom.window.Event)
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
// Transparent deterministic Web Locks shim: no real cross-tab browser process tested.
const locks=new Set()
set('navigator',{locks:{request(name,opts,cb){
 if(locks.has(name))return Promise.resolve(cb(null))
 locks.add(name)
 return Promise.resolve(cb({name})).finally(()=>locks.delete(name))
}}})
class NodeFileReader {
 result=null
 async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}
}
set('FileReader',NodeFileReader)
const legacy={version:1,theme:'dark',view:'list',items:[
 {id:'legacy-sub',type:'subject',parent:null,name:'QA Networking',updated:1,slot:4},
 {id:'legacy-ch',type:'chapter',parent:'legacy-sub',name:'Chapter',updated:2},
 {id:'legacy-md',type:'module',parent:'legacy-ch',name:'Module',updated:3},
 {id:'legacy-con',type:'concept',parent:'legacy-md',name:'TCP',updated:4},
 {id:'legacy-note',type:'note',parent:'legacy-con',name:'தமிழ்',updated:5,html:'<h2>நினைவில் கொள்ள</h2><pre>one\n  two</pre><script>bad()</script><a href="javascript:alert(1)">bad</a>'},
 {id:'legacy-card',type:'card',parent:'legacy-con',name:'ACK',updated:6,answer:'Acknowledge',state:'known'},
 {id:'legacy-card2',type:'card',parent:'legacy-con',name:'SYN',updated:7,answer:'Synchronize',state:'again'},
]}
localStorage.setItem('study.desktop.1',JSON.stringify(legacy))
const bundleDir=await mkdtemp(join(tmpdir(),'study-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const bundled=join(bundleDir,'store.mjs')
let store
const results=[]
let failures=0
async function test(name,fn){
 console.log('RUN',name);const started=performance.now()
 try{await fn();results.push({name,status:'PASS',ms:+(performance.now()-started).toFixed(1)})}
 catch(e){failures++;results.push({name,status:'FAIL',ms:+(performance.now()-started).toFixed(1),error:e.stack||e.message})}
}
const wait=ms=>new Promise(res=>setTimeout(res,ms))
async function reject(fn){await assert.rejects(async()=>{await fn()})}
try{
 console.log('Bundling store');await build({entryPoints:[join(checkout,'src/storage/store.ts')],bundle:true,platform:'node',format:'esm',outfile:bundled,logLevel:'error'})
 console.log('Importing bundled store');store=await import(pathToFileURL(bundled).href)
 const {db,items,progress,get,kids,chain,path,tree,topIds,fresh,put,transfer,find,rate,purge,readBackup,makeBackup,clean,link}=store
 const getBackup=async()=>{const data=await makeBackup();return typeof data==='string'?JSON.parse(data):data}
 const toFile=x=>new File([JSON.stringify(x)],'fixture.json',{type:'application/json'})
 const trash=async(x,on=true)=>put({...get(x.id),trash:on?Date.now():undefined})
 const folder=fresh('folder','','QA Folder')
 const deep=fresh('folder',folder.id,'QA Deep')
 const note=fresh('note',deep.id,'QA Note')
 const deck=fresh('deck',deep.id,'QA Deck')
 const card=fresh('card',deck.id,'QA Card')
 const other=fresh('folder','','QA Dest')
 await test('V1 migrates atomically, original localStorage intact, old slot/theme/progress',async()=>{
  await store.init()
  assert.equal(localStorage.getItem('study.desktop.1'),JSON.stringify(legacy))
  assert.equal(items.size,8);assert.equal(await db.entries.count(),8)
  assert.equal(get('legacy-sub').slot,4);assert.equal(store.prefs.theme,'Dark');assert.equal(store.prefs.view,'list')
  const generatedDeck=kids('legacy-con').find(x=>x.type==='deck')
  assert.ok(generatedDeck)
  assert.equal(kids(generatedDeck.id).length,2)
  assert.equal(progress.get('legacy-card').level,'Remembered')
  assert.equal(progress.get('legacy-card2').level,'Difficult')
  assert.equal(progress.get('legacy-card2').wrong,true)
  assert.match(get('legacy-note').html,/தமிழ்|நினைவில்/)
  assert.ok(get('legacy-note').html.includes('one\n  two'))
  assert.doesNotMatch(get('legacy-note').html,/script|javascript:/i)
 })
 await test('No mandatory hierarchy; batched parent+child creation and path',async()=>{
  await put(folder,deep,note,deck,card,other)
  assert.deepEqual(chain(card.id).map(x=>x.id),[folder.id,deep.id,deck.id,card.id])
  assert.equal(path(card.id),'Desktop / QA Folder / QA Deep / QA Deck / QA Card')
  assert.equal(kids(deep.id).length,2);assert.equal(kids(deck.id).length,1)
  assert.equal((await db.entries.get(card.id)).parentId,deck.id)
  assert.deepEqual(topIds([folder.id,deep.id,folder.id]),[folder.id])
 })
 await test('Reject cycle, invalid parent, duplicate ID and type changes without mutation',async()=>{
  const before=await db.entries.count()
  await reject(()=>transfer([folder.id],deep.id))
  await reject(()=>put({...folder,parentId:deep.id}))
  await reject(()=>put({...note,parentId:deck.id}))
  await reject(()=>put({...card,parentId:folder.id}))
  await reject(()=>put(note,note))
  await reject(()=>put({...note,type:'folder'}))
  assert.equal(await db.entries.count(),before)
  assert.equal(get(folder.id).parentId,'')
 })
 await test('Independent queued patches preserve separate fields and desktop window state',async()=>{
  await Promise.all([store.patch(card.id,{answer:'field one'}),store.patch(card.id,{trick:'field two'})])
  await store.flushWrites()
  assert.equal(get(card.id).answer,'field one');assert.equal(get(card.id).trick,'field two')
  store.pos({id:'desktop',x:0,y:0,w:900,h:660,max:false});await store.flushWrites()
  assert.equal((await db.positions.get('desktop')).w,900)
 })
 await test('Safe links and sanitized rich HTML, code whitespace, useful formatting',async()=>{
  assert.equal(link('javascript:alert(1)'),'')
  assert.equal(link('data:text/html,foo'),'')
  assert.equal(link('https://example.test/'),'https://example.test/')
  const html=clean('<p onclick="x()" style="color:#123;background-image:url(https://example.test/x)">தமிழ் <strong>bold</strong></p><pre><code class="language-js">let x = &lt;2;\n  next()</code></pre><iframe src="https://example.test"></iframe><svg onload="x()"></svg><a href="javascript:alert(1)">bad</a><a href="https://example.test">good</a><table><tr><td>cell</td></tr></table><figure data-asset="qa-asset" data-media="image"></figure>')
  const t=document.createElement('template');t.innerHTML=html
  assert.equal(t.content.querySelector('p').getAttribute('onclick'),null)
  assert.doesNotMatch(html,/background-image|onload|iframe|javascript:/i)
  assert.equal(t.content.querySelector('strong').textContent,'bold')
  assert.equal(t.content.querySelector('pre').textContent,'let x = <2;\n  next()')
  assert.equal(t.content.querySelector('code').className,'language-js')
  assert.equal(t.content.querySelector('a[href]').rel,'noopener noreferrer')
  assert.equal(t.content.querySelector('td').textContent,'cell')
  assert.equal(t.content.querySelector('figure').dataset.asset,'qa-asset')
 })
 await test('Attachments and Tamil/code search across all card fields',async()=>{
  await store.saveAsset({id:'qa-asset',name:'QA fixture.bin',blob:new Blob([new Uint8Array([0,17,32,255])],{type:'application/octet-stream'})})
  await put({...note,html:'<p>தனிப்பட்டநினைவு &lt;token&gt;</p><figure data-asset="qa-asset" data-media="file"></figure>'},
   {...card,answer:'UniqueAnswerToken',trick:'தமிழ்நினைவுகுறிப்பு',html:'<p>uniqueextracontent</p><figure data-asset="qa-asset" data-media="file"></figure>'})
  assert.ok(find('தனிப்பட்டநினைவு').some(x=>x.id===note.id))
  assert.ok(find('<token>').some(x=>x.id===note.id))
  assert.ok(find('uniqueanswertoken').some(x=>x.id===card.id))
  assert.ok(find('தமிழ்நினைவுகுறிப்பு').some(x=>x.id===card.id))
  assert.ok(find('uniqueextracontent').some(x=>x.id===card.id))
  const asset=await db.assets.get('qa-asset')
  assert.deepEqual([...new Uint8Array(await asset.blob.arrayBuffer())],[0,17,32,255])
 })
 await test('Bounded search visibility and simple HTML fast path preserve exact durable results',async()=>{
  const parent=fresh('folder','','QA Search Memo Parent'),nested=fresh('folder',parent.id,'QA Search Memo Nested')
  const normal={...fresh('note',nested.id,'QA Search Memo Plain'),html:'<p>memoUniq Tamil தமிழ் plain</p>'},entity={...fresh('note',nested.id,'QA Search Memo Entity'),html:'<p>memoUniq &lt;entity&gt; &amp; தமிழ்</p><pre>line\r\nsecond</pre>'},outside={...fresh('note','','QA Search Memo Visible'),html:'<p>memoUniq visible</p>'}
  await put(parent,nested,normal,entity,outside)
  async function committed(q){let after=null,out=[];for(let i=0;i<1000;i++){const page=await store.searchCommittedPage(q,after,2,3);out.push(...page.rows.map(x=>x.id));if(!page.next)return out.sort();after=page.next}throw Error('Search continuation exceeded bound')}
  const all=[normal.id,entity.id,outside.id].sort();assert.deepEqual(find('memoUniq').map(x=>x.id).sort(),all);assert.deepEqual(await committed('memoUniq'),all)
  assert.deepEqual(await committed('<entity>'),[entity.id]);assert.ok(find('line\nsecond').some(x=>x.id===entity.id));assert.equal(find('memoUniq',1).length,1)
  await trash(entity);assert.deepEqual(await committed('memoUniq'),[normal.id,outside.id].sort())
  await trash(parent);assert.deepEqual(await committed('memoUniq'),[outside.id]);assert.deepEqual(find('memoUniq').map(x=>x.id),[outside.id])
  await trash(parent,false);await trash(entity,false);assert.deepEqual(await committed('memoUniq'),all)
  const first=await store.searchCommittedPage('memoUniq',null,1,3);assert.ok(first.next);await store.patch(normal.id,{name:'QA Search Memo Plain renamed'});await assert.rejects(store.searchCommittedPage('memoUniq',first.next,1,3),/continuation changed/)
  const controller=new AbortController();controller.abort();await assert.rejects(store.searchCommittedPage('memoUniq',null,2,3,controller.signal),/cancelled/)
  await trash(parent);await purge(parent.id);await trash(outside);await purge(outside.id)
 })
 await test('Atomic copy/move, duplicate IDs remapped and nested card remains intact',async()=>{
  const clone=await transfer([deep.id],other.id,true)
  assert.equal(clone.length,4);assert.ok(clone.every(x=>!([deep.id,deck.id,card.id,note.id].includes(x.id))))
  const copiedRoot=clone.find(x=>x.parentId===other.id)
  assert.ok(copiedRoot)
  assert.equal(tree([copiedRoot.id]).length,4)
  assert.equal(kids(copiedRoot.id).find(x=>x.type==='note').html,get(note.id).html)
  const moved=await transfer([deep.id],other.id)
  assert.equal(moved.length,1)
  assert.equal(get(deep.id).parentId,other.id)
  assert.equal(get(card.id).parentId,deck.id)
 })
 await test('Trash hides descendants/search; restore preserves descendants; purge only trashed',async()=>{
  await trash(deep)
  assert.equal(store.trashed(card.id),true)
  assert.deepEqual(kids(deck.id),[])
  assert.ok(!find('uniqueextracontent').some(x=>x.id===card.id))
  await trash(deep,false)
  assert.equal(store.trashed(card.id),false)
  assert.ok(find('uniqueextracontent').some(x=>x.id===card.id))
  await reject(()=>purge(deep.id))
  const removable=fresh('note',deep.id,'Disposable QA')
  await put(removable)
  await trash(removable)
  await purge(removable.id)
  assert.equal(get(removable.id),undefined)
  assert.equal(await db.entries.get(removable.id),undefined)
 })
 await test('Revision progress/history writes and deleted-card protection',async()=>{
  await rate(card.id,'Difficult',true)
  await rate(card.id,'Remembered')
  assert.equal(progress.get(card.id).level,'Remembered')
  assert.equal((await db.progress.get(card.id)).wrong,false)
  assert.equal(await db.history.where('card').equals(card.id).count(),2)
  await trash(card)
  await reject(()=>rate(card.id,'New'))
  await trash(card,false)
 })
 await test('Deep folder tree (120 levels) and 2,500-card collection; move + search',async()=>{
  const a=fresh('folder','','Large QA')
  const descendants=[a]
  let parent=a.id
  for(let i=0;i<120;i++){const item=fresh('folder',parent,'Depth '+i);descendants.push(item);parent=item.id}
  const bulkDeck=fresh('deck',parent,'Large Deck');descendants.push(bulkDeck)
  for(let i=0;i<2500;i++)descendants.push({...fresh('card',bulkDeck.id,'QA bulk '+i),answer:'IndexKey'+i,html:'<p>body '+i+'</p>'})
  const start=performance.now()
  await put(...descendants)
  const elapsed=performance.now()-start
  assert.equal(kids(bulkDeck.id).length,2500)
  assert.equal(chain(bulkDeck.id).length,122)
  assert.equal(tree([a.id]).length,2622)
  assert.ok(find('IndexKey2499').some(x=>x.parentId===bulkDeck.id))
  const moveStart=performance.now();await transfer([a.id],other.id)
  const elapsedMove=performance.now()-moveStart
  assert.equal(chain(bulkDeck.id).length,123)
  assert.ok(path(bulkDeck.id).startsWith('Desktop / QA Dest / Large QA'))
  const searchStart=performance.now();for(let i=0;i<100;i++)assert.ok(find('IndexKey2499').length)
  console.log('MEASUREMENTS',JSON.stringify({bulkPutMs:+elapsed.toFixed(1),moveMs:+elapsedMove.toFixed(1),hundredIndexedSearchMs:+(performance.now()-searchStart).toFixed(1)}))
 })
 await test('Attachment shared across copy survives purge; orphan attachment reclaimed',async()=>{
  const first=await db.assets.get('qa-asset');assert.ok(first)
  const uniqueId='qa-orphan'
  await store.saveAsset({id:uniqueId,name:'orphan',blob:new Blob(['temporary'])})
  const disposable={...fresh('note',deep.id,'QA orphan'),html:'<figure data-asset="'+uniqueId+'" data-media="file"></figure><figure data-asset="qa-asset" data-media="file"></figure>'}
  await put(disposable);await trash(disposable);await purge(disposable.id)
  assert.ok(await db.assets.get('qa-asset'))
  assert.equal(await db.assets.get(uniqueId),undefined)
 })
 let backup
 await test('Full backup validates exact attachment bytes, entries, prefs and history',async()=>{
  backup=await getBackup()
  assert.equal(backup.version,2);assert.equal(backup.positions.find(x=>x.id==='desktop').w,900)
  assert.equal(backup.entries.length,items.size)
  assert.equal(backup.assets.find(x=>x.id==='qa-asset').data,'ABEg/w==')
  assert.equal(backup.history.filter(x=>x.card===card.id).length,2)
  const result=await readBackup(toFile(backup));assert.equal(result.count,backup.entries.length)
 })
 await test('Malformed backup rejects cycles/missing parents/assets/duplicate IDs, no writes',async()=>{
  assert.ok(backup)
  const count=await db.entries.count()
  const mutate=fn=>{const b=structuredClone(backup);fn(b);return b}
  await reject(()=>readBackup(toFile(mutate(b=>b.entries.push(b.entries[0])))))
  await reject(()=>readBackup(toFile(mutate(b=>b.entries.find(x=>x.id===folder.id).parentId=folder.id))))
  await reject(()=>readBackup(toFile(mutate(b=>b.entries.find(x=>x.id===note.id).parentId='missing'))))
  await reject(()=>readBackup(toFile(mutate(b=>b.assets=[]))))
  await reject(()=>readBackup(toFile(mutate(b=>b.progress.push(b.progress[0])))))
  await reject(()=>readBackup(toFile(mutate(b=>b.history.push(b.history[0])))))
  await reject(()=>readBackup(toFile(null)))
  assert.equal(await db.entries.count(),count)
 })
 await test('Prior V1 JSON backup validation and V2 restore transaction equivalent',async()=>{
  const v1=await readBackup(toFile(legacy));assert.equal(v1.count,8)
  const count=await db.entries.count()
  const added=fresh('folder','','QA added post backup')
  await put(added)
  // jsdom navigation/reload is unimplemented. Verify actual Dexie tables after the restore transaction.
  const v2=await readBackup(toFile(backup))
  await v2.restore()
  assert.equal(await db.entries.count(),count)
  assert.equal(await db.entries.get(added.id),undefined)
  const a=await db.assets.get('qa-asset')
  assert.deepEqual([...new Uint8Array(await a.blob.arrayBuffer())],[0,17,32,255])
  assert.equal(await db.history.where('card').equals(card.id).count(),2)
  db.close();await db.open()
  assert.equal(await db.entries.count(),count)
 })
}finally{
 console.log(JSON.stringify({environment:'Node + jsdom + fake-indexeddb; synthetic origin, no real browser',results,passed:results.length-failures,failed:failures},null,2))
 store?.db.close();dom.window.close()
 await rm(bundleDir,{recursive:true,force:true})
 // Web Locks modeled as unresolved Promise; no live browser tab or real lock.
 if(failures)process.exitCode=1
}
