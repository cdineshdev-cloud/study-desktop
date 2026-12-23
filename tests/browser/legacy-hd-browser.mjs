import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Native offline legacy-note Image choice and confirmed crop gate. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {seedLegacyNote} from './legacy-note-fixture.mjs'
import {legacyCommitted,assertLegacyUncommitted,saveLegacyDraft,cancelLegacyDraft} from './manual-legacy-save.mjs'
import {deflateSync} from 'node:zlib'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const profile=await mkdtemp(join(tmpdir(),'study-image-choice-browser-'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
let context;const errors=[],offOrigin=[]
const btn=(scope,label)=>scope.getByRole('button',{name:label,exact:true})
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
function png(w,h,pixels){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6;const raw=Buffer.alloc(h*(w*4+1));for(let y=0;y<h;y++)Buffer.from(pixels.subarray(y*w*4,(y+1)*w*4)).copy(raw,y*(w*4+1)+1);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])}
const pixels=Uint8Array.from([255,0,0,255,12,34,56,255,0,255,0,255,0,0,255,255]),small=png(2,2,pixels),crop=png(1,1,pixels.subarray(4,8))
let seed=0x1234567;const many=new Uint8Array(384*384*4);for(let i=0;i<many.length;i+=4){for(let k=0;k<3;k++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;many[i+k]=seed>>>24}many[i+3]=255}
const large=png(384,384,many)
const name='QA legacy HD native'
const ready=page=>page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
async function open(page){await btn(page,name+' — Note').press('Enter');const win=page.locator('.window.active:not([hidden])');await win.waitFor({state:'visible'});assert.equal(await win.getAttribute('aria-label'),name);return win}
async function snapshot(page){return page.evaluate(async()=>{
 const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),dbName=pointer?.active.name||'study-desktop'
 const db=await new Promise((r,j)=>{const q=indexedDB.open(dbName);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);q.onupgradeneeded=()=>{q.transaction.abort();j(Error('Unexpected DB creation'))}})
 try{const all=table=>new Promise((r,j)=>{const q=db.transaction(table,'readonly').objectStore(table).getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)})
 const entries=await all('entries'),assets=await all('assets')
 const exact=await Promise.all(assets.map(async a=>({id:a.id,name:a.name,mime:a.blob.type,size:a.blob.size,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')})))
 return {dbName,entries:entries.sort((a,b)=>a.id.localeCompare(b.id)),assets:exact.sort((a,b)=>a.id.localeCompare(b.id))}
 }finally{db.close()}
})}
async function verifyPixels(page,filename,source){return page.evaluate(async({filename,base64})=>{
 const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((r,j)=>{const q=indexedDB.open(pointer?.active.name||'study-desktop');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);q.onupgradeneeded=()=>{q.transaction.abort();j(Error('Unexpected DB creation'))}})
 try{const assets=await new Promise((r,j)=>{const q=db.transaction('assets','readonly').objectStore('assets').getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)})
 const asset=assets.find(a=>a.name===filename);if(!asset||asset.blob.type!=='image/webp')throw Error('Missing WebP')
 const [a,b]=await Promise.all([createImageBitmap(new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'})),createImageBitmap(asset.blob)])
 try{if(a.width!==b.width||a.height!==b.height)throw Error('Dimensions changed');const canvas=new OffscreenCanvas(a.width,a.height),ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(a,0,0);const ar=ctx.getImageData(0,0,a.width,a.height).data;ctx.clearRect(0,0,a.width,a.height);ctx.drawImage(b,0,0);const br=ctx.getImageData(0,0,a.width,a.height).data;return {equal:ar.every((v,i)=>v===br[i]),size:asset.blob.size,width:a.width,height:a.height}}
 finally{a.close();b.close()}
 }finally{db.close()}
},{filename,base64:source.toString('base64')})}
try{
 context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1280,height:800},serviceWorkers:'allow',acceptDownloads:true})
 await context.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}))
 context.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!==origin)offOrigin.push(u.href)})
 let page=context.pages()[0]||await context.newPage();const listen=p=>{p.setDefaultTimeout(60000);p.on('pageerror',e=>errors.push(e.message))};listen(page)
 await page.goto(url,{waitUntil:'domcontentloaded'});await ready(page);await seedLegacyNote(page,name);await ready(page);await context.setOffline(true)
 let win=await open(page);await win.locator('.editor.tiptap[contenteditable=true]').waitFor()
 const before=await legacyCommitted(win),dialog=()=>page.getByRole('dialog',{name:'Insert image',exact:true})
 const pick=async(name,bytes)=>{const f=page.waitForEvent('filechooser');await btn(win,'Insert image').click();await(await f).setFiles({name,mimeType:'image/png',buffer:bytes});await dialog().waitFor();assert.equal(await dialog().getByRole('switch',{name:'HD image'}).isChecked(),false);assert.equal(await dialog().getByRole('radio',{name:/Save in File/}).isChecked(),true);assert.equal(await dialog().getByRole('radio',{name:/Save to Cloud/}).isDisabled(),true)}
 const cropSelect=async()=>{await btn(dialog(),'Crop image').click();await dialog().locator('.image-crop-rect').waitFor();await dialog().getByRole('spinbutton',{name:'Left'}).fill('1');await dialog().getByRole('spinbutton',{name:'Height'}).fill('1')}
 const hd=async()=>{await dialog().getByRole('switch',{name:'HD image'}).check();await dialog().getByText('HD images may increase your backup file size.',{exact:false}).waitFor()}
 const stage=async filename=>{await btn(dialog(),'Save').click();await win.locator('img[alt="'+filename+'"]').waitFor({state:'visible'});await assertLegacyUncommitted(win,before)}
 await pick('cancel.png',small);await cropSelect();await btn(dialog(),'Confirm crop').click();await hd();await btn(dialog(),'Cancel').click();assert.deepEqual(await legacyCommitted(win),before)
 await pick('full.png',small);await cropSelect();await btn(dialog(),'Discard crop changes').click();await hd();await stage('full.png')
 await pick('crop.png',small);await cropSelect();await btn(dialog(),'Confirm crop').click();await hd();await stage('crop.png')
 await pick('large.png',large);await hd();await stage('large.png')
 await win.getByText('Recovery checkpoint kept locally. Save is still required.',{exact:true}).waitFor()
 // Simulate abrupt tab termination; the next offline tab restores only a draft.
 const saved=await snapshot(page),next=await context.newPage();await page.close({runBeforeUnload:false});page=next;listen(page);await page.goto(url,{waitUntil:'domcontentloaded'});await ready(page);const review=page.getByRole('dialog',{name:'Recovery drafts',exact:true});await review.waitFor({state:'visible'});await btn(review,'Review recovery '+name).click();await review.waitFor({state:'hidden'});win=page.locator('.window.active:not([hidden])');await win.waitFor({state:'visible'});assert.equal(await win.getAttribute('data-entry-id'),before.row.id)
 await btn(win,'Restore recovery draft').click();await win.locator('img[alt="large.png"]').waitFor();await assertLegacyUncommitted(win,before)
 const after=await saveLegacyDraft(win,before);assert.equal(after.assetIds.length,3);assert.equal((await snapshot(page)).assets.length,3)
 const full=await verifyPixels(page,'full.png',small),cut=await verifyPixels(page,'crop.png',crop),big=await verifyPixels(page,'large.png',large);assert.ok(full.equal&&cut.equal&&big.equal);assert.deepEqual([full.width,full.height,cut.width,cut.height,big.width,big.height],[2,2,1,1,384,384]);assert.ok(big.size>300000)
 await pick('cancel-after.png',small);await hd();await btn(dialog(),'Save').click();await win.locator('img[alt="cancel-after.png"]').waitFor();await cancelLegacyDraft(win,after);assert.equal(await win.locator('img[alt="cancel-after.png"]').count(),0)
 // Actual .dc round trip compares committed row metadata and full media SHA-256.
 const exportSnapshot=await snapshot(page)
 await btn(win,'Close window').click();await win.waitFor({state:'hidden'});await openDesktopActions(page);await page.getByRole('menuitem',{name:'Backup & Restore',exact:true}).click()
 let backup=page.locator('dialog[open]');const download=page.waitForEvent('download',{timeout:60000});await btn(backup,'Export Study Desktop backup').click();const file=await download;assert.match(file.suggestedFilename(),/\.dc$/);assert.equal(await file.failure(),null);const bytes=await readFile(await file.path());assert.equal(bytes.subarray(0,8).toString(),'SDESK01\n')
 await backup.getByText(/Temporary backup prepared\. Download offered/).waitFor()
 const picker=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await(await picker).setFiles({name:'legacy-hd.dc',mimeType:'application/octet-stream',buffer:bytes});await backup.getByText('Backup verified.',{exact:true}).waitFor()
 assert.deepEqual(await snapshot(page),exportSnapshot);const replace=btn(backup,'Replace with verified backup'),confirm=backup.getByRole('textbox',{name:'Confirm verified backup replacement',exact:true});assert.equal(await replace.isEnabled(),false);await confirm.fill('REPLACE');const nav=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});await replace.click();await nav;await ready(page)
 const restored=await snapshot(page);assert.notEqual(restored.dbName,exportSnapshot.dbName);assert.deepEqual(restored.entries,exportSnapshot.entries);assert.deepEqual(restored.assets,exportSnapshot.assets);assert.equal(saved.assets.length,0)
 assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[]);console.log('PASS native legacy HD offline crop, explicit save/cancel, recovery and exact .dc integrity',JSON.stringify({full,cut,big}))
}finally{try{if(context)await context.close()}finally{await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()});await rm(profile,{recursive:true,force:true})}}
