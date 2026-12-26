import {NOTES_BOOK_EXPORT_STYLE} from './notes-book-style'
/** User-triggered local document export. No remote resources, scripts or new
 * persistence; the saved note remains the input. */
import {CONCEPT_EXPORT_STYLE} from '../concepts/concept-collection-export'
import {type Entry,clean,db,link,title} from '../../storage/store'
import {rasterMime} from '../../shared/common'
import {tamilExportFontCss} from '../../shared/tamil-font'
import {exportSymbolFontCss,loadExportSymbolFaces} from '../../shared/export-symbol-font'
import {PNG_MARKER_SIZE,visiblePngMarker,visiblePngInk,preservesVisualImagePixels} from './png-render-validation'
import {LINKED_FLOWCHART_SELECTOR,savedFlowchart,renderLinkedFlowchart} from '../flowcharts/linked-flowchart'
import {diagramPalette} from '../flowcharts/diagram-theme'
import {showPaperTitle} from '../sticky/sticky-text'
import {stickyExportAppearance,STICKY_VISUAL_EXPORT_STYLE,visibleStickyCardInk} from '../../shared/sticky-visual-export'
import {FLOWCHART_VISUAL_EXPORT_STYLE} from '../flowcharts/flowchart-visual-export-style'
import {applyReadingNoteTheme,noteExportPaper,visibleReadingNoteInk,type ReadingNoteTheme} from './note-export-theme'
import {safePdfLinkUrl,MAX_PDF_LINKS_PER_PAGE,type VisualPdfLink} from '../../shared/pdf-note-links'
import {preflightLocalExportImages,assertDecodedExportImage} from './export-image-limits'
import {TERM_VISUAL_EXPORT_STYLE} from '../terms/term-visual-export-style'
const WIDTH=800,MAX_HEIGHT=12000,MAX_PIXELS=12_000_000,MAX_HTML=1_000_000,MAX_IMAGES=80,MAX_IMAGE_BYTES=12*1024*1024
export const VISUAL_EXPORT_STYLE=`
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#20232a}
article{display:flow-root;width:100%;padding:40px 48px;font:11pt/1.55 "Study Desktop Tamil","Study Export Math","Study Export Symbols",system-ui,-apple-system,"Segoe UI","Noto Sans Tamil",sans-serif;overflow-wrap:anywhere;background:#fff;color:#20232a}
article h1,article h2,article h3,article h4,article h5,article h6{font-weight:650;line-height:1.35;margin:1.15em 0 .42em;break-after:avoid;page-break-after:avoid}
article h1{font-size:18pt}article h2{font-size:15pt}article h3{font-size:12.5pt}article h4,article h5,article h6{font-size:11pt}
article>h1,.collection-export-heading>h1{font-size:23pt;line-height:1.2;letter-spacing:-.02em;font-weight:750;color:#182130;margin:0 0 6px}
.meta{font-size:9pt;color:#566375;border-bottom:1px solid #d6dde4;padding:0 0 12px;margin:0 0 20px;white-space:pre-wrap;break-after:avoid}
p{margin:.5em 0 .7em;white-space:pre-wrap;orphans:2;widows:2}
strong,b{font-weight:700}em,i{font-style:italic}
ul,ol{margin:.45em 0 .8em;padding-inline-start:1.6em}
ul ul,ol ol,ul ol,ol ul{margin:.3em 0}li{margin:.18em 0}li>p{margin:.12em 0}
ul[data-type="taskList"]{list-style:none;padding-inline-start:.25em}
ul[data-type="taskList"] li{display:flex;gap:.45em;align-items:baseline}
ul[data-type="taskList"] li>div{flex:1;min-width:0}
input[type=checkbox]{margin:0 5px 0 0;vertical-align:baseline;accent-color:#415b76}
label{display:inline}hr{border:0;border-top:1px solid #d5dce3;margin:1.2em 0}
code{font: .93em "Study Desktop Tamil","Study Export Math","Study Export Symbols",ui-monospace,monospace;background:#f2f4f6;border-radius:3px;padding:.08em .24em}
pre{background:#f5f6f8;border:1px solid #d5dce3;border-radius:5px;padding:11px 12px;margin:.8em 0;white-space:pre-wrap;overflow-wrap:anywhere;font:10pt/1.5 "Study Desktop Tamil","Study Export Math","Study Export Symbols",ui-monospace,monospace;tab-size:4;break-inside:auto}
pre code{font:inherit;background:none;padding:0}
blockquote{border-inline-start:3px solid #9caab5;background:#f8f9fb;padding:.3em .9em;margin:.8em 0;color:#415265}
table{border-collapse:collapse;max-width:100%;width:100%;table-layout:fixed;margin:.8em 0 1em;font-size:10.5pt}
th,td{border:1px solid #cbd4df;padding:7px 9px;text-align:start;vertical-align:top;overflow-wrap:anywhere}
th{background:#eef2f6;font-weight:650}td p,th p{margin:.18em 0}
a{color:#245888;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}
figure{margin:1em 0 1.2em;text-align:center;break-inside:avoid;max-width:100%}
figure img{max-width:100%;height:auto;vertical-align:top}
figcaption{font-size:9pt;color:#566375;line-height:1.4;margin:.45em 0 0;white-space:pre-wrap}
.file-label{font-size:10pt;border:1px solid #d5dce3;padding:9px 11px;border-radius:5px;color:#435365;white-space:pre-wrap}
.linked-paper{border:1px solid #ded3a7;border-inline-start:4px solid #c3a24b;background:#fffbec;padding:12px 14px;margin:10px 0 12px;border-radius:5px;break-inside:avoid}
.linked-paper h3{margin:0 0 .4em;font-size:12pt;color:#685324}
.linked-paper>div>:last-child{margin-bottom:0}
.collection-export-heading{margin-bottom:18px}
.collection-export-row{display:flow-root;min-width:0;padding-bottom:12px;border-bottom:1px solid #d6dde4;margin-bottom:14px}
.collection-export-row:last-child{border-bottom:0;margin-bottom:0;padding-bottom:0}
.collection-export-row>h3{font-size:15pt;margin:0 0 9px;color:#25354a}
.collection-export-group{font-size:11pt;color:#506b83;margin:0 0 6px}
.collection-export-row>section{min-width:0}
.collection-export-row .meta{margin:0 0 8px}
.collection-export-row img{max-width:100%;height:auto}
.collection-export-row>img{display:block;margin:.8em auto;break-inside:avoid}
.collection-export-field{white-space:pre-wrap;margin:.35em 0;break-inside:avoid}
.collection-export-row pre{break-inside:auto}
/* Sticky-only visual export: just the authored body in compact paper boxes.
   Ordinary Notes/other collection articles keep their existing styles. */
article.sticky-export{padding:12px;background:#fff;color:#302e20}
article.sticky-export>.sticky-export-card{display:flow-root;min-width:0;padding:14px 18px;margin:0 0 12px;border:1px solid #68532340;border-radius:8px;background:#fff3aa;color:#302e20;overflow-wrap:anywhere}
article.sticky-export>.sticky-export-card:last-child{margin-bottom:0;border-width:1px;border-style:solid}
.sticky-export-card>:first-child{margin-top:0}
.sticky-export-card>:last-child{margin-bottom:0}
.sticky-export-card figure{break-inside:avoid}

/* Only Notes reading exports inherit the selected app theme. The isolated
   document uses opaque paper tokens, not app chrome, wallpaper or metadata. */
article.note-export-themed{background:var(--note-paper);color:var(--note-ink);font-size:12pt;line-height:1.72;padding:40px 48px}
article.note-export-themed>h1,article.note-export-themed .note-export-entry>h1{font-size:25pt;line-height:1.24;letter-spacing:-.025em;color:var(--note-ink);font-weight:750;margin:0 0 12px}
article.note-export-themed .note-export-topic{display:inline-block;background:var(--note-soft);color:var(--note-ink);font-size:10pt;font-weight:550;line-height:1.4;padding:4px 10px;border-radius:999px;margin:0 0 15px;white-space:pre-wrap;overflow-wrap:anywhere}
article.note-export-themed .note-export-entry{display:flow-root;border-bottom:1px solid var(--note-line);padding:0 0 25px;margin:0 0 26px}
article.note-export-themed .note-export-entry:last-child{border:0;margin:0;padding:0}
article.note-export-themed :is(h1,h2,h3,h4,h5,h6){color:var(--note-ink)}
article.note-export-themed .note-export-body>p{margin:0 0 .9em}
article.note-export-themed .note-export-body>:first-child{margin-top:0}
article.note-export-themed a{color:var(--note-link);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}
article.note-export-themed :is(code,pre,blockquote,th,.linked-paper){background:var(--note-soft);color:var(--note-ink)}
article.note-export-themed pre code{background:none}
article.note-export-themed :is(pre,td,th,hr,.file-label,.linked-paper){border-color:var(--note-line)}
article.note-export-themed :is(blockquote,.linked-paper){border-inline-start-color:var(--note-accent)}
article.note-export-themed figcaption{color:var(--note-muted)}
article.note-export-themed .linked-paper :is(h1,h2,h3,h4,h5,h6){color:inherit}
article.note-export-themed .linked-paper a{color:#1458a9}
article.note-export-themed .linked-paper :is(code,pre,blockquote,th){background:#ffffff99;color:inherit;border-color:#68532340}
article.note-export-themed .linked-paper pre code{background:none}
article.note-export-themed .linked-paper figcaption{color:#514b3b}
article.note-export-themed input[type=checkbox]{accent-color:var(--note-accent)}

@media print{
 @page{margin:15mm}
 article{padding:0;width:auto}
 article.sticky-export{padding:0}
 article.note-export-themed{padding:0}
 article.sticky-export>.sticky-export-card{break-inside:auto;box-decoration-break:clone}
 figure img,.collection-export-row>img{max-height:222mm;object-fit:contain}
 pre{break-inside:auto}
 tr{break-inside:avoid}
 thead{display:table-header-group}
 .linked-paper{break-inside:auto}
 body{print-color-adjust:exact;-webkit-print-color-adjust:exact}
}
`+TERM_VISUAL_EXPORT_STYLE+NOTES_BOOK_EXPORT_STYLE+STICKY_VISUAL_EXPORT_STYLE+FLOWCHART_VISUAL_EXPORT_STYLE+`
article.workspace-visual-export{padding:0;background:var(--note-paper);color:var(--note-ink)}
.workspace-visual-export>article{margin:0 0 12px;min-width:0;box-sizing:border-box}
.workspace-visual-file-heading{grid-column:1/-1;display:flow-root;margin:0 0 12px;padding:12px 14px;border:1px solid var(--note-line);border-radius:12px;background:var(--note-soft);color:var(--note-ink);break-after:avoid;overflow-wrap:anywhere}
.workspace-visual-export>.workspace-visual-file-heading{margin:12px 24px 0}
article .workspace-visual-file-heading h2{margin:0 0 3px;font-size:14pt;line-height:1.3;color:inherit}
article .workspace-visual-file-heading p{margin:0;font-size:10.5pt;color:inherit}
`
const CSS_PROPS=['color','background-color','font-size','font-weight','font-style','text-decoration','text-align','margin-left','font-family','white-space'] as const
const safeFile=(name:string,ext:string)=>(name.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_').slice(0,120)||'Note')+'.'+ext
function bounded<T>(p:Promise<T>,message:string,ms=15000){let alarm:ReturnType<typeof setTimeout>;return Promise.race([p,new Promise<never>((_,reject)=>{alarm=setTimeout(()=>reject(Error(message)),ms)})]).finally(()=>clearTimeout(alarm!))}
function dataUrl(blob:Blob){return bounded(new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('Unable to read an attachment.'));reader.readAsDataURL(blob)}),'Attachment read timed out.')}
function makeLabel(text:string){const p=document.createElement('div');p.className='file-label';p.textContent=text;return p}
export async function prepareNoteExport(entry:Entry,linked:readonly Entry[]=[],signal=new AbortController().signal,readingTheme?:ReadingNoteTheme){
 const html=entry.html??'';if(html.length+linked.reduce((size,x)=>size+(x.html?.length??0)+x.name.length,0)>MAX_HTML)throw Error('This note is too large for visual export. Export a workspace backup to keep all content.')
 const article=document.createElement('article'),heading=document.createElement('h1'),meta=document.createElement('p'),body=document.createElement('section')
 heading.textContent=title(entry)
 body.innerHTML=clean(html)
 if(readingTheme){
  applyReadingNoteTheme(article,readingTheme);body.className='note-export-body';article.append(heading)
  if(entry.label?.trim()){meta.className='note-export-topic';meta.textContent=entry.label;article.append(meta)}
  article.append(body)
 }else{
  meta.className='meta';const date=new Date(entry.updated);meta.textContent=[Number.isFinite(date.getTime())?date.toLocaleDateString():'Unknown date',entry.label??''].filter(Boolean).join('  ·  ')
  article.append(heading,meta,body)
 }
 const linkedCards:Array<{element:HTMLElement;colour?:string}>=[]
 if(linked.length){const h=document.createElement('h2');h.textContent='Sticky Notes';body.append(h);for(const sticky of linked){const paper=document.createElement('section'),label=document.createElement('h3'),content=document.createElement('div');paper.className='linked-paper';label.textContent=title(sticky);content.innerHTML=clean(sticky.html??'');if(!readingTheme||showPaperTitle(sticky))paper.append(label);paper.append(content);body.append(paper);linkedCards.push({element:paper,colour:sticky.color})}}
 // Whitelist inline presentation properties; never allow source-bearing CSS
 // values, arbitrary URLs, custom properties or document-position tricks.
 for(const element of body.querySelectorAll<HTMLElement>('*')){
  if(element.hasAttribute('style')){const declarations=CSS_PROPS.map(p=>[p,element.style.getPropertyValue(p)] as const);element.removeAttribute('style');for(const [p,v] of declarations)if(v&&!/[{};]|url\s*\(|expression\s*\(|@import/i.test(v))element.style.setProperty(p,v)}
  if(element.tagName==='A'){const href=link(element.getAttribute('href')??'');element.removeAttribute('href');if(href){if(readingTheme){const safe=safePdfLinkUrl(href);if(!safe)throw Error('A saved link exceeds visual export safety limits.');element.setAttribute('href',safe)}else{const u=document.createElement('span');u.textContent=' ('+href+')';element.append(u)}}}
  if(element.tagName==='INPUT'){if(element.getAttribute('type')!=='checkbox'){element.remove();continue}element.setAttribute('disabled','');element.removeAttribute('value')}
 }
 // Only trusted captured app palette styles are applied after authored CSS sanitization.
 if(readingTheme&&linkedCards.length){const appearance=stickyExportAppearance(linkedCards.map(x=>x.colour));for(const {element,colour} of linkedCards)Object.assign(element.style,appearance(colour))}
 let images=0,total=0,nonVisual=0
 // Only known raster types with matching bytes are inlined. Missing or
 // unreadable images have explicit placeholders; no fake complete PNG.
 for(const figure of body.querySelectorAll<HTMLElement>('figure[data-asset],figure[data-src],'+LINKED_FLOWCHART_SELECTOR)){
  signal.throwIfAborted()
  if(figure.matches(LINKED_FLOWCHART_SELECTOR)){
   const id=figure.getAttribute('data-flowchart')||'',row=savedFlowchart(id)
   let diagram
   if(row)try{diagram=await renderLinkedFlowchart(row.answer??'',signal,readingTheme?diagramPalette(readingTheme):undefined)}catch{signal.throwIfAborted()}
   if(row!==savedFlowchart(id))throw Error('A linked flowchart changed during export. Retry using the saved diagram.')
   if(row&&diagram){
    if(++images>MAX_IMAGES||(total+=new TextEncoder().encode(diagram.svg).length)>MAX_IMAGE_BYTES)throw Error('Too many or too-large images for visual export. Export a workspace backup instead.')
    const image=document.createElement('img');image.alt=title(row)+' diagram';image.dataset.exportSource='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(diagram.svg);image.style.width='100%';image.style.height='auto'
    const label=document.createElement('figcaption');label.textContent=readingTheme?title(row):'Linked flowchart: '+title(row);figure.replaceChildren(image,label);if(readingTheme&&entry.type==='note')figure.classList.add('note-export-diagram')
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
    const image=document.createElement('img');image.alt=caption||record.name;image.dataset.exportSource=await dataUrl(record.blob);image.style.width=Math.min(100,Math.max(15,Number(width)||90))+'%';if(width!==undefined&&Number.isFinite(Number(width))&&Number(width)>0)image.dataset.exportWidth='authored';figure.replaceChildren(image);figure.style.textAlign=align==='left'?'left':align==='right'?'right':'center'
    if(caption){const label=document.createElement('figcaption');label.textContent=caption;figure.append(label)}
   }else{nonVisual++;figure.replaceChildren(makeLabel((media==='image'?'Image unavailable: ':'Attachment: ')+(record?.name||name)))}
  }else if(src){nonVisual++;figure.replaceChildren(makeLabel((media||'Media')+': '+(link(src)||'Unavailable link')))}
  else{nonVisual++;figure.replaceChildren(makeLabel('Unsupported attachment'))}
  for(const attr of Array.from(figure.attributes))if(attr.name.startsWith('data-'))figure.removeAttribute(attr.name)
 }
 return {article,images,nonVisual,imageBytes:total}
}
function docHtml(article:HTMLElement,style:string){return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><style>'+style+'</style></head><body>'+article.outerHTML+'</body></html>'}
export async function mountFrame(article:HTMLElement,width=WIDTH,extraCss='',signal?:AbortSignal,stillCurrent=()=>true){
 const current=()=>{signal?.throwIfAborted();if(!stillCurrent())throw Error('Export cancelled or changed.')}
 current()
 // Preflight unique encoded headers before any iframe image loads; srcdoc
 // with image URLs would otherwise start decoding all images concurrently.
 const clone=article.cloneNode(true) as HTMLElement,images=Array.from(clone.querySelectorAll('img')),sources=images.map(img=>{if(img.hasAttribute('srcset'))throw Error('Unexpected export image source.');const src=img.dataset.exportSource??img.getAttribute('src');if(!src)throw Error('An export image is missing.');img.removeAttribute('src');img.removeAttribute('data-export-source');return src})
 const preflight=await preflightLocalExportImages(sources,current);current()
 const exportText=article.textContent??'', [fontCss,symbolCss]=await Promise.all([tamilExportFontCss(exportText),exportSymbolFontCss(exportText)]),style=fontCss+symbolCss+VISUAL_EXPORT_STYLE+CONCEPT_EXPORT_STYLE+extraCss;current()
 const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-same-origin allow-modals');frame.title='Local note export';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true')
 Object.assign(frame.style,{position:'fixed',left:'-10000px',top:'0',width:width+'px',height:'800px',border:'0',pointerEvents:'none'})
 try{
  await bounded(new Promise<void>((resolve,reject)=>{frame.onload=()=>resolve();frame.onerror=()=>reject(Error('Unable to open export document.'));frame.srcdoc=docHtml(clone,style);document.body.append(frame)}),'Export layout timed out.')
  current();const doc=frame.contentDocument;if(!doc||!frame.contentWindow)throw Error('This browser cannot prepare a local export.')
  const staged=Array.from(doc.images);if(staged.length!==sources.length)throw Error('Export image count changed.')
  // Strictly sequential decode avoids simultaneous huge decoded allocations.
  // The validated aggregate bound applies to unique images retained in DOM.
  for(const [i,img] of staged.entries()){
   current();img.src=sources[i];await bounded(img.decode(),'Image decoding timed out.');current()
   const expected=preflight.unique.get(sources[i]);if(!expected)throw Error('Image preflight missing.')
   assertDecodedExportImage(img,expected)
  }
  if(fontCss&&doc.fonts){
   const faces=await bounded(doc.fonts.load('400 16px "Study Desktop Tamil"','தமிழ்'),'Tamil export font timed out.',5000)
   if(!faces.length||faces.some(face=>face.status!=='loaded'))throw Error('Tamil export font could not load.')
  }
  if(doc.fonts){if(symbolCss)await bounded(loadExportSymbolFaces(doc.fonts,exportText),'Study symbol export font timed out.',5000);await bounded(doc.fonts.ready,'Export fonts timed out.',5000)}
  current()
  // All capture/print consumers see only the complete, validated document,
  // not the earlier iframe load with deliberately absent image URLs.
  frame.dispatchEvent(new Event('study-export-ready'))
  return {frame,style}
 }catch(error){frame.remove();throw error}
}
export async function printPreparedArticle(article:HTMLElement,stillCurrent=()=>true){
 const {frame}=await mountFrame(article,WIDTH,'',undefined,stillCurrent)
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
/** Alternate DOM renderer for engines that do not support SVG
 * foreignObject. Only the already isolated, sanitized, self-contained article
 * is passed in. A fallback must prove visible heading and local image pixels. */
function hasHeadingInk(data:Uint8ClampedArray,article:HTMLElement){
 if(article.classList.contains('sticky-export')&&!article.querySelector('.sticky-export-header'))return visibleStickyCardInk(data,article)
 return article.classList.contains('note-export-themed')?visibleReadingNoteInk(data,noteExportPaper(article),article.style.getPropertyValue('--note-ink')):visiblePngInk(data)
}
function verifyVisualImagePixels(article:HTMLElement,result:HTMLCanvasElement,offsetY=0,scale=1){
 // Compare downsampled opaque source pixels to the rendered image region.
 // This catches primary or fallback renderers silently dropping local photos
 // or diagrams, while allowing ordinary rasterization/readback differences.
  const originalBounds=article.getBoundingClientRect(),images=Array.from(article.querySelectorAll('img')),height=result.height/scale-offsetY
  if(!images.length)return
  const reference=document.createElement('canvas'),rendered=document.createElement('canvas'),sourceRaster=document.createElement('canvas')
  const rg=reference.getContext('2d'),gg=rendered.getContext('2d'),sg=sourceRaster.getContext('2d');if(!rg||!gg||!sg)throw Error('Cannot verify local image pixels.')
  try{for(const img of images){
   const b=img.getBoundingClientRect(),x=b.left-originalBounds.left,y=b.top-originalBounds.top,w=b.width,h=b.height
   if(w<1||h<1||x<-.25||y<-.25||x+w>WIDTH+.25||y+h>height+.25)throw Error('Visual PNG could clip a local image.')
   const sw=Math.min(256,Math.max(16,Math.ceil(w))),sh=Math.min(256,Math.max(16,Math.ceil(h)))
   reference.width=rendered.width=sw;reference.height=rendered.height=sh
   if(img.src.startsWith('data:image/svg+xml')){
    // SVG antialiasing depends on raster density. Sample its source at the
    // same output density before reducing both reference and result, rather
    // than comparing a direct thumbnail against a Retina raster. Keep the
    // temporary proof canvas bounded; the existing pixel gates are unchanged.
    const proofScale=Math.min(scale,Math.sqrt(4_000_000/(w*h)));let rw=Math.max(1,Math.ceil(w*proofScale)),rh=Math.max(1,Math.ceil(h*proofScale))
    if(rw*rh>4_000_000){rw=Math.max(1,Math.floor(w*proofScale));rh=Math.max(1,Math.floor(h*proofScale))}
    sourceRaster.width=rw;sourceRaster.height=rh;sg.drawImage(img,0,0,rw,rh);rg.drawImage(sourceRaster,0,0,sw,sh)
   }else rg.drawImage(img,0,0,sw,sh)
   gg.drawImage(result,x*scale,(y+offsetY)*scale,w*scale,h*scale,0,0,sw,sh)
   const a=rg.getImageData(0,0,sw,sh).data,bits=gg.getImageData(0,0,sw,sh).data
   if(!preservesVisualImagePixels(a,bits,sw,sh))throw Error('Visual PNG did not preserve a local image or diagram.')
  }}finally{reference.width=reference.height=rendered.width=rendered.height=sourceRaster.width=sourceRaster.height=0}
}
async function renderRichArticleFallback(article:HTMLElement,height:number,scale:number,stillCurrent:()=>boolean){
 const doc=article.ownerDocument,images=Array.from(article.querySelectorAll('img'))
 if(images.some(img=>!img.src.startsWith('data:')||!img.complete||!img.naturalWidth))throw Error('A local image is not available for PNG export.')
 const {default:html2canvas}=await import('html2canvas')
 if(!stillCurrent())return null
 const fontCss=doc.fonts&&Array.from(doc.fonts).some(face=>face.family.includes('Study Desktop Tamil'))
 // The fallback library's default canvas belongs to the app window, which
 // cannot see the isolated export FontFaceSet. Create the canvas in the
 // already validated export document; no global font registration.
 const localCanvas=doc.createElement('canvas');localCanvas.width=WIDTH*scale;localCanvas.height=height*scale
 const task=html2canvas(article,{
  canvas:localCanvas,foreignObjectRendering:false,backgroundColor:noteExportPaper(article),scale,width:WIDTH,height,x:0,y:0,
  windowWidth:WIDTH,windowHeight:doc.defaultView?.innerHeight??800,scrollX:0,scrollY:0,
  logging:false,allowTaint:false,useCORS:false,imageTimeout:15000,removeContainer:true,
  onclone:async(clone,clonedArticle)=>{
   const clonedImages=Array.from(clonedArticle.querySelectorAll('img'))
   if(clonedImages.length!==images.length||clonedImages.some((img,i)=>img.src!==images[i].src))throw Error('PNG clone lost a local image.')
   await Promise.all(clonedImages.map(img=>img.decode()))
   if(fontCss&&clone.fonts){
    const fonts=await clone.fonts.load('400 16px "Study Desktop Tamil"','தமிழ்')
    if(!fonts.length||fonts.some(face=>face.status!=='loaded'))throw Error('Tamil font unavailable in PNG renderer.')
   }
   if(clone.fonts){await loadExportSymbolFaces(clone.fonts,clonedArticle.textContent??'');await clone.fonts.ready}
   if(Math.abs(clonedArticle.getBoundingClientRect().height-article.getBoundingClientRect().height)>2)throw Error('PNG clone layout changed.')
  }
 })
 let result:HTMLCanvasElement|undefined
 try{result=await bounded(task,'Alternate rich PNG rendering timed out.',30000)}
 catch(error){void task.then(late=>{late.width=late.height=0},()=>{localCanvas.width=localCanvas.height=0});throw error}
 try{
  if(!stillCurrent()){result.width=result.height=0;return null}
  if(result.width!==WIDTH*scale||result.height!==height*scale)throw Error('Alternate PNG dimensions changed.')
  const context=result.getContext('2d');if(!context||!hasHeadingInk(context.getImageData(0,0,WIDTH*scale,Math.min(height,220)*scale).data,article))throw Error('Alternate PNG has no visible document heading.')
  verifyVisualImagePixels(article,result,0,scale)
  return result
 }catch(error){result.width=result.height=0;throw error}
}
/** Read the exact mounted page's link fragments, not approximate character
 * widths. Wrapped links get one annotation per line; safe URLs only. */
function measuredPdfLinks(article:HTMLElement,height:number):VisualPdfLink[]{
 const box=article.getBoundingClientRect(),links:VisualPdfLink[]=[]
 for(const anchor of article.querySelectorAll<HTMLAnchorElement>('a[href]')){
  const uri=safePdfLinkUrl(anchor.getAttribute('href')??'');if(!uri)throw Error('A saved link cannot be exported safely.')
  let fragments=0
  for(const r of Array.from(anchor.getClientRects())){
   if(r.width<=0||r.height<=0)continue
   const x=r.left-box.left,y=r.top-box.top,right=r.right-box.left,bottom=r.bottom-box.top
   if(x<-.5||y<-.5||right>WIDTH+.5||bottom>height+.5)throw Error('A saved link extends outside the safe PDF page.')
   const left=Math.max(0,x),top=Math.max(0,y),width=Math.min(WIDTH,right)-left,h=Math.min(height,bottom)-top
   if(width<=0||h<=0)continue
   if(links.length>=MAX_PDF_LINKS_PER_PAGE)throw Error('Too many links on one visual PDF page. Split the note.')
   links.push({uri,x:left,y:top,width,height:h});fragments++
  }
  if(!fragments&&anchor.textContent?.trim())throw Error('A saved link could not be laid out in the PDF.')
 }
 return links
}
export async function encodePreparedPng(preparedArticle:HTMLElement,stillCurrent=()=>true,capturePdfLinks?:(links:readonly VisualPdfLink[])=>void):Promise<Blob|null>{
 const {frame,style:css}=await mountFrame(preparedArticle,WIDTH,'',undefined,stillCurrent)
 let canvas:HTMLCanvasElement|undefined,cropped:HTMLCanvasElement|undefined
 try{
  const article=frame.contentDocument?.querySelector('article');if(!article)throw Error('Export content is unavailable.')
  const height=Math.ceil(article.getBoundingClientRect().height)+2
  if(height<1||height>MAX_HEIGHT||height*WIDTH>MAX_PIXELS)throw Error('This note is too long for a single PNG. Use Print / Save as PDF instead.')
  if(!stillCurrent())return null
  // Render at true 3x density whenever the full safe canvas fits. Longer
  // sheets use 2x/1x without cropping or exceeding the established pixel cap.
  const scale=Math.max(1,Math.min(3,Math.floor(Math.sqrt(MAX_PIXELS/(WIDTH*(height+PNG_MARKER_SIZE)))),Math.floor(MAX_HEIGHT/(height+PNG_MARKER_SIZE))))
  const pixelWidth=WIDTH*scale,pixelHeight=height*scale
  const pdfLinks=capturePdfLinks?measuredPdfLinks(article,height):undefined
  // Self-contained XHTML with exactly the measured CSS, font and local assets.
  // The sizable marker tolerates benign low-order readback noise but is fully
  // cropped away. A separate heading ink gate rejects blank or marker-only output.
  const root=document.createElement('div');root.setAttribute('xmlns','http://www.w3.org/1999/xhtml');root.style.cssText='width:'+WIDTH+'px;background:'+noteExportPaper(preparedArticle)+';'
  const style=document.createElement('style');style.textContent=css
  const marker=document.createElement('div');marker.style.cssText='display:block;height:'+PNG_MARKER_SIZE+'px;width:'+PNG_MARKER_SIZE+'px;background:rgb(17,137,211)'
  // Serialize the hydrated, validated frame clone. Detached inputs deliberately
  // have inert data-export-source attributes instead of src.
  root.append(style,marker,article.cloneNode(true))
  const serialized=new XMLSerializer().serializeToString(root),renderHeight=height+PNG_MARKER_SIZE
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+pixelWidth+'" height="'+(renderHeight*scale)+'" viewBox="0 0 '+WIDTH+' '+renderHeight+'"><foreignObject width="100%" height="100%">'+serialized+'</foreignObject></svg>'
  canvas=document.createElement('canvas');canvas.width=pixelWidth;canvas.height=renderHeight*scale;const ctx=canvas.getContext('2d');if(!ctx)throw Error('PNG export is unavailable in this browser.')
  const load=async(src:string)=>{
   const image=new Image()
   await bounded(new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('Unable to decode the self-contained rich PNG source.'));image.src=src}),'PNG rendering timed out.')
   return image
  }
  const render=async(src:string)=>{
   const image=await load(src);if(!stillCurrent())return false
   ctx.clearRect(0,0,pixelWidth,renderHeight*scale);ctx.drawImage(image,0,0)
   if(!visiblePngMarker(ctx.getImageData(0,0,PNG_MARKER_SIZE,PNG_MARKER_SIZE).data)||!hasHeadingInk(ctx.getImageData(0,PNG_MARKER_SIZE*scale,pixelWidth,Math.min(height,220)*scale).data,preparedArticle))throw Error('Rich document rendering could not be verified.')
   verifyVisualImagePixels(article as HTMLElement,canvas!,PNG_MARKER_SIZE,scale)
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
    if(!stillCurrent())return null
    canvas.width=canvas.height=0
    try{const fallback=await renderRichArticleFallback(article as HTMLElement,height,scale,stillCurrent);if(!fallback)return null;cropped=fallback}catch(fallbackError){
     if(fallbackError instanceof DOMException&&fallbackError.name==='SecurityError')throw fallbackError
     throw Error('This browser could not render and verify the complete rich PNG. No image was downloaded. Use Print / Save as PDF instead.')
    }
   }
  }
  if(!cropped){
   cropped=document.createElement('canvas');cropped.width=pixelWidth;cropped.height=pixelHeight;const target=cropped.getContext('2d');if(!target)throw Error('PNG export is unavailable in this browser.')
   target.fillStyle=noteExportPaper(preparedArticle);target.fillRect(0,0,pixelWidth,pixelHeight)
   target.drawImage(canvas,0,PNG_MARKER_SIZE*scale,pixelWidth,pixelHeight,0,0,pixelWidth,pixelHeight)
  }
  canvas.width=canvas.height=0
  const blob=await bounded(new Promise<Blob>((resolve,reject)=>cropped!.toBlob(value=>value?resolve(value):reject(Error('Unable to create PNG.')),'image/png')),'PNG encoding timed out.')
  if(!stillCurrent())return null
  if(pdfLinks)capturePdfLinks?.(pdfLinks)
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
export async function measurePreparedArticle(article:HTMLElement,blockSelector?:string){
 const {frame}=await mountFrame(article)
 try{const rendered=frame.contentDocument?.querySelector('article');if(!rendered)throw Error('Export layout unavailable.')
  const top=rendered.getBoundingClientRect().top
  return {height:Math.ceil(rendered.getBoundingClientRect().height)+2,blocks:Array.from(blockSelector?rendered.querySelectorAll(blockSelector):rendered.children,el=>({top:el.getBoundingClientRect().top-top,bottom:el.getBoundingClientRect().bottom-top}))}
 }finally{frame.remove()}
}
export const VISUAL_EXPORT_MAX_HEIGHT=Math.min(MAX_HEIGHT,Math.floor(MAX_PIXELS/WIDTH))
