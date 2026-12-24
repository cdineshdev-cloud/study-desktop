/** User-triggered local document export. No remote resources, scripts or new
 * persistence; the saved note remains the input. */
import {type Entry,clean,db,link,title} from '../../storage/store'
import {rasterMime} from '../../shared/common'
import {tamilExportFontCss} from '../../shared/tamil-font'
import {PNG_MARKER_SIZE,visiblePngMarker,visiblePngInk} from './png-render-validation'
import {LINKED_FLOWCHART_SELECTOR,savedFlowchart,renderLinkedFlowchart} from '../flowcharts/linked-flowchart'
const WIDTH=800,MAX_HEIGHT=12000,MAX_PIXELS=12_000_000,MAX_HTML=1_000_000,MAX_IMAGES=80,MAX_IMAGE_BYTES=12*1024*1024
export const VISUAL_EXPORT_STYLE=`
*{box-sizing:border-box}html,body{margin:0;padding:0;background:white;color:#17212b}
.collection-export-row{display:flow-root;padding-bottom:14px;border-bottom:1px solid #d6dde4;margin-bottom:14px}.collection-export-row h2{margin-top:0}.collection-export-group{font-size:18px;color:#344d64}.collection-export-row>section{min-width:0}.collection-export-row .meta{margin:0 0 8px}.collection-export-row img{max-width:100%;height:auto}.collection-export-field{white-space:pre-wrap;margin:.3em 0}.collection-export-row pre{break-inside:auto}.collection-export-heading{margin-bottom:16px}.collection-export-row h3{break-after:avoid}
article{display:flow-root;width:100%;padding:32px;font:16px/1.55 "Study Desktop Tamil",system-ui,-apple-system,"Segoe UI","Noto Sans Tamil",sans-serif;overflow-wrap:anywhere;background:#fff;color:#17212b}
h1{font-size:28px;margin:0 0 8px;line-height:1.3;font-weight:700}h2,h3,h4,h5,h6{line-height:1.3;margin:1em 0 .4em}
p{margin:.55em 0;white-space:pre-wrap}ul,ol{padding-inline-start:1.6em}li>p{margin:.15em 0}
.meta{font-size:12px;color:#566375;border-bottom:1px solid #d6dde4;padding:0 0 12px;margin:0 0 16px;white-space:pre-wrap}
pre{background:#f3f5f7;border-radius:5px;border:1px solid #d5dce3;padding:10px;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}
code{font-family:"Study Desktop Tamil",ui-monospace,monospace}pre{font-family:"Study Desktop Tamil",monospace}table{border-collapse:collapse;max-width:100%;width:100%;table-layout:fixed}th,td{border:1px solid #cad4dd;padding:6px;text-align:start;vertical-align:top;overflow-wrap:anywhere}th{background:#eef2f5}
blockquote{border-left:3px solid #9caab5;padding-left:12px;margin:.5em 0;color:#415265}
a{color:#205a9c;text-decoration:underline}figure{margin:12px 0;break-inside:avoid;max-width:100%}figure img{max-width:100%;height:auto;vertical-align:top}figcaption{font-size:13px;color:#415265;white-space:pre-wrap}
.file-label{font-size:13px;border:1px solid #d5dce3;padding:10px;border-radius:5px;color:#435365;white-space:pre-wrap}
.linked-paper{border:1px solid #d6b94f;background:#fff7cc;padding:10px;margin:8px 0;border-radius:6px;break-inside:avoid}.linked-paper h3{margin:0 0 5px;font-size:16px}
input[type=checkbox]{margin:0 6px 0 0}label{display:inline}hr{border:0;border-top:1px solid #d5dce3}
@media print{article{padding:0;width:auto}figure img{max-height:235mm;object-fit:contain}pre{break-inside:auto}tr{break-inside:avoid}@page{margin:14mm}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`
const CSS_PROPS=['color','background-color','font-size','font-weight','font-style','text-decoration','text-align','margin-left','font-family','white-space'] as const
const safeFile=(name:string,ext:string)=>(name.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_').slice(0,120)||'Note')+'.'+ext
function bounded<T>(p:Promise<T>,message:string,ms=15000){let alarm:ReturnType<typeof setTimeout>;return Promise.race([p,new Promise<never>((_,reject)=>{alarm=setTimeout(()=>reject(Error(message)),ms)})]).finally(()=>clearTimeout(alarm!))}
function dataUrl(blob:Blob){return bounded(new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Unable to read an attachment.'));reader.readAsDataURL(blob)}),'Attachment read timed out.')}
function makeLabel(text:string){const p=document.createElement('div');p.className='file-label';p.textContent=text;return p}
export async function prepareNoteExport(entry:Entry,linked:readonly Entry[]=[],signal=new AbortController().signal){
 const html=entry.html??'';if(html.length+linked.reduce((size,x)=>size+(x.html?.length??0)+x.name.length,0)>MAX_HTML)throw Error('This note is too large for visual export. Export a workspace backup to keep all content.')
 const article=document.createElement('article'),heading=document.createElement('h1'),meta=document.createElement('p'),body=document.createElement('section')
 heading.textContent=title(entry);meta.className='meta';const date=new Date(entry.updated);meta.textContent=[Number.isFinite(date.getTime())?date.toLocaleDateString():'Unknown date',entry.label??''].filter(Boolean).join('  ·  ')
 body.innerHTML=clean(html);article.append(heading,meta,body)
 if(linked.length){const h=document.createElement('h2');h.textContent='Sticky Notes';body.append(h);for(const sticky of linked){const paper=document.createElement('section'),label=document.createElement('h3'),content=document.createElement('div');paper.className='linked-paper';label.textContent=title(sticky);content.innerHTML=clean(sticky.html??'');paper.append(label,content);body.append(paper)}}
 // Whitelist inline presentation properties; never allow source-bearing CSS
 // values, arbitrary URLs, custom properties or document-position tricks.
 for(const element of body.querySelectorAll<HTMLElement>('*')){
  if(element.hasAttribute('style')){const declarations=CSS_PROPS.map(p=>[p,element.style.getPropertyValue(p)] as const);element.removeAttribute('style');for(const [p,v] of declarations)if(v&&!/[{};]|url\s*\(|expression\s*\(|@import/i.test(v))element.style.setProperty(p,v)}
  if(element.tagName==='A'){const href=link(element.getAttribute('href')??'');element.removeAttribute('href');if(href){const u=document.createElement('span');u.textContent=' ('+href+')';element.append(u)}}
  if(element.tagName==='INPUT'){if(element.getAttribute('type')!=='checkbox'){element.remove();continue}element.setAttribute('disabled','');element.removeAttribute('value')}
 }
 let images=0,total=0,nonVisual=0
 // Only known raster types with matching bytes are inlined. Missing or
 // unreadable images have explicit placeholders; no fake complete PNG.
 for(const figure of body.querySelectorAll<HTMLElement>('figure[data-asset],figure[data-src],'+LINKED_FLOWCHART_SELECTOR)){
  signal.throwIfAborted()
  if(figure.matches(LINKED_FLOWCHART_SELECTOR)){
   const id=figure.getAttribute('data-flowchart')||'',row=savedFlowchart(id)
   let diagram
   if(row)try{diagram=await renderLinkedFlowchart(row.answer??'',signal)}catch{signal.throwIfAborted()}
   if(row!==savedFlowchart(id))throw Error('A linked flowchart changed during export. Retry using the saved diagram.')
   if(row&&diagram){
    if(++images>MAX_IMAGES||(total+=new TextEncoder().encode(diagram.svg).length)>MAX_IMAGE_BYTES)throw Error('Too many or too-large images for visual export. Export a workspace backup instead.')
    const image=document.createElement('img');image.alt=title(row)+' diagram';image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(diagram.svg);image.style.width='100%';image.style.height='auto'
    const label=document.createElement('figcaption');label.textContent='Linked flowchart: '+title(row);figure.replaceChildren(image,label)
   }else{nonVisual++;figure.replaceChildren(makeLabel(row?'Linked flowchart preview unavailable: '+title(row):'Linked flowchart unavailable.'))}
   for(const attr of Array.from(figure.attributes))if(attr.name.startsWith('data-'))figure.removeAttribute(attr.name)
   continue
  }
  const {asset,media,src,caption,width,align}=figure.dataset
  const name=caption||'Attachment'
  if(asset){
   const record=await db.assets.get(asset)
   if(media==='image'&&record&&/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(record.blob.type)&&await rasterMime(record.blob)===record.blob.type){
    if(++images>MAX_IMAGES||(total+=record.blob.size)>MAX_IMAGE_BYTES)throw Error('Too many or too-large images for visual export. Export a workspace backup instead.')
    const image=document.createElement('img');image.alt=caption||record.name;image.src=await dataUrl(record.blob);image.style.width=Math.min(100,Math.max(15,Number(width)||90))+'%';figure.replaceChildren(image);figure.style.textAlign=align==='left'?'left':align==='right'?'right':'center'
    if(caption){const label=document.createElement('figcaption');label.textContent=caption;figure.append(label)}
   }else{nonVisual++;figure.replaceChildren(makeLabel((media==='image'?'Image unavailable: ':'Attachment: ')+(record?.name||name)))}
  }else if(src){nonVisual++;figure.replaceChildren(makeLabel((media||'Media')+': '+(link(src)||'Unavailable link')))}
  else{nonVisual++;figure.replaceChildren(makeLabel('Unsupported attachment'))}
  for(const attr of Array.from(figure.attributes))if(attr.name.startsWith('data-'))figure.removeAttribute(attr.name)
 }
 return {article,images,nonVisual,imageBytes:total}
}
function docHtml(article:HTMLElement,style:string){return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><style>'+style+'</style></head><body>'+article.outerHTML+'</body></html>'}
async function mountFrame(article:HTMLElement){
 const fontCss=await tamilExportFontCss(article.textContent??''),style=fontCss+VISUAL_EXPORT_STYLE
 const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-same-origin allow-modals');frame.title='Local note export';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true')
 Object.assign(frame.style,{position:'fixed',left:'-10000px',top:'0',width:WIDTH+'px',height:'800px',border:'0',pointerEvents:'none'})
 try{
  await bounded(new Promise<void>((resolve,reject)=>{frame.onload=()=>resolve();frame.onerror=()=>reject(Error('Unable to open export document.'));frame.srcdoc=docHtml(article,style);document.body.append(frame)}),'Export layout timed out.')
  const doc=frame.contentDocument;if(!doc||!frame.contentWindow)throw Error('This browser cannot prepare a local export.')
  await bounded(Promise.all(Array.from(doc.images,img=>img.decode().then(()=>{if(img.naturalWidth*img.naturalHeight>24_000_000)throw Error('An image is too large for visual export.')}))),'Image decoding timed out.')
  // Ensure the self-contained Tamil font actually loads before measuring or
  // printing. Never silently render missing-glyph squares if decoding fails.
  if(fontCss&&doc.fonts){
   const faces=await bounded(doc.fonts.load('400 16px "Study Desktop Tamil"','தமிழ்'),'Tamil export font timed out.',5000)
   if(!faces.length||faces.some(face=>face.status!=='loaded'))throw Error('Tamil export font could not load.')
  }
  if(doc.fonts)await bounded(doc.fonts.ready,'Export fonts timed out.',5000)
  return {frame,style}
 }catch(error){frame.remove();throw error}
}
export async function printPreparedArticle(article:HTMLElement,stillCurrent=()=>true){
 const {frame}=await mountFrame(article)
 if(!stillCurrent()){frame.remove();return null}
 const view=frame.contentWindow
 if(!view||typeof view.print!=='function'){frame.remove();throw Error('Printing is not available in this browser.')}
 // afterprint is not emitted reliably on mobile; long bounded cleanup avoids
 // removing the document while native print UI is still using it.
 let timer:ReturnType<typeof setTimeout>
 const cleanup=()=>{clearTimeout(timer);frame.remove()}
 view.addEventListener('afterprint',cleanup,{once:true});timer=setTimeout(cleanup,10*60*1000)
 try{view.focus();view.print()}catch(error){cleanup();throw error}
 return true
}
export async function printNotePdf(entry:Entry,stillCurrent=()=>true,linked:readonly Entry[]=[]){
 const prepared=await prepareNoteExport(entry,linked)
 return await printPreparedArticle(prepared.article,stillCurrent)?{nonVisual:prepared.nonVisual}:null
}
export async function encodePreparedPng(preparedArticle:HTMLElement,stillCurrent=()=>true):Promise<Blob|null>{
 const {frame,style:css}=await mountFrame(preparedArticle)
 let canvas:HTMLCanvasElement|undefined,cropped:HTMLCanvasElement|undefined
 try{
  const article=frame.contentDocument?.querySelector('article');if(!article)throw Error('Export content is unavailable.')
  const height=Math.ceil(article.getBoundingClientRect().height)+2
  if(height<1||height>MAX_HEIGHT||height*WIDTH>MAX_PIXELS)throw Error('This note is too long for a single PNG. Use Print / Save as PDF instead.')
  if(!stillCurrent())return null
  // Self-contained XHTML with exactly the measured CSS, font and local assets.
  // The sizable marker tolerates benign low-order readback noise but is fully
  // cropped away. A separate heading ink gate rejects blank or marker-only output.
  const root=document.createElement('div');root.setAttribute('xmlns','http://www.w3.org/1999/xhtml');root.style.cssText='width:'+WIDTH+'px;background:#fff;'
  const style=document.createElement('style');style.textContent=css
  const marker=document.createElement('div');marker.style.cssText='display:block;height:'+PNG_MARKER_SIZE+'px;width:'+PNG_MARKER_SIZE+'px;background:rgb(17,137,211)'
  root.append(style,marker,preparedArticle.cloneNode(true))
  const serialized=new XMLSerializer().serializeToString(root),renderHeight=height+PNG_MARKER_SIZE
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+WIDTH+'" height="'+renderHeight+'" viewBox="0 0 '+WIDTH+' '+renderHeight+'"><foreignObject width="100%" height="100%">'+serialized+'</foreignObject></svg>'
  canvas=document.createElement('canvas');canvas.width=WIDTH;canvas.height=renderHeight;const ctx=canvas.getContext('2d');if(!ctx)throw Error('PNG export is unavailable in this browser.')
  const load=async(src:string)=>{
   const image=new Image()
   await bounded(new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('Unable to decode the self-contained rich PNG source.'));image.src=src}),'PNG rendering timed out.')
   return image
  }
  const render=async(src:string)=>{
   const image=await load(src);if(!stillCurrent())return false
   ctx.clearRect(0,0,WIDTH,renderHeight);ctx.drawImage(image,0,0)
   if(!visiblePngMarker(ctx.getImageData(0,0,PNG_MARKER_SIZE,PNG_MARKER_SIZE).data)||!visiblePngInk(ctx.getImageData(0,PNG_MARKER_SIZE,WIDTH,Math.min(height,220)).data))throw Error('Rich document rendering could not be verified.')
   return true
  }
  try{
   if(!await render('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)))return null
  }catch(firstError){
   if(!stillCurrent())return null
   if(firstError instanceof DOMException&&firstError.name==='SecurityError')throw firstError
   // Retry the same complete UTF-8 SVG with base64 to avoid percent-encoded
   // URL decoding/length issues; no remote resources, reduced content or
   // bypass of browser security. Both paths must pass the same pixel gates.
   const alternate=await dataUrl(new Blob([svg],{type:'image/svg+xml'}))
   if(!stillCurrent())return null
   try{if(!await render(alternate))return null}catch(error){
    if(error instanceof DOMException&&error.name==='SecurityError')throw error
    throw Error('This browser could not render and verify the complete rich PNG. No image was downloaded. Use Print / Save as PDF instead.')
   }
  }
  cropped=document.createElement('canvas');cropped.width=WIDTH;cropped.height=height;const target=cropped.getContext('2d');if(!target)throw Error('PNG export is unavailable in this browser.')
  target.fillStyle='#fff';target.fillRect(0,0,WIDTH,height)
  target.drawImage(canvas,0,PNG_MARKER_SIZE,WIDTH,height,0,0,WIDTH,height)
  canvas.width=canvas.height=0
  const blob=await bounded(new Promise<Blob>((resolve,reject)=>cropped!.toBlob(value=>value?resolve(value):reject(Error('Unable to create PNG.')),'image/png')),'PNG encoding timed out.')
  if(!stillCurrent())return null
  return blob
 }catch(error){if(error instanceof DOMException&&error.name==='SecurityError')throw Error('This browser cannot safely export rich PNG. No image was downloaded. Use Print / Save as PDF instead.');throw error}
 finally{if(canvas)canvas.width=canvas.height=0;if(cropped)cropped.width=cropped.height=0;frame.remove()}
}

export async function downloadNotePng(entry:Entry,stillCurrent=()=>true,linked:readonly Entry[]=[]){
 const prepared=await prepareNoteExport(entry,linked),blob=await encodePreparedPng(prepared.article,stillCurrent)
 if(!blob||!stillCurrent())return null
 downloadVisualBlob(blob,safeFile(title(entry),'png'))
 return {nonVisual:prepared.nonVisual}
}
export function downloadVisualBlob(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}}
export async function measurePreparedArticle(article:HTMLElement){
 const {frame}=await mountFrame(article)
 try{const rendered=frame.contentDocument?.querySelector('article');if(!rendered)throw Error('Export layout unavailable.')
  const top=rendered.getBoundingClientRect().top
  return {height:Math.ceil(rendered.getBoundingClientRect().height)+2,blocks:Array.from(rendered.children,el=>({top:el.getBoundingClientRect().top-top,bottom:el.getBoundingClientRect().bottom-top}))}
 }finally{frame.remove()}
}
export const VISUAL_EXPORT_MAX_HEIGHT=Math.min(MAX_HEIGHT,Math.floor(MAX_PIXELS/WIDTH))
