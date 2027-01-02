import {rasterIdentity,exactStoredRaster} from '../storage/asset-dedup'
import {LINKED_FLOWCHART_SELECTOR,mountLinkedFlowchart} from '../features/flowcharts/linked-flowchart'
import {beginOperationProgress,subscribeOperationProgress,getOperationTasks,getServerOperationTasks} from './operation-progress'
import React,{useEffect,useState} from 'react'
import {type Entry,type Asset,uid,db,toast,link,clean,assertWrite,saveUploadedAsset,beginAttachmentIngestion} from '../storage/store'
import {copyImageRef} from '../desktop/clipboard'
import {optimizeUploadedRaster} from '../features/media/image-optimizer-client'
import {MAX_NEW_WEBP_BYTES,MAX_HD_WEBP_BYTES} from '../features/media/raster-inspect'
import {Star,X} from 'lucide-react'
import {createRoot} from 'react-dom/client'
/** Small, original vector artwork, shared by Finder, search results, Trash and Dock. */
export function Icon({x}:{x:Entry}){
 const visual=x.type==='notes'||x.type==='stickies'?'note':x.type==='concepts'?'concept':x.type==='flowcharts'?'flowchart':x.type
 const sticky=x.type==='stickies'||x.type==='note'&&x.label==='Study Desktop Sticky Note v1'
 const id='fi-'+React.useId().replace(/[^a-zA-Z0-9_-]/g,'')
 const grad=(name:string)=>'url(#'+id+'-'+name+')'
 const gradientId=(name:string)=>id+'-'+name
 return <span className={'fileicon '+visual} data-icon-kind={sticky?'sticky':visual} aria-hidden="true">
 {visual==='folder'?<>
  <svg className="folder fileicon-art" viewBox="0 0 96 82" focusable="false" style={Number.isFinite(Number(x.color))&&Number(x.color)?{filter:'hue-rotate('+Number(x.color)+'deg)'}:undefined}>
   <defs>
    <linearGradient id={gradientId('back')} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#66c6f4"/><stop offset="1" stopColor="#2384c3"/></linearGradient>
    <linearGradient id={gradientId('front')} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#83d9fa"/><stop offset=".38" stopColor="#57baf0"/><stop offset="1" stopColor="#288fda"/></linearGradient>
   </defs>
   {/* Original two-piece empty folder: a distinct integral tab and visible
       back flap, shallow front lip and a tactile, rounded blue front. */}
   <path data-folder-flap="" d="M5 19a7 7 0 0 1 7-7h23a7 7 0 0 1 5 2.3l5 6.7h38a8 8 0 0 1 8 8v37a8 8 0 0 1-8 8H13a8 8 0 0 1-8-8Z" fill={grad('back')} stroke="#237fba" strokeWidth=".85" strokeLinejoin="round"/>
   <path d="M13 20h22l7 7h40" fill="none" stroke="#a7e4ff" strokeOpacity=".8" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
   <path d="M7 28H89v12H7Z" fill="#268dc9" opacity=".52"/>
   <path data-folder-front="" d="M12 27h72a8 8 0 0 1 8 8v31a9 9 0 0 1-9 9H13a9 9 0 0 1-9-9V35a8 8 0 0 1 8-8Z" fill={grad('front')} stroke="#267fbe" strokeWidth=".8" strokeLinejoin="round"/>
   <path d="M5.5 35a7 7 0 0 1 7-7h71a7 7 0 0 1 7 7" fill="none" stroke="#d4f5ff" strokeOpacity=".8" strokeWidth="1.4"/>
   <path d="M15 74h66" fill="none" stroke="#146da9" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round"/>
  </svg>
  {!!x.symbol&&<b>{x.symbol}</b>}
 </>:sticky?<svg className="fileicon-art" viewBox="0 0 96 82" focusable="false"><path d="M19 8h58v43L56 75H19z" fill="#ffe589" stroke="#cfad48" strokeLinejoin="round"/><path d="M56 75V53h21" fill="#f4c65a" stroke="#cfad48" strokeLinejoin="round"/><path d="M29 24h37M29 34h33M29 44h25" stroke="#a67d24" strokeWidth="2.4" strokeLinecap="round"/></svg>:visual==='note'?
  <svg className="fileicon-art" viewBox="0 0 96 82" focusable="false">
   <defs><linearGradient id={gradientId('paper')} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#e9f2fc"/></linearGradient></defs>
   <path d="M24 5h32l17 17v49a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6V11a6 6 0 0 1 6-6Z" fill={grad('paper')} stroke="#aebdce"/>
   <path d="M56 5v12a5 5 0 0 0 5 5h12Z" fill="#d0e3f6" stroke="#b0c6dc" strokeLinejoin="round"/>
   <path d="M30 32h28M30 40h31M30 48h30M30 56h19" stroke="#80a4cb" strokeWidth="2.4" strokeLinecap="round"/>
   <path d="M30 25h16" stroke="#3d94e5" strokeWidth="3" strokeLinecap="round"/>
  </svg>:visual==='deck'?
  <svg className="fileicon-art" viewBox="0 0 96 82" focusable="false">
   <defs><linearGradient id={gradientId('deck')} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#f4f1f9"/></linearGradient></defs>
   {/* Vocabulary front/back index cards. The letterforms are drawn with
       original vector strokes: no tiny font-dependent or imported artwork. */}
   <rect x="24" y="8" width="63" height="46" rx="5" fill="#a9a0ce" stroke="#766aaf"/>
   <rect x="17" y="14" width="67" height="49" rx="5" fill="#ddd7f2" stroke="#a69bc9"/>
   <rect data-terms-front="" x="9" y="22" width="72" height="52" rx="5" fill={grad('deck')} stroke="#a69bbd"/>
   <path data-terms-letter="A" d="M20 53 29 32l9 21M23.5 45h11" fill="none" stroke="#50428f" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"/>
   <path data-terms-letter="a" d="M62 45c0-4.9-3.1-8-7.4-8s-7.5 3.8-7.5 8 3.2 8 7.5 8c4.1 0 7.4-3.3 7.4-8Zm0-8v16" fill="none" stroke="#50428f" strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round"/>
   <path d="M19 63h29M54 63h14" stroke="#9caacd" strokeWidth="2.2" strokeLinecap="round"/>
  </svg>:visual==='concept'?
  <svg className="fileicon-art" viewBox="0 0 96 82" focusable="false">
   <defs><linearGradient id={gradientId('concept')} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff8df"/><stop offset="1" stopColor="#ffdaa0"/></linearGradient></defs>
   <path d="M22 7h52a8 8 0 0 1 8 8v52a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8V15a8 8 0 0 1 8-8Z" fill={grad('concept')} stroke="#dfbf83"/>
   <path d="M48 20a14 14 0 0 1 9.6 24.2c-2.7 2.5-3.6 4-3.9 7H42.3c-.3-3-1.2-4.5-3.9-7A14 14 0 0 1 48 20Z" fill="#ffc348" stroke="#c38726" strokeWidth="1.6"/>
   <path d="M42.5 56h11M44.5 60h7" stroke="#ab792b" strokeWidth="2.2" strokeLinecap="round"/>
   <path d="M48 15v-3M25 34h-3M71 34h3M31 17l-2-2M65 17l2-2" stroke="#d3a04b" strokeWidth="2" strokeLinecap="round"/>
  </svg>:visual==='flowchart'?
  <svg className="fileicon-art" viewBox="0 0 96 82" focusable="false">
   <defs><linearGradient id={gradientId('flowchart')} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#e0efff"/></linearGradient></defs>
   <rect x="12" y="7" width="72" height="68" rx="9" fill={grad('flowchart')} stroke="#a4bddf"/>
   <path d="M48 28v11H32v9M48 39h16v9" fill="none" stroke="#557dab" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
   <rect x="35" y="17" width="26" height="12" rx="3" fill="#75b7f6" stroke="#458ed3"/>
   <rect x="19" y="48" width="26" height="14" rx="3" fill="#e0efff" stroke="#78a8dc"/>
   <rect x="51" y="48" width="26" height="14" rx="3" fill="#ded3fa" stroke="#ad98da"/>
  </svg>:visual==='tracker'?
  (()=>{
   let iconVal=x.symbol||''
   if(x.answer&&(!iconVal||iconVal==='webp')){
    try{const parsed=JSON.parse(x.answer);if(parsed?.meta?.icon)iconVal=String(parsed.meta.icon)}catch{/* ignore */}
   }
   if(/^data:image\/webp;base64,/.test(iconVal)){
    return <img className="fileicon-art tracker-fileicon-img" src={iconVal} alt="" draggable={false}/>
   }
   return <span className="fileicon-art tracker-fileicon-tile">
    <svg viewBox="0 0 96 82" focusable="false">
     <rect x="11" y="6" width="74" height="70" rx="18" fill="#0d1117" stroke="#30363d" strokeWidth="2"/>
     <g opacity=".65">
      <circle cx="29" cy="22" r="3" fill="#ffffff"/>
      <circle cx="42" cy="22" r="3" fill="#39d353"/>
      <circle cx="55" cy="22" r="3" fill="#ef233c"/>
      <circle cx="68" cy="22" r="3" fill="#39d353"/>
     </g>
    </svg>
    <span className="tracker-fileicon-glyph">{iconVal||'🔥'}</span>
   </span>
  })():
  <svg className="fileicon-art" viewBox="0 0 96 82" focusable="false">
   <defs><linearGradient id={gradientId('card')} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff"/><stop offset="1" stopColor="#e1f6f1"/></linearGradient></defs>
   <rect x="12" y="14" width="72" height="54" rx="8" fill={grad('card')} stroke="#9dc9c0"/>
   <path d="M24 30h30" stroke="#3fa898" strokeWidth="4" strokeLinecap="round"/>
   <path d="M24 47h47M24 55h34" stroke="#8abbb1" strokeWidth="2.5" strokeLinecap="round"/>
   <circle cx="70" cy="29" r="4" fill="#78c9ba"/>
  </svg>}
 {x.star&&<Star className="fav" fill="#ffbd25"/>}</span>
}
export function B({label,children,on,cls='',disabled=false}:{label:string,children:React.ReactNode,on?:React.MouseEventHandler<HTMLButtonElement>,cls?:string,disabled?:boolean}){return <button type="button" className={cls} onClick={on} title={label} aria-label={label} disabled={disabled}>{children}</button>}
/** Native dialogs occupy the browser top layer. Use the same real operation
 * store for their visible activity pill; never create another progress job. */
