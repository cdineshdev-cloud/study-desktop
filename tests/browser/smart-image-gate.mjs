import {legacyCommitted,saveLegacyDraft} from './manual-legacy-save.mjs'
/** Optional cross-engine actual image upload proof. Synthetic PNG fixtures;
 * independent read-only IDB and canvas checks, no bypass of app write paths.
 * Pixel-exact smaller lossless WebP OR byte-exact original PNG are valid outcomes. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
function chunk(type,data){
 const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff
 for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0)
 return Buffer.concat([len,body,tail])
}
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10])
function metadataPNG(metadata=false){
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1,0);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=6
 return Buffer.concat([pngSignature,chunk('IHDR',hdr),...(metadata?[chunk('tEXt',Buffer.from('Description\0Preserve original metadata'))]:[]),chunk('IDAT',deflateSync(Buffer.from([0,20,110,180,255]))),chunk('IEND',Buffer.alloc(0))])
}
// Same independently generated metadata-free, opaque PNG pattern as sdesk-browser.mjs.
function smartPNG(){
 const w=512,h=384,hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6
 const rows=Buffer.alloc(h*(w*4+1))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*(w*4+1)+1+x*4;rows[p]=(x%3)*100;rows[p+1]=(y%5)*40;rows[p+2]=80;rows[p+3]=255}
 return Buffer.concat([pngSignature,chunk('IHDR',hdr),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))])
}
async function cacheGate(page){
 const paths=await page.evaluate(async()=>{const names=await caches.keys();return(await Promise.all(names.map(async n=>(await(await caches.open(n)).keys()).map(r=>new URL(r.url).pathname)))).flat()})
 for(const f of ['image-optimizer-worker.js','image-webp_enc.wasm','image-webp_enc_simd.wasm','image-webp_dec.wasm','image-squoosh_png_bg.wasm'])assert.ok(paths.some(p=>p.endsWith('/'+f)),'Missing cached offline codec '+f)
}
async function readProof(page,note,filename,source,pattern){
 const result=await page.evaluate(async({note,filename,base64,pattern})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=pointer?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  const all=table=>new Promise((resolve,reject)=>{const tx=db.transaction(table,'readonly'),r=tx.objectStore(table).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const sourceBytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),sourceBlob=new Blob([sourceBytes],{type:'image/png'})
  const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('')
  // Use normal HTML image and 2D canvas, not a Chromium-only OffscreenCanvas path.
  const raster=async blob=>{
   const url=URL.createObjectURL(blob),img=new Image()
   try{
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Browser cannot render stored raster'));img.src=url})
    const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
    const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas 2D unavailable')
    ctx.drawImage(img,0,0);return {width:canvas.width,height:canvas.height,data:ctx.getImageData(0,0,canvas.width,canvas.height).data}
   }finally{img.src='';URL.revokeObjectURL(url)}
  }
  try{
   const [entries,assets]=await Promise.all([all('entries'),all('assets')]),record=entries.find(e=>e.name===note&&e.type==='note')
   if(!record)throw Error('Note not saved')
   const matching=assets.filter(a=>a.name===filename);if(matching.length!==1)throw Error('Expected exactly one stored attachment: '+filename+', found '+matching.length)
   const asset=matching[0],bytes=new Uint8Array(await asset.blob.arrayBuffer()),doc=new DOMParser().parseFromString(record.html||'','text/html'),refs=[...doc.querySelectorAll('figure[data-asset]')].map(f=>f.getAttribute('data-asset'))
   const a=await raster(sourceBlob),b=await raster(asset.blob)
   let expectedPattern=true
   if(pattern)for(let y=0;y<a.height&&expectedPattern;y++)for(let x=0;x<a.width;x++){const i=(y*a.width+x)*4;if(a.data[i]!==x%3*100||a.data[i+1]!==y%5*40||a.data[i+2]!==80||a.data[i+3]!==255){expectedPattern=false;break}}
   return {id:asset.id,mime:asset.blob.type,bytes:bytes.length,digest:await hash(bytes),sourceDigest:await hash(sourceBytes),byteExact:bytes.length===sourceBytes.length&&bytes.every((v,i)=>v===sourceBytes[i]),pngSignature:bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v),riff:bytes.length>=16&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WEBP',vp8l:bytes.length>=16&&String.fromCharCode(...bytes.subarray(12,16))==='VP8L',width:b.width,height:b.height,pixelExact:a.width===b.width&&a.height===b.height&&a.data.length===b.data.length&&a.data.every((v,i)=>v===b.data[i]),expectedPattern,refs,text:doc.body.textContent}
  }finally{db.close()}
 },{note,filename,base64:source.toString('base64'),pattern})
 assert.equal(result.sourceDigest,sha(source),'source fixture hash changed')
 assert.equal(result.refs.filter(id=>id===result.id).length,1,'attachment reference missing or duplicated')
 assert.ok(result.pixelExact&&result.expectedPattern,'independent browser pixel equality/pattern check failed: '+JSON.stringify(result))
 assert.deepEqual([result.width,result.height],pattern?[512,384]:[1,1])
 return result
}
function assertDecision(proof,source,{filename,toasts}) {
 assert.equal(proof.mime,'image/webp','New uploads must be WebP')
 assert.ok(proof.riff&&proof.vp8l&&proof.bytes<=300000,'Actual bounded lossless WebP required')
 assert.ok(toasts.some(t=>/Pixel-exact WebP|Verified existing WebP/.test(t)),'missing truthful conversion message: '+JSON.stringify(toasts))
 return {decision:'mandatory-lossless-webp',download:filename.replace(/\.[^.]+$/,'.webp')}
}
// Lazy browser images may have a zero-height box before their intrinsic
// dimensions are decoded. Scroll the *existing figure/caption* first, like
// a user scrolling the document; never set loading=eager or replace its src.
async function previewDiagnostics(img){
 if(!await img.count())return {attached:false}
 return img.evaluate(el=>{
  const rect=node=>{const r=node.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}}
  const size=rect(el),css=getComputedStyle(el)
  let left=Math.max(0,size.left),right=Math.min(innerWidth,size.right),top=Math.max(0,size.top),bottom=Math.min(innerHeight,size.bottom)
  const ancestors=[]
  for(let p=el.parentElement;p;p=p.parentElement){
   const style=getComputedStyle(p),r=rect(p),clipX=style.overflowX!=='visible',clipY=style.overflowY!=='visible'
   if(clipX||clipY){ancestors.push({tag:p.tagName,className:String(p.className),overflowX:style.overflowX,overflowY:style.overflowY,scrollTop:p.scrollTop,scrollHeight:p.scrollHeight,clientHeight:p.clientHeight,rect:r});if(clipX){left=Math.max(left,r.left);right=Math.min(right,r.right)}if(clipY){top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom)}}
  }
  const intersection={width:Math.max(0,right-left),height:Math.max(0,bottom-top)}
  const hit=intersection.width>0&&intersection.height>0?document.elementFromPoint((left+right)/2,(top+bottom)/2):null
  return {attached:el.isConnected,loading:el.loading,complete:el.complete,naturalWidth:el.naturalWidth,naturalHeight:el.naturalHeight,srcScheme:el.currentSrc?.split(':')[0]||el.src?.split(':')[0],display:css.display,visibility:css.visibility,opacity:css.opacity,rect:size,figure:el.closest('figure')?rect(el.closest('figure')):null,viewport:{width:innerWidth,height:innerHeight},intersection,hitTag:hit?.tagName,hitClass:hit?.className||'',ancestors}
 }).catch(e=>({diagnosticError:String(e)}))
}
async function requireInlinePreview(win,filename,expected){
 const img=win.locator('img[alt='+JSON.stringify(filename)+']')
 try{
  await img.waitFor({state:'attached',timeout:60000})
  console.log('SMART_IMAGE_PREVIEW_BEFORE_SCROLL '+JSON.stringify({filename,...await previewDiagnostics(img)}))
  const figure=img.locator('xpath=ancestor::figure')
  const caption=figure.locator('figcaption')
  // Caption and container have layout independently of the undecoded img.
  if(await caption.count())await caption.scrollIntoViewIfNeeded({timeout:30000});else await figure.scrollIntoViewIfNeeded({timeout:30000})
  // Firefox may reject decode() before a lazy request has actually begun.
  // Wait for the real load/positive intrinsic dimensions after user scroll,
  // then decode; do not change loading or src from the test.
  await img.evaluate(el=>new Promise((resolve,reject)=>{
   let timer
   const done=(error)=>{clearTimeout(timer);el.removeEventListener('load',loaded);el.removeEventListener('error',failed);error?reject(error):resolve()}
   const loaded=()=>{if(el.complete&&el.naturalWidth>0&&el.naturalHeight>0)done()}
   const failed=()=>done(Error('Inline preview load error after figure scroll'))
   el.addEventListener('load',loaded);el.addEventListener('error',failed)
   timer=setTimeout(()=>done(Error('Inline lazy preview did not load after figure scroll')),30000)
   loaded() // handle already-loaded image, without treating pre-request complete as success
  }))
  await img.evaluate(async el=>{
   let timer
   try{
    await Promise.race([el.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Inline preview did not decode after load')),20000)})])
   }finally{clearTimeout(timer)}
  })
  await img.waitFor({state:'visible',timeout:30000})
  await img.scrollIntoViewIfNeeded({timeout:30000})
  const info=await previewDiagnostics(img)
  console.log('SMART_IMAGE_PREVIEW_AFTER_SCROLL '+JSON.stringify({filename,...info}))
  assert.deepEqual([info.naturalWidth,info.naturalHeight],[expected.width,expected.height],'inline preview natural dimensions differ from stored proof')
  assert.ok(info.complete&&info.rect?.width>0&&info.rect?.height>0&&info.intersection?.width>0&&info.intersection?.height>0&&info.visibility==='visible'&&Number(info.opacity)>0,'inline image is not actually visible after scrolling: '+JSON.stringify(info))
  return img
 }catch(e){
  console.log('SMART_IMAGE_PREVIEW_FAILURE '+JSON.stringify({filename,error:String(e),diagnostics:await previewDiagnostics(img),editorText:(await win.locator('.editor.tiptap').innerText().catch(()=>'' )).slice(0,1600)}))
  throw e
 }
}
async function upload(page,win,note,filename,declaredMime,source,pattern,allowWebp){
 // Capture short-lived user-visible messages rather than rely on sampling
 // an expired toast after a slow database read.
 await page.evaluate(()=>{
  const toast=document.getElementById('toast');if(!toast)throw Error('Missing upload feedback')
  window.__studyMatrixImageObserver?.disconnect();window.__studyMatrixImageToasts=[]
  const capture=()=>{const t=toast.textContent?.trim();if(!toast.hidden&&t&&!window.__studyMatrixImageToasts.includes(t))window.__studyMatrixImageToasts.push(t)}
  window.__studyMatrixImageObserver=new MutationObserver(capture);window.__studyMatrixImageObserver.observe(toast,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden']})
 })
 const beforeLegacy=await legacyCommitted(win)
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),win.getByRole('button',{name:'Insert image',exact:true}).click()])
 await picker.setFiles({name:filename,mimeType:declaredMime,buffer:source});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()
 // Await completion feedback first, then verify committed reference/bytes
 // before the DOM preview. A preview failure cannot hide data proof.
 await page.waitForFunction(()=>window.__studyMatrixImageToasts?.some(t=>/Pixel-exact WebP|Verified existing WebP/.test(t)),undefined,{timeout:60000})
 await win.locator('[data-attachment-busy]').waitFor({state:'detached',timeout:60000})
 await saveLegacyDraft(win,beforeLegacy)
 const toasts=await page.evaluate(()=>{window.__studyMatrixImageObserver?.disconnect();return window.__studyMatrixImageToasts})
 // Explicitly wait for the committed entry reference, not merely a prior
 // Saved-locally status frame. This is a read-only polling check; no app writes.
 await page.waitForFunction(async({note,filename})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=pointer?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{
   const getAll=table=>new Promise((resolve,reject)=>{const r=db.transaction(table,'readonly').objectStore(table).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const [entries,assets]=await Promise.all([getAll('entries'),getAll('assets')]),entry=entries.find(e=>e.type==='note'&&e.name===note),asset=assets.find(a=>a.name===filename)
   return !!entry&&!!asset&&[...new DOMParser().parseFromString(entry.html||'','text/html').querySelectorAll('figure[data-asset]')].some(f=>f.getAttribute('data-asset')===asset.id)
  }finally{db.close()}
 },{note,filename},{timeout:30000,polling:250})
 const proof=await readProof(page,note,filename,source,pattern)
 const decision=assertDecision(proof,source,{allowWebp,filename,toasts})
 console.log('SMART_IMAGE_COMMITTED '+JSON.stringify({filename,decision:decision.decision,toasts,proof}))
 await requireInlinePreview(win,filename,proof)
 assert.equal(await win.locator('a[download='+JSON.stringify(decision.download)+']').count(),1,'download extension conflicts with stored MIME')
 return {filename,sourceBytes:source.length,decision:decision.decision,toasts,proof}
}
async function choosePrevious(win,filename){
 const img=win.locator('img[alt='+JSON.stringify(filename)+']')
 await img.waitFor({state:'attached'})
 const caption=img.locator('xpath=ancestor::figure').locator('figcaption');await caption.scrollIntoViewIfNeeded();await caption.click()
 return img.locator('xpath=ancestor::figure').evaluate(el=>el.classList.contains('ProseMirror-selectednode'))
}
export async function runSmartImageUploads({page,win,note,engine,offlineText}){
 await cacheGate(page)
 const workers=[],watch=w=>workers.push(w.url())
 page.on('worker',watch)
 try{
  // Deliberate input MIME/extension mismatch: known PNG bytes with JPEG claim.
  // The stored MIME and downloadable extension must reflect bytes, not claim.
  const metadataName='matrix-meta-'+engine+'.jpg',smartName='matrix-smart-'+engine+'.png'
  const first=await upload(page,win,note,metadataName,'image/jpeg',metadataPNG(),false,false)
  const selected=await choosePrevious(win,metadataName)
  const second=await upload(page,win,note,smartName,'image/png',smartPNG(),true,true)
  assert.ok(second.proof.refs.includes(first.proof.id),'second upload lost first attachment reference')
  assert.equal(await win.locator('img[alt='+JSON.stringify(metadataName)+']').count(),1,'second upload replaced previous image')
  assert.ok((await win.locator('.editor.tiptap').innerText()).includes(offlineText.trim()),'second upload lost note text')
  assert.ok(second.proof.text.includes(offlineText.trim()),'stored note text lost')
  const report={engine,first,second,selectedPriorFigure:selected,workerObserved:workers.some(u=>u.endsWith('/image-optimizer-worker.js'))}
  console.log('SMART_IMAGE_NATURAL '+JSON.stringify(report));return report
 }finally{page.off('worker',watch)}
}
/** New page only, before importing app modules: reject only image optimizer
 * Worker construction; all other workers keep their native constructor. */