export function DialogOperationPill(){
 const tasks=React.useSyncExternalStore(subscribeOperationProgress,getOperationTasks,getServerOperationTasks)
 const [expanded,setExpanded]=useState(false)
 if(!tasks.length)return null
 const rows=tasks.length===1||expanded?tasks:tasks.slice(0,1)
 return <div className="dialog-operation-island" aria-label="Operation progress">
  {tasks.length>1&&<button type="button" className="dialog-task-toggle" aria-label={tasks.length+' active tasks'} aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{tasks.length}</button>}
  {rows.map(task=><div className="dialog-operation-task" role="status" key={task.id}>
   <span><strong>{task.kind==='import'?'Import':task.kind==='export'?'Export':task.kind==='save'?'Saving':task.kind==='prepare'?'Preparing':'Compress'}</strong><span className="dialog-operation-phase"> · {task.phase}{task.fileName?' · '+task.fileName:''}</span></span>
   <span className="dialog-operation-percent">{task.percent===null?'Working…':task.percent+'%'}</span>
   <progress aria-label={task.phase} max={100} value={task.percent===null?undefined:task.percent}/>
  </div>)}
 </div>
}
type Body=React.ReactNode|((close:()=>void)=>React.ReactNode)
export function modal(name:string,body:Body,submit?:string,action?:(data:FormData)=>unknown,danger=false,cls='',allowAccidentalClose?:()=>boolean,focusAfterSubmit?:HTMLElement){
 const el=document.createElement('dialog'),root=createRoot(el);el.className=cls;const operationDialog=['Backups & storage','Replace this desktop?','Appearance','Add linked sticky','Paste SVG wallpaper'].includes(name);if(operationDialog)el.dataset.operationDialog='';document.body.append(el);el.setAttribute('aria-label',name)
 const previous=document.activeElement instanceof HTMLElement?document.activeElement:null
 let closed=false,submitted=false
 const needsFocusRestore=(active:Element|null)=>!active||active===document.body||active===document.documentElement||el.contains(active)
 const restoreSubmitFocus=(active:Element|null,needsRestore=needsFocusRestore(active))=>{
  if(!submitted||!focusAfterSubmit?.isConnected||focusAfterSubmit.matches(':disabled'))return false
  const owner=focusAfterSubmit.closest('dialog[open]'),top=Array.from(document.querySelectorAll('dialog[open]')).at(-1)
  const activeWindow=!top&&focusAfterSubmit.closest('.window.active:not([hidden])')
  if(!((owner&&top===owner)||activeWindow)||!(needsRestore||active===previous||active===owner||active===activeWindow))return false
  focusAfterSubmit.focus({preventScroll:true});return true
 }
 const close=()=>{
  if(!el.open)return
  el.close()
  // The browser restores implicit focus synchronously; the close event is
  // queued. A successful destructive action can already have removed the
  // opener, so focus the designated survivor now, before the user presses
  // the next key. The later event remains an idempotent fallback and must
  // never steal deliberate focus acquired in the meantime.
  restoreSubmitFocus(document.activeElement)
 }
 function Form(){
  const [msg,error]=useState(''),[busy,set]=useState(false)
  const running=React.useRef(false)
  useEffect(()=>{el.showModal();el.querySelector<HTMLInputElement>('input:not([type=hidden]),textarea')?.focus()},[])
  useEffect(()=>{const cancel=(e:Event)=>{if(running.current||allowAccidentalClose&&!allowAccidentalClose())e.preventDefault()};el.addEventListener('cancel',cancel);return ()=>el.removeEventListener('cancel',cancel)},[])
  return <form onSubmit={async e=>{e.preventDefault();if(running.current||!submit)return;running.current=true;set(true);try{await action?.(new FormData(e.currentTarget));submitted=true;close()}catch(e){if(!closed){error((e as Error).message||'Unable to complete this action.');set(false)}running.current=false}}}>
  <div className={'row justify-between mb-3'+(operationDialog?' operation-dialog-header':'')}><h2>{name}</h2><B label="Close dialog" disabled={busy} on={()=>{if(!allowAccidentalClose||allowAccidentalClose())close()}}><X/></B>{operationDialog&&<DialogOperationPill/>}</div>
  {typeof body==='function'?body(close):body}<div role="alert" className="delete">{msg}</div>
  {submit&&<div className="actions"><B label="Cancel" disabled={busy} on={close}>Cancel</B><button disabled={busy} className={danger?'danger':'primary'}>{busy?'Working…':submit}</button></div>}</form>
 }
 el.onclose=()=>{
  closed=true
  // Native close dispatches asynchronously. Preserve a newer focus target
  // acquired by the user between closing the dialog and this event.
  const active=document.activeElement,needsRestore=needsFocusRestore(active)
  root.unmount();el.remove()
  // Keep the delayed event as a fallback for an opener that disappears
  // after native close, while preserving any newer deliberate focus.
  if(restoreSubmitFocus(active,needsRestore))return
  if(needsRestore&&previous?.isConnected)previous.focus({preventScroll:true})
 };root.render(<Form/>);return close
}
export function field(f:FormData,k:string){return String(f.get(k)||'').trim()}
export function pick(accept:string,cb:(f:File)=>unknown){
 const i=document.createElement('input');i.type='file';i.accept=accept;i.style.display='none';document.body.append(i)
 const dispose=()=>{i.remove();i.onchange=null;i.oncancel=null}
 i.onchange=()=>{const f=i.files?.[0];dispose();if(f)Promise.resolve().then(()=>cb(f)).catch(e=>toast((e as Error).message))}
 i.oncancel=dispose;i.click()
}
// Sniff a small prefix instead of trusting the browser-supplied filename/MIME.
// Never treat SVG, HTML or arbitrary attachments as inline active content.
export async function rasterMime(blob:Blob):Promise<string>{
 const bytes=new Uint8Array(await blob.slice(0,64).arrayBuffer()),ascii=(start:number,end:number)=>String.fromCharCode(...bytes.slice(start,end))
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))return 'image/png'
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg'
 if(bytes.length>=12&&ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP')return 'image/webp'
 if(bytes.length>=6&&['GIF87a','GIF89a'].includes(ascii(0,6)))return 'image/gif'
 if(bytes.length>=14&&ascii(0,2)==='BM')return 'image/bmp'
 if(bytes.length>=16&&ascii(4,8)==='ftyp'){
  const boxSize=new DataView(bytes.buffer).getUint32(0),brands=[ascii(8,12)]
  for(let i=16;i+4<=Math.min(boxSize,bytes.length);i+=4)brands.push(ascii(i,i+4))
  if(brands.some(b=>b==='avif'||b==='avis'))return 'image/avif'
 }
 return ''
}
export {MAX_NEW_WEBP_BYTES,MAX_HD_WEBP_BYTES}
export function assertNewWebpSize(bytes:number){
 if(bytes>MAX_NEW_WEBP_BYTES)throw Error('This image cannot be converted to WebP within 300 KB without risking readability. Crop or split the image and try again. Nothing was saved.')
}
export function assertHdWebpSize(bytes:number){
 if(bytes>MAX_HD_WEBP_BYTES)throw Error('This HD image cannot be converted to WebP within 600 KB without risking readability. Crop or split the image and try again. Nothing was saved.')
}
async function decodeRasterForCanvas(source:Blob):Promise<{width:number;height:number;draw:(ctx:CanvasRenderingContext2D,w:number,h:number)=>void;close:()=>void}>{
 if(typeof createImageBitmap==='function'){
  try{
   const bmp=await createImageBitmap(source)
   return {width:bmp.width,height:bmp.height,draw:(ctx,w,h)=>ctx.drawImage(bmp,0,0,w,h),close:()=>bmp.close()}
  }catch{}
 }
 const url=URL.createObjectURL(source)
 try{
  const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
   const el=new Image()
   el.decoding='async'
   el.onload=()=>resolve(el)
   el.onerror=()=>reject(Error('Invalid or damaged image.'))
   el.src=url
  })
  return {width:img.naturalWidth||img.width,height:img.naturalHeight||img.height,draw:(ctx,w,h)=>ctx.drawImage(img,0,0,w,h),close:()=>{}}
 }finally{URL.revokeObjectURL(url)}
}
async function canvasToWebpBlob(canvas:HTMLCanvasElement,q:number):Promise<Blob|null>{
 return new Promise(resolve=>{
  if(typeof canvas.toBlob!=='function'){resolve(null);return}
  canvas.toBlob(b=>resolve(b&&b.type==='image/webp'?b:null),'image/webp',q)
 })
}
async function convertAnyImageToWebpViaCanvas(source:Blob,quality:'compressed'|'hd'):Promise<Blob|null>{
 if(typeof document==='undefined')return null
 const maxBytes=quality==='hd'?MAX_HD_WEBP_BYTES:MAX_NEW_WEBP_BYTES
 const maxSide=quality==='hd'?2400:1600
 const decoded=await decodeRasterForCanvas(source)
 try{
  if(!decoded.width||!decoded.height)return null
  let scale=Math.min(1,maxSide/Math.max(decoded.width,decoded.height))
  let best:Blob|null=null
  const qualities=[0.9,0.82,0.74,0.64,0.54,0.44,0.34]
  for(let pass=0;pass<6;pass++){
   const w=Math.max(1,Math.round(decoded.width*scale)),h=Math.max(1,Math.round(decoded.height*scale))
   const canvas=document.createElement('canvas')
   canvas.width=w;canvas.height=h
   const ctx=canvas.getContext('2d')
   if(!ctx)return null
   ctx.imageSmoothingEnabled=true
   ctx.imageSmoothingQuality='high'
   decoded.draw(ctx,w,h)
   for(const q of qualities){
    const out=await canvasToWebpBlob(canvas,q)
    if(!out)return null
    if(!best||out.size<best.size)best=out
    if(out.size<=maxBytes)return out
   }
   scale*=0.8
  }
  return best
 }finally{decoded.close()}
}
async function prepareAttachmentBytes(f:File,_image=false,quality:'compressed'|'hd'='compressed'){
 if(!f.size)throw Error('This file is empty.')
 if(f.size>25*1024*1024)throw Error('Choose an image smaller than 25 MB for safe WebP conversion.')
 const mime=await rasterMime(f)
 if(!mime)throw Error('Choose a supported raster image: PNG, JPEG, WebP, GIF, BMP or AVIF. Nothing was saved.')
 const source=f.slice(0,f.size,mime)
 toast(quality==='hd'?'Converting HD image to WebP (max 600 KB)…':'Converting image to WebP (max 300 KB)…')
 const island=beginOperationProgress('compress',quality==='hd'?'Converting / checking HD WebP':'Converting / checking WebP',f.name)
 try{
  const result=await optimizeUploadedRaster(source,mime,quality)
  let blob:Blob
  let modeLabel:string
  if(result.kind==='keep'){
   if(result.reason==='animated')throw Error('Animated images are not supported. Choose a still image. Nothing was saved.')
   if(result.reason==='invalid')throw Error('Invalid or damaged image. Choose an intact image. Nothing was saved.')
   const fallback=await convertAnyImageToWebpViaCanvas(source,quality)
   if(!fallback)throw Error('Safe WebP conversion was unavailable. Try another supported image or browser. Nothing was saved.')
   blob=fallback
   modeLabel='Clean WebP (metadata stripped)'
  }else{
   blob=new Blob([result.bytes],{type:'image/webp'})
   modeLabel=mime==='image/webp'?'Verified existing WebP':result.mode==='photo'?'Compact WebP photo':result.mode==='paper'?'Compact WebP scan · paper texture adjusted':'Pixel-exact WebP'
  }
  if(await rasterMime(blob)!=='image/webp')throw Error('WebP conversion did not produce a valid image. Nothing was saved.')
  if(quality==='hd')assertHdWebpSize(blob.size)
  else assertNewWebpSize(blob.size)
  const saving=100*(1-blob.size/source.size)
  const message=modeLabel+(saving>0?' · '+saving.toFixed(1)+'% smaller':saving<0?' · '+(-saving).toFixed(1)+'% larger to preserve image':' · same size')
  return {blob,mime:'image/webp',message}
 }finally{island.end()}
}
/** In-memory only; caller owns staged lifetime and atomic collection Save. */
export async function prepareStagedAttachment(f:File,image=false,quality:'compressed'|'hd'='compressed'):Promise<Asset>{
 assertWrite()
 const {blob,message}=await prepareAttachmentBytes(f,image,quality)
 if(message)toast(message)
 return {id:uid(),name:f.name,blob}
}
 /** Preserve legacy name-scoped identity without committing files before Save. */
export async function prepareLegacyStagedAttachment(f:File,image:boolean,staged:ReadonlyMap<string,Asset>,quality:'compressed'|'hd'='compressed'):Promise<Asset>{
 assertWrite()
 const end=beginAttachmentIngestion()
 try{
 const {blob,mime,message}=await prepareAttachmentBytes(f,image,quality)
 const candidate=mime?await rasterIdentity(f.name,blob):null
 let id:string|undefined
 if(candidate){
  const local=staged.get(candidate),existing=await db.assets.get(candidate)
  if((!local||await exactStoredRaster(f.name,blob,local))&&(!existing||await exactStoredRaster(f.name,blob,existing)))id=candidate
 }
 if(!id){do{id=uid()}while(staged.has(id)||await db.assets.get(id))}
 // Legacy recovery has a 16 MiB total draft envelope. Bound staged HD
 // bytes to 12 MiB, leaving room for text and record metadata. Reject before
 // publishing a draft asset; compressed-only historical behavior is unchanged.
 const limit=12*1024*1024
 let stagedBytes=blob.size,hasHd=quality==='hd'||blob.size>MAX_NEW_WEBP_BYTES
 for(const a of staged.values())if(a.id!==id){stagedBytes+=a.blob.size;hasHd||=a.blob.size>MAX_NEW_WEBP_BYTES}
 if(hasHd&&stagedBytes>limit)throw Error('HD draft images exceed 12 MiB. Save current changes or select a smaller crop. Nothing was saved.')
 assertWrite();if(message)toast(message)
 return {id,name:f.name,blob}
 }finally{end()}
}
export async function storeFile(f:File,image=false){
 assertWrite()
 if(f.size===0)throw Error('This file is empty.')
 if(f.size>16*1024*1024)throw Error('Choose an image smaller than 16 MB for safe WebP conversion.')
 const end=beginAttachmentIngestion()
 try{
  const {blob,mime,message}=await prepareAttachmentBytes(f,image)
  // Legacy autosaving docs preserve the existing upload/asset path.
  const id=await saveUploadedAsset(f.name,blob,!!mime);if(message)toast(message);return id
 }finally{end()}
}
export function imageDownloadName(name:string,mime:string){
 const extensions:Record<string,string[]>={'image/webp':['webp'],'image/png':['png'],'image/jpeg':['jpg','jpeg'],'image/gif':['gif'],'image/avif':['avif'],'image/bmp':['bmp']}
 const allowed=extensions[mime];if(!allowed)return name
 const dot=name.lastIndexOf('.'),extension=dot>0?name.slice(dot+1).toLowerCase():''
 if(allowed.includes(extension))return name
 return (dot>0?name.slice(0,dot):name||'Image')+'.'+allowed[0]
}
export async function wallpaper(expectedId?:string){
 try{
  const id=(await db.preferences.get('prefs'))?.custom;if(!id||(expectedId!==undefined&&id!==expectedId))return ''
  const a=await db.assets.get(id);if(!a||!/^image\/(webp|png|jpeg|gif|avif|bmp)$/.test(a.blob.type)||await rasterMime(a.blob)!==a.blob.type)return ''
  // Preserve the saved preference/bytes for recovery but render the default
  // wallpaper when unsupported, missing or mismatched. Never inline SVG.
  if((await db.preferences.get('prefs'))?.custom!==id)return ''
  return URL.createObjectURL(a.blob)
 }catch{return ''}
}
export type MediaAttrs={asset?:string,media?:string,src?:string,width?:string,align?:string,caption?:string}
export const attrs=['asset','media','src','width','align','caption'] as const
export function preview(src:string,caption:string){
 modal('Image preview',close=><><img alt={caption||'Image preview'} src={src}/>{caption&&<p>{caption}</p>}<B label="Close preview" on={close}>Close</B></>,undefined,undefined,false,'bigimage')
}
function previewBlob(blob:Blob,caption:string){
 function Viewer(){const [src,setSrc]=useState('');useEffect(()=>{const u=URL.createObjectURL(blob);setSrc(u);return ()=>URL.revokeObjectURL(u)},[]);return src?<img src={src} alt={caption||'Image preview'}/>:null}
 modal('Image preview',close=><><Viewer/>{caption&&<p>{caption}</p>}<B label="Close preview" on={close}>Close</B></>,undefined,undefined,false,'bigimage')
}
// Browser lazy images without intrinsic dimensions can initially have a
// zero-height layout box. Keep native lazy loading for offscreen previews,
// and promote only actually intersecting, unread images to eager. One shared
// observer avoids a per-image observer cost and is cleaned on load/dispose.
let visiblePreviewImages:IntersectionObserver|undefined
function observeVisiblePreview(img:HTMLImageElement){
 if(typeof IntersectionObserver==='undefined')return ()=>{}
 visiblePreviewImages??=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
   const target=entry.target as HTMLImageElement
   visiblePreviewImages?.unobserve(target)
   if(target.isConnected&&!target.naturalWidth&&target.loading==='lazy')target.loading='eager'
  }
 })
 visiblePreviewImages.observe(img)
 return ()=>visiblePreviewImages?.unobserve(img)
}
export function mountMedia(el:HTMLElement,a:MediaAttrs,edit?:(data:MediaAttrs)=>void,remove?:()=>void,resolveAttachment?:(id:string)=>Promise<Asset|undefined>){
 let live=true,url='',observer:IntersectionObserver|undefined,stopPreview=()=>{}
 el.textContent='';el.className='embed';el.contentEditable='false'
 const button=(s:string,cb:()=>void,p:HTMLElement=el)=>{const b=document.createElement('button');b.type='button';b.textContent=s;b.onclick=e=>{e.stopPropagation();cb()};p.append(b);return b}
 const cap=a.caption||'',src=link(a.src||'')
 const bar=document.createElement('div');bar.className='row flex-wrap'
 if(a.asset){
  const ph=document.createElement('div');ph.textContent='Attachment';el.append(ph)
  const load=()=>{
   observer?.disconnect()
   let staged=false
   Promise.resolve(resolveAttachment?.(a.asset!)).then(obj=>{staged=!!obj;return obj??db.assets.get(a.asset!)}).then(async obj=>{
    if(!live)return
    if(!obj){ph.textContent='Attachment unavailable';return}
    // Older or imported assets may preserve a declared MIME that disagrees
    // with the original bytes. Never expose those as an inline image or preview.
    const inline=a.media==='image'&&/^image\/(webp|png|jpeg|gif|avif|bmp)$/.test(obj.blob.type)
      &&await rasterMime(obj.blob).catch(()=>'')===obj.blob.type
    if(!live)return // Node can be disposed while the asynchronous prefix read runs.
    ph.textContent=''
    if(inline){
     url=URL.createObjectURL(obj.blob)
     const img=document.createElement('img');img.alt=cap||obj.name;img.loading='lazy';img.decoding='async';img.style.width='100%'
     // Small nonzero placeholder until intrinsic dimensions are available.
     // Removing it on load preserves the natural aspect ratio of every image.
     img.style.minHeight='24px'
     const open=button('',()=>previewBlob(obj.blob,cap||obj.name),ph);open.setAttribute('aria-label','Preview '+(cap||obj.name));open.style.width=Math.min(100,Math.max(15,Number(a.width)||90))+'%';open.style.padding='0';open.append(img)
     ph.style.textAlign=a.align==='left'?'left':a.align==='right'?'right':'center'
     if(cap){const t=document.createElement('figcaption');t.textContent=cap;ph.append(t)}
     const dl=document.createElement('a');dl.href=url;dl.download=imageDownloadName(obj.name,obj.blob.type);dl.rel='noopener noreferrer';dl.textContent='Download image '+dl.download;ph.append(dl)
     if(!staged)button('Copy image',()=>{void copyImageRef(a.asset!,rasterMime).then(ok=>{if(ok)toast('Image copied to temporary Study Clipboard.')},e=>toast(e instanceof Error?e.message:'Image unavailable.'))},bar)
     img.onload=()=>{stopPreview();img.style.removeProperty('min-height')}
     img.onerror=()=>{stopPreview();open.remove();const status=document.createElement('span');status.textContent='Preview unavailable. Stored image is available to download.';ph.prepend(status)}
     // Install loading policy and listeners before assigning the blob URL.
     stopPreview=observeVisiblePreview(img);img.src=url
    }else{
     // Force download rather than open arbitrary active content with this origin.
     url=URL.createObjectURL(new Blob([obj.blob],{type:'application/octet-stream'}))
     const dl=document.createElement('a');dl.href=url;dl.download=obj.name;dl.rel='noopener noreferrer';dl.textContent='Download '+obj.name;ph.append(dl)
    }
   }).catch(()=>{if(live)ph.textContent='Attachment could not load.'})
  }
  // Editable node views should load immediately; read-only collapsed/offscreen cards are lazy.
  if(edit||typeof IntersectionObserver==='undefined')load()
  else{observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))load()},{rootMargin:'200px'});observer.observe(el)}
  if(edit&&a.media==='image')button('Image options',()=>modal('Image options',<>
   <label>Width (%)<input name="width" type="range" min="15" max="100" defaultValue={a.width||90}/></label>
   <label>Alignment<select name="align" defaultValue={a.align||'center'}><option>left</option><option>center</option><option>right</option></select></label>
   <label>Caption<input name="caption" defaultValue={cap}/></label></>,'Apply',f=>edit({...a,width:field(f,'width'),align:field(f,'align'),caption:field(f,'caption')})),bar)
 }else if(src.startsWith('https://')){
  if(a.media==='youtube'){
   const id=videoId(src)
   if(id){const play=button('Preview YouTube video',()=>{const v=document.createElement('iframe');v.src='https://www.youtube-nocookie.com/embed/'+id;v.allowFullscreen=true;v.title='Video preview';v.referrerPolicy='no-referrer';v.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');play.replaceWith(v)})}
  }else if(a.media==='audio'||a.media==='video'){
   const play=button('Load '+a.media,()=>{const player=document.createElement(a.media==='audio'?'audio':'video');player.controls=true;player.preload='none';player.src=src;play.replaceWith(player)})
  }
  const aTag=document.createElement('a');aTag.textContent='Open original';aTag.href=src;aTag.target='_blank';aTag.rel='noopener noreferrer';bar.append(aTag)
 }else if(!a.asset){el.textContent='Unsupported attachment or media link.'}
 if(remove)button('Remove',remove,bar);el.append(bar)
 return ()=>{live=false;observer?.disconnect();stopPreview();el.querySelectorAll('audio,video').forEach(p=>(p as HTMLMediaElement).pause());if(url)URL.revokeObjectURL(url)}
}
export function videoId(src:string){try{const u=new URL(src);if(!/^(www\.|m\.)?(youtu\.be|youtube\.com|youtube-nocookie\.com)$/.test(u.hostname))return '';const id=u.searchParams.get('v')||u.pathname.split('/').pop()||'';return /^[a-zA-Z0-9_-]{11}$/.test(id)?id:''}catch{return ''}}
export function Rich({html,resolveAttachment}:{html:string;resolveAttachment?:(id:string)=>Promise<Asset|undefined>}){
 const ref=React.useRef<HTMLDivElement>(null)
 useEffect(()=>{const root=ref.current!;root.innerHTML=clean(html)
 let alive=true
 const dispose=Array.from(root.querySelectorAll<HTMLElement>('figure[data-asset],figure[data-src]'),el=>mountMedia(el,{...el.dataset},undefined,undefined,resolveAttachment))
 dispose.push(...Array.from(root.querySelectorAll<HTMLElement>(LINKED_FLOWCHART_SELECTOR),el=>mountLinkedFlowchart(el,el.getAttribute('data-flowchart')||'')))
 if(root.querySelector('pre'))import('./editor/syntax').then(m=>{if(alive)root.querySelectorAll('pre').forEach(el=>{if((el.textContent?.length||0)<50000)m.paint(el)})}).catch(()=>{})
 return ()=>{alive=false;dispose.forEach(fn=>fn())}},[html,resolveAttachment])
 return <div className="rich" ref={ref}/>
}