export async function installImageWorkerFailure(context){
 await context.addInitScript(()=>{
  const Native=window.Worker
  window.__studyMatrixImageWorkerAttempts=0;window.__studyMatrixNativeWorker=typeof Native==='function'
  if(typeof Native!=='function')return
  const wrapped=new Proxy(Native,{construct(target,args){
   const url=String(args[0]);if(/\/image-optimizer-worker\.js(?:\?|#|$)/.test(url)){window.__studyMatrixImageWorkerAttempts++;throw new DOMException('Simulated unavailable image codec worker','NotSupportedError')}
   return Reflect.construct(target,args,target)
  }})
  Object.defineProperty(window,'Worker',{value:wrapped,configurable:true,writable:true})
 })
}
export async function verifySmartImagesAndFallback({page,win,note,engine,offlineText,natural}){
 // Verify exact persisted asset IDs/digests from previous browser process,
 // independent of DOM previews. Then deliberately disable only image worker.
 for(const [saved,source,pattern] of [[natural.first,metadataPNG(),false],[natural.second,smartPNG(),true]]){
  const reread=await readProof(page,note,saved.filename,source,pattern)
  assert.equal(reread.id,saved.proof.id,'asset ID changed after offline cold restart')
  assert.equal(reread.digest,saved.proof.digest,'asset bytes changed after offline cold restart')
  assert.equal(reread.mime,saved.proof.mime,'asset MIME changed after offline cold restart')
  await requireInlinePreview(win,saved.filename,reread)
 }
 const selected=await choosePrevious(win,natural.second.filename)
 const forcedName='matrix-forced-'+engine+'.webp'
 const prior=await page.evaluate(async()=>{const p=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null');const d=await new Promise((r,j)=>{const q=indexedDB.open(p?.active.name||'study-desktop');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});try{return await new Promise((r,j)=>{const q=d.transaction('assets').objectStore('assets').count();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)})}finally{d.close()}})
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),win.getByRole('button',{name:'Insert image',exact:true}).click()])
 await picker.setFiles({name:forcedName,mimeType:'image/webp',buffer:smartPNG()});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()
 await page.locator('#toast').filter({hasText:'Nothing was saved'}).waitFor({state:'visible',timeout:60000})
 await win.locator('[data-attachment-busy]').waitFor({state:'detached',timeout:60000})
 const after=await page.evaluate(async()=>{const p=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null');const d=await new Promise((r,j)=>{const q=indexedDB.open(p?.active.name||'study-desktop');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});try{return await new Promise((r,j)=>{const q=d.transaction('assets').objectStore('assets').count();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)})}finally{d.close()}})
 assert.equal(after,prior,'Unconvertible upload must not write original fallback');assert.equal(await win.locator('img[alt='+JSON.stringify(forcedName)+']').count(),0)
 const instrumentation=await page.evaluate(()=>({nativeWorker:window.__studyMatrixNativeWorker,attempts:window.__studyMatrixImageWorkerAttempts}))
 if(instrumentation.nativeWorker)assert.ok(instrumentation.attempts>=1)
 const forced={decision:'conversion-unavailable-no-write'}
 console.log('SMART_IMAGE_FORCED '+JSON.stringify({engine,selectedPriorFigure:selected,forced,instrumentation}))
 return {forced,instrumentation}
}
