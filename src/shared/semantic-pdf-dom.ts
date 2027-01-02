/** Convert the existing sanitized, self-contained visual-export article into
 * measured A4 geometry. All authored document text stays PDF text; only
 * genuine image attachments are decoded as images. No screenshots, OCR,
 * HTML execution, external fetches or live user-data DOM. */
import {mountFrame} from '../features/notes/note-export'
import {safePdfLinkUrl} from './pdf-note-links'
import type {SemanticPdfCommand,SemanticPdfDocument,SemanticPdfPage} from './semantic-pdf-model'
import {compileSvgPdfCommands,rasterizeTrustedPdfDiagram} from './semantic-pdf-svg'
import {EXPORT_IMAGE_MAX_TOTAL_PIXELS} from '../features/notes/export-image-limits'
const WIDTH=793.7,HEIGHT=1122.5,TOP=40,BOTTOM=40
const MAX_PAGES=150,MAX_COMMANDS=100_000,MAX_TEXT=1_000_000,MAX_MEDIA=48*1024*1024,MAX_PIXELS=24_000_000
const PDF_CSS=`
article{width:100%;overflow-wrap:anywhere}
article.note-export-themed.term-export,article.sticky-export{padding:24px 28px}
article img:not([src^="data:image/svg+xml"]){max-height:520px;height:auto;object-fit:contain}
article img[src^="data:image/svg+xml"]{max-height:540px;height:auto;object-fit:contain}
article figure{break-inside:avoid}
`
type C=SemanticPdfCommand
type Box={x:number;y:number;width:number;height:number}
type Item={command:C;box:Box;paint?:boolean;group?:Node;cell?:HTMLElement;whole?:boolean;svg?:boolean}
type Interval={from:number;to:number}
const ensure=(signal:AbortSignal,valid:()=>boolean)=>{signal.throwIfAborted();if(!valid())throw Error('Export cancelled or changed. Nothing was exported.')}
const finite=(n:number)=>Number.isFinite(n)&&Math.abs(n)<100_000_000
const bottom=(b:Box)=>b.y+b.height
const okay=(b:Box)=>[b.x,b.y,b.width,b.height].every(finite)&&b.width>=0&&b.height>=0
function rgba(value:string){
 const hex=/^#([0-9a-f]{6})$/i.exec(value.trim());if(hex)return [...[0,2,4].map(i=>parseInt(hex[1].slice(i,i+2),16)),1]
 const m=/^rgba?\(\s*([\d.]+)[, ]+\s*([\d.]+)[, ]+\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i.exec(value.trim());if(!m)return
 const n=m.slice(1,4).map(Number),a=m[4]===undefined?1:Number(m[4]);if(n.every(x=>x>=0&&x<=255)&&a>=0&&a<=1)return [...n,a]
}
function color(value:string,background='#ffffff',fallback?:string){
 const c=rgba(value);if(!c||!c[3])return fallback
 const bg=rgba(background)??[255,255,255,1],a=c[3]
 return '#'+c.slice(0,3).map((x,i)=>Math.round(x*a+bg[i]*(1-a)).toString(16).padStart(2,'0')).join('')
}
function textFont(style:CSSStyleDeclaration,parent:HTMLElement):Extract<C,{kind:'text'}>['font']{
 if(parent.closest('pre,code')||/mono/i.test(style.fontFamily))return 'mono'
 const bold=Number.parseInt(style.fontWeight,10)>=600||style.fontWeight==='bold',italic=/italic|oblique/.test(style.fontStyle)
 return bold?(italic?'boldItalic':'bold'):(italic?'italic':'regular')
}
function intervalUnion(intervals:Interval[],tolerance=.2){
 const sorted=intervals.filter(x=>x.to>x.from+tolerance).sort((a,b)=>a.from-b.from||a.to-b.to),out:Interval[]=[]
 for(const x of sorted){const last=out.at(-1);if(last&&x.from<last.to-tolerance)last.to=Math.max(last.to,x.to);else out.push({...x})}
 return out
}
function pageCuts(height:number,hard:Interval[],soft:Interval[]=[],pageHeight=HEIGHT){
 const out:Interval[]=[],allRuns=intervalUnion([...hard,...soft]),hardRuns=intervalUnion(hard),tightHardRuns=intervalUnion(hard,.5),epsilon=.25
 // Keep natural article top padding for page one. Every later page gets
 // the same page margins instead of repeated title/topic or a blank page.
 let start=0
 while(start<height-epsilon){
  const capacity=out.length?pageHeight-TOP-BOTTOM:pageHeight-BOTTOM,end=Math.min(height,start+capacity)
  if(end>=height-epsilon){out.push({from:start,to:height});break}
  let cut=end
  const hitAll=allRuns.find(x=>x.from<cut-epsilon&&x.to>cut+epsilon)
  if(hitAll)cut=hitAll.from
  if(cut<=start+1){
   cut=end
   const hitHard=hardRuns.find(x=>x.from<cut-epsilon&&x.to>cut+epsilon)
   if(hitHard)cut=hitHard.from
  }
  if(cut<=start+1){
   cut=end
   const hitTight=tightHardRuns.find(x=>x.from<cut-epsilon&&x.to>cut+epsilon)
   if(hitTight)cut=hitTight.from
  }
  if(cut<=start+1)throw Error('An indivisible image or line is taller than a safe PDF page. Split it; nothing was exported.')
  out.push({from:start,to:cut});start=cut
  if(out.length>=MAX_PAGES)throw Error('Too many PDF pages. Split this collection; nothing was exported.')
 }
 if(!out.length||out.length>MAX_PAGES)throw Error('Unable to produce a bounded PDF.')
 return out
}
const parseSvg=(src:string)=>{
 const prefix='data:image/svg+xml';if(!src.startsWith(prefix))throw Error('Invalid diagram source.')
 const i=src.indexOf(',');if(i<0)throw Error('Invalid diagram encoding.')
 try{return src.slice(0,i).includes(';base64')?new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(src.slice(i+1)),c=>c.charCodeAt(0))):decodeURIComponent(src.slice(i+1))}catch{throw Error('Invalid diagram encoding.')}
}
function boundedPdfImage<T>(task:Promise<T>,signal:AbortSignal,message:string,ms=15_000):Promise<T>{
 signal.throwIfAborted()
 return new Promise((resolve,reject)=>{
  let done=false,timer:ReturnType<typeof setTimeout>
  const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort)}
  const finish=(error:unknown,value?:T)=>{if(done)return;done=true;cleanup();if(error!==undefined)reject(error);else resolve(value as T)}
  const abort=()=>finish(signal.reason??new DOMException('PDF export cancelled.','AbortError'))
  signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>finish(Error(message)),ms)
  if(signal.aborted){abort();return}
  task.then(value=>finish(undefined,value),error=>finish(error))
 })
}
async function actualImage(img:HTMLImageElement,signal:AbortSignal){
 if(!/^data:image\/(?:png|jpeg|webp|gif|avif|bmp)(?:;|,)/i.test(img.src))throw Error('An attachment is not a local supported raster image.')
 if(!img.complete||!img.naturalWidth||img.naturalWidth*img.naturalHeight>MAX_PIXELS)throw Error('An attachment is missing or too large for safe PDF export.')
 signal.throwIfAborted()
 // Normalize the displayed image once to a static, eight-bit PNG. This
 // preserves decoded pixels/alpha and browser-oriented JPEG display, avoids
 // re-decoding a malformed/high-bit-depth or animated stream in the worker,
 // and never changes the original saved asset.
 // This canvas contains only the actual attachment, not page content. PNG
 // preserves the decoded source pixels and alpha of supported local WebP.
 const canvas=img.ownerDocument.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
 try{
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Local image decode unavailable.')
  ctx.drawImage(img,0,0);const blob=await boundedPdfImage(new Promise<Blob>((ok,bad)=>canvas.toBlob(b=>b?ok(b):bad(Error('Unable to encode a local image.')),'image/png')),signal,'Local PDF image normalization timed out. Nothing was exported.')
  if(blob.size>12*1024*1024)throw Error('A normalized image is too large for a safe PDF.')
  const bytes=await boundedPdfImage(blob.arrayBuffer(),signal,'Local PDF image read timed out. Nothing was exported.');signal.throwIfAborted();return {bytes:new Uint8Array(bytes),mime:'image/png' as const}
 }finally{canvas.width=canvas.height=0}
}
const blockScope=(el:HTMLElement)=>el.closest('p,h1,h2,h3,h4,h5,h6,pre,li,td,th,figcaption,blockquote,small')??el
/** Break exceptionally large shaping input into inert inline spans on
 * whitespace boundaries. Browser style and normal wrapping remain inherited;
 * the logical text is unchanged. This avoids a single pathological Tamil
 * shaping/layout invocation before cooperative Range measurement can begin. */
async function boundedLayoutArticle(article:HTMLElement,signal:AbortSignal,valid:()=>boolean){
 if((article.textContent?.length??0)>MAX_TEXT)throw Error('Too much text for a safe PDF. Split the collection.')
 const clone=article.cloneNode(true) as HTMLElement,walker=clone.ownerDocument.createTreeWalker(clone,NodeFilter.SHOW_TEXT),long:Text[]=[]
 while(walker.nextNode()){const t=walker.currentNode as Text;if(t.data.length>4096)long.push(t)}
 for(const [i,t] of long.entries()){
  ensure(signal,valid);const fragment=clone.ownerDocument.createDocumentFragment(),text=t.data
  for(let start=0;start<text.length;){
   let end=Math.min(text.length,start+4096)
   if(end<text.length){let good=end;while(good>start+2048&&!/\s/u.test(text[good-1]))good--
    if(good>start+2048)end=good
    else{
     while(end>start+2048&&(/[\ud800-\udfff]/u.test(text[end-1])||/^[\p{Mark}\u200c\u200d]/u.test(text[end])))end--
    }
   }
   const span=clone.ownerDocument.createElement('span');span.textContent=text.slice(start,end);fragment.append(span);start=end
  }
  t.replaceWith(fragment)
  if(i%8===0)await new Promise<void>(ok=>setTimeout(ok,0))
 }
 ensure(signal,valid);return clone
}
export async function compilePreparedPdfArticle(article:HTMLElement,title:string,signal:AbortSignal,stillCurrent:()=>boolean,onWarning?:(message:string)=>void):Promise<SemanticPdfDocument>{
 ensure(signal,stillCurrent)
 const layoutArticle=await boundedLayoutArticle(article,signal,stillCurrent)
 // Wide authored flowcharts request a consistent landscape sheet only;
 // every other route retains existing adaptive portrait geometry.
 const landscape=layoutArticle.classList.contains('flowchart-export')&&layoutArticle.dataset.exportLandscape==='true',pageWidth=landscape?HEIGHT:WIDTH,pageHeight=landscape?WIDTH:HEIGHT,capacity=pageHeight-TOP-BOTTOM
 const {frame}=await mountFrame(layoutArticle,pageWidth,PDF_CSS,signal,stillCurrent)
 try{
  ensure(signal,stillCurrent)
  const doc=frame.contentDocument!,view=frame.contentWindow!,root=doc.querySelector<HTMLElement>('article');if(!root)throw Error('Prepared PDF article unavailable.')
  // A saved percentage is an authored image size. Keep its measured width
  // (regardless of original raster resolution) unless the aspect-preserving
  // height cap would make it too tall for one page. Only an image without a
  // saved width uses intrinsic size rather than artificially enlarging it.
  const maxRasterH=Math.min(520,Math.floor(capacity-24)),maxSvgH=Math.min(540,Math.floor(capacity-24))
  for(const img of Array.from(root.querySelectorAll('img'))){
   if(img.src.startsWith('data:image/svg+xml')){
    const r=img.getBoundingClientRect()
    if(r.height>maxSvgH&&r.width>0&&r.height>0){
     const scaledW=Math.max(1,Math.floor(maxSvgH*r.width/r.height))
     img.style.width=scaledW+'px';img.style.height=maxSvgH+'px';img.style.maxHeight=maxSvgH+'px';img.style.objectFit='contain'
    }
    continue
   }
   const displayed=img.getBoundingClientRect().width,chosen=img.dataset.exportWidth==='authored'?displayed:Math.min(displayed,img.naturalWidth)
   const target=img.naturalHeight>0?Math.min(chosen,674,img.naturalWidth*maxRasterH/img.naturalHeight):Math.min(chosen,674)
   if(target>0){img.style.width=target+'px';img.style.height='auto';img.style.maxHeight=maxRasterH+'px';img.style.objectFit='contain'}
  }
  if((root.textContent?.length??0)>MAX_TEXT)throw Error('Too much text for a safe PDF. Split the collection.')
  const origin=root.getBoundingClientRect(),height=Math.ceil(origin.height)
  if(!finite(height)||height<=0||height>pageHeight*MAX_PAGES)throw Error('Prepared article is too large for a safe PDF.')
  const box=(r:DOMRect|DOMRectReadOnly):Box=>({x:r.left-origin.left,y:r.top-origin.top,width:r.width,height:r.height})
  const initial=color(view.getComputedStyle(root).backgroundColor)??'#ffffff',items:Item[]=[],hardIntervals:Interval[]=[],softIntervals:Interval[]=[]
  let mediaBytes=0,decodedRasterPixels=0,textCount=0,steps=0,lastYield=performance.now()
  const normalizedImages=new Map<string,Awaited<ReturnType<typeof actualImage>>>()
  const checkpoint=async(force=false)=>{ensure(signal,stillCurrent);if(force||performance.now()-lastYield>=8){await new Promise<void>(ok=>setTimeout(ok,0));lastYield=performance.now();ensure(signal,stillCurrent)}}
  const styles=new WeakMap<Element,CSSStyleDeclaration>(),style=(el:Element)=>{let s=styles.get(el);if(!s){s=view.getComputedStyle(el);styles.set(el,s)}return s}
  const canvas=doc.createElement('canvas'),metrics=canvas.getContext('2d')
  const push=(item:Item)=>{if(!okay(item.box))throw Error('Invalid PDF layout geometry.');items.push(item);if(items.length>MAX_COMMANDS)throw Error('Too much PDF layout content. Split the collection.')}
  const addHard=(b:Box)=>{if(b.height>0)hardIntervals.push({from:b.y,to:bottom(b)})};const addSoft=(b:Box)=>{if(b.height>0)softIntervals.push({from:b.y,to:bottom(b)})}
  const nearestPaint=(el:Element):string=>{for(let e:Element|null=el;e&&e!==root;e=e.parentElement){const fill=color(style(e).backgroundColor,initial);if(fill)return fill}return initial}
  function emitText(value:string,b:Box,el:HTMLElement,scope:Node=blockScope(el),fontOverride?:Extract<C,{kind:'text'}>['font']){
   if(!value||!b.height)return
   // Physical line wraps are represented by lineBreak. A source newline is
   // never passed as an unsupported glyph inside a shaped text run.
   value=value.replace(/\r\n|[\r\n]/g,' ');if(!value)return
   textCount+=value.length;if(textCount>MAX_TEXT)throw Error('Too much text for a safe PDF. Split the collection.')
   const s=style(el),size=parseFloat(s.fontSize);if(!Number.isFinite(size)||size<4||size>100)throw Error('Unsupported PDF text size.')
   let ascent=b.height*.8,descent=b.height*.2
   if(metrics){metrics.font=[s.fontStyle,s.fontWeight,s.fontSize,s.fontFamily].join(' ');const measured=metrics.measureText(value);if(Number.isFinite(measured.fontBoundingBoxAscent)&&measured.fontBoundingBoxAscent+measured.fontBoundingBoxDescent>0){ascent=measured.fontBoundingBoxAscent;descent=measured.fontBoundingBoxDescent}}
   const baseline=b.y+(b.height-ascent-descent)/2+ascent
   const uri=el.closest('a[href]')?.getAttribute('href')??'',link=uri?safePdfLinkUrl(uri):'',decor=s.textDecorationLine
   const cmd:Extract<C,{kind:'text'}>={kind:'text',x:b.x,y:baseline,text:value,font:fontOverride??textFont(s,el),size,color:color(s.color,nearestPaint(el))??'#20232a',underline:decor.includes('underline')||!!el.closest('u,a[href]'),strike:decor.includes('line-through')||!!el.closest('s,strike'),lineBreak:false,...(link?{link}:{})}
   // Measured browser shaping rather than guessed character advance.
   if(b.width>0)cmd.width=b.width
   push({command:cmd,box:b,group:scope,cell:el.closest<HTMLElement>('td,th')??undefined});addHard(b)
  }
  const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null
  async function boundaries(value:string){
   const out=[0];let count=0
   if(segmenter){for(const part of segmenter.segment(value)){if(part.index)out.push(part.index);if(++count%2048===0)await checkpoint()}}
   else{let start=0;for(const c of value){start+=c.length;if(start<value.length)out.push(start);if(++count%2048===0)await checkpoint()}}
   out.push(value.length);return out
  }
  async function emitNode(node:Text,el:HTMLElement){
   const raw=node.data;if(!raw)return
   if(!raw.trim()&&!el.closest('p,li,pre,code,span,a,td,th'))return
   const r=doc.createRange(),points=await boundaries(raw),last=points.length-1;let start=0,lines=0
   const get=(end:number)=>{r.setStart(node,points[start]);r.setEnd(node,points[end]);return [...r.getClientRects()].filter(x=>x.height>0)}
   // A per-node text range already provides actual font wrapping. Find the
   // largest contiguous logical grapheme interval on the first visual line,
   // using bounded binary search instead of measuring every glyph.
   const oneLine=(rects:DOMRect[])=>rects.length<=1||rects.every(x=>Math.abs(x.top-rects[0].top)<2&&Math.abs(x.bottom-rects[0].bottom)<2)
   while(start<last){
    if(++lines%8===0)await checkpoint()
    const one=get(start+1);if(!one.length){start++;continue}
    // Bound each probe to a short growing window. Rechecking the entire
    // tail of a million-character paragraph for each line would be quadratic.
    const max=Math.min(last,start+4096);let end=Math.min(max,start+64),rects=get(end)
    while(end<max&&oneLine(rects)){end=Math.min(max,start+2*(end-start));rects=get(end)}
    if(!oneLine(rects)){let lo=start+1,hi=end;while(lo<hi){const mid=Math.floor((lo+hi+1)/2);if(oneLine(get(mid)))lo=mid;else hi=mid-1}end=lo;rects=get(end)}
    if(!rects.length){start=end;continue}
    const x=Math.min(...rects.map(z=>z.left)),y=Math.min(...rects.map(z=>z.top)),right=Math.max(...rects.map(z=>z.right)),lower=Math.max(...rects.map(z=>z.bottom))
    const value=raw.slice(points[start],points[end]);emitText(value,{x:x-origin.left,y:y-origin.top,width:right-x,height:lower-y},el);start=end
   }
  }
  function drawBox(el:HTMLElement,b:Box){
   if(el===root||b.width<=0||b.height<=0)return
   const s=style(el),parentBg=el.parentElement?nearestPaint(el.parentElement):initial,fill=color(s.backgroundColor,parentBg)
   const radius=Math.min(20,parseFloat(s.borderTopLeftRadius)||0)
   const widths=['top','right','bottom','left'].map(e=>parseFloat(s.getPropertyValue('border-'+e+'-width'))||0)
   const colours=['top','right','bottom','left'].map(e=>color(s.getPropertyValue('border-'+e+'-color'),parentBg))
   const borderStyles=['top','right','bottom','left'].map(e=>s.getPropertyValue('border-'+e+'-style'))
   const uniform=radius>0&&widths[0]>0&&widths.every(v=>v===widths[0])&&colours.every(v=>v===colours[0])&&!!colours[0]&&borderStyles.every(v=>v==='solid')
   if(uniform){push({command:{kind:'rect',...b,...(fill&&fill!==parentBg?{fill}:{}),stroke:colours[0],strokeWidth:widths[0],radius},box:b,paint:true});return}
   // The generated Memory Trick callouts have a rounded, thin ring and
   // a thicker, differently colored left edge. Keep one bounded rect for
   // pagination. The vector painter curves the accent around both corners.
   const cornerRadii=[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius]
   const accent=radius>0&&cornerRadii.every(v=>/^\d+(?:\.\d+)?px$/.test(v)&&v===cornerRadii[0])&&el.matches('.term-export-memory,.concept-export-memory')&&widths[0]>0&&widths[0]<=4&&widths[1]===widths[0]&&widths[2]===widths[0]&&widths[3]>widths[0]&&widths[3]<=16&&!!colours[0]&&colours[1]===colours[0]&&colours[2]===colours[0]&&!!colours[3]&&colours[3]!==colours[0]&&borderStyles.every(v=>v==='solid')
   if(accent){push({command:{kind:'rect',...b,...(fill&&fill!==parentBg?{fill}:{}),stroke:colours[0],strokeWidth:widths[0],radius,leftAccent:{color:colours[3]!,width:widths[3]}},box:b,paint:true});return}

   if(fill&&fill!==parentBg){push({command:{kind:'rect',...b,fill,radius},box:b,paint:true})}
   const edges=[['Top',b.x,b.y,b.x+b.width,b.y],['Right',b.x+b.width,b.y,b.x+b.width,b.y+b.height],['Bottom',b.x,b.y+b.height,b.x+b.width,b.y+b.height],['Left',b.x,b.y,b.x,b.y+b.height]] as const
   for(const [edge,x1,y1,x2,y2] of edges){const width=parseFloat(s.getPropertyValue('border-'+edge.toLowerCase()+'-width')),paint=color(s.getPropertyValue('border-'+edge.toLowerCase()+'-color'),parentBg);if(width>0&&paint&&s.getPropertyValue('border-'+edge.toLowerCase()+'-style')!=='none')push({command:{kind:'line',x1,y1,x2,y2,color:paint,width},box:{x:Math.min(x1,x2),y:Math.min(y1,y2),width:Math.abs(x2-x1),height:Math.abs(y2-y1)},paint:true})}
  }
  function marker(li:HTMLElement,b:Box){
   const parent=li.parentElement;if(!parent||!['OL','UL'].includes(parent.tagName))return
   const s=style(li);if(s.listStyleType==='none'||parent.dataset.type==='taskList')return
   const label=parent.tagName==='OL'?String((Number((parent as HTMLOListElement).getAttribute('start'))||1)+Array.from(parent.children).filter(c=>c.tagName==='LI').indexOf(li))+'.':s.listStyleType==='circle'?'◦':s.listStyleType==='square'?'▪':'•'
   const size=parseFloat(s.fontSize)||16,range=doc.createRange();range.selectNodeContents(li)
   const first=[...range.getClientRects()].find(x=>x.height>0&&x.width>0),y=first?first.top-origin.top:b.y
   // Use actual first line height. CSS list-marker anonymous box is not a
   // DOM node, so emit the authored list numbering/bullet explicitly.
   const w=label.length*size*.58;emitText(label+' ',{x:Math.max(0,b.x-w-7),y,width:w+4,height:Math.min(first?.height||size*1.2,size*1.5)},li,li.querySelector('p')??blockScope(li),textFont(s,li))
  }
  async function walk(node:Node){
   if(++steps%64===0)await checkpoint()
   if(node.nodeType===Node.TEXT_NODE){if(node.parentElement)await emitNode(node as Text,node.parentElement);return}
   if(node.nodeType!==Node.ELEMENT_NODE)return
   const el=node as HTMLElement,s=style(el);if(s.display==='none'||s.visibility==='hidden')return
   const b=box(el.getBoundingClientRect())
   if(el.tagName==='IMG'){
    const img=el as HTMLImageElement;ensure(signal,stillCurrent)
    if(!b.width||!b.height)throw Error('An image has no visible export layout.')
    if(img.src.startsWith('data:image/svg+xml')){
     const markup=parseSvg(img.src);let commands:C[]
     try{commands=await compileSvgPdfCommands(markup,b,signal)}
     catch(error){
      // This helper rethrows all errors except the explicit safe, validated
      // unsupported Mermaid Gantt/Sankey cases. Only the diagram visual can
      // fall back, never any document text/page or malformed/unsafe SVG.
      const fallback=await rasterizeTrustedPdfDiagram(markup,b,signal,error)
      const header=new DataView(fallback.bytes.buffer,fallback.bytes.byteOffset,fallback.bytes.byteLength)
      if(fallback.bytes.length<24)throw Error('Invalid diagram raster output.')
      decodedRasterPixels+=header.getUint32(16,false)*header.getUint32(20,false);mediaBytes+=fallback.bytes.length
      if(decodedRasterPixels>EXPORT_IMAGE_MAX_TOTAL_PIXELS||mediaBytes>MAX_MEDIA)throw Error('The combined PDF image area exceeds safe limits. Split the collection; nothing was exported.')
      commands=[fallback];onWarning?.('Some complex diagram labels are image-only; other document text remains selectable.')
     }
     if(!commands.length)throw Error('Linked diagram unavailable for semantic PDF.')
     for(const command of commands)push({command,box:b,whole:true,svg:true})
    }else{
     let image=normalizedImages.get(img.src)
     if(!image){decodedRasterPixels+=img.naturalWidth*img.naturalHeight;if(decodedRasterPixels>EXPORT_IMAGE_MAX_TOTAL_PIXELS)throw Error('The combined PDF image area exceeds safe limits. Split the collection; nothing was exported.');image=await actualImage(img,signal);mediaBytes+=image.bytes.length
      if(image.bytes.length>12*1024*1024||mediaBytes>MAX_MEDIA)throw Error('Too many image bytes for a safe PDF.');normalizedImages.set(img.src,image)}
     push({command:{kind:'image',...b,...image},box:b,whole:true})
    }
    addHard(b);return
   }
   if(el.tagName==='INPUT'&&(el as HTMLInputElement).type==='checkbox'){
    if(b.width&&b.height){const ink=color(s.color,nearestPaint(el))??'#20232a';push({command:{kind:'rect',...b,stroke:ink,strokeWidth:1,radius:2},box:b,paint:true})
     if((el as HTMLInputElement).checked){const x=b.x,y=b.y,w=b.width,h=b.height;push({command:{kind:'line',x1:x+w*.18,y1:y+h*.52,x2:x+w*.43,y2:y+h*.75,color:ink,width:1.8},box:b,paint:true});push({command:{kind:'line',x1:x+w*.43,y1:y+h*.75,x2:x+w*.84,y2:y+h*.22,color:ink,width:1.8},box:b,paint:true})}}
    return
   }
   if(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','VIDEO','AUDIO'].includes(el.tagName))throw Error('Unsafe prepared PDF element.')
   // Inline highlights have a disconnected rectangle on each wrapped line.
   // Painting the enclosing box floods the line gaps and unmarked text.
   if(el.tagName==='MARK'){
    const fragments=Array.from(el.getClientRects()).filter(r=>r.width>0&&r.height>0)
    if(fragments.length)for(const fragment of fragments)drawBox(el,box(fragment))
    else drawBox(el,b)
   }else drawBox(el,b)
   if(el.tagName==='LI')marker(el,b)
   if(el.tagName==='FIGURE'&&b.height<=capacity)addSoft(b)
   if(el.tagName==='TR'&&b.height<=capacity)addSoft(b)
   if((el.hasAttribute('data-pdf-keep-together')||el.matches('.term-export-card,.collection-export-row,.sticky-export-card,.linked-paper,.note-export-card,.note-export-toc'))&&b.height<=capacity)addSoft(b)
   if(el.hasAttribute('data-pdf-keep-next')||el.matches('h1,h2,h3,h4,h5,h6,.term-export-label,.note-export-topic')){
    let next=el.nextElementSibling
    if(!next)next=el.parentElement?.nextElementSibling??null
    if(next){const n=box(next.getBoundingClientRect()),to=Math.min(bottom(n),n.y+Math.max(30,parseFloat(style(next).lineHeight)||30));if(to>b.y&&to-b.y<=capacity)softIntervals.push({from:b.y,to})}
   }
   for(const child of Array.from(el.childNodes))await walk(child)
  }
  await walk(root);await checkpoint(true)
  canvas.width=canvas.height=0
  // Explicit logical boundaries are added by the worker's text stream;
  // avoid splitting inline bold/links on the same physical line. Different
  // table/list/paragraph blocks intentionally separate their logical text.
  const texts=items.filter(x=>x.command.kind==='text'&&!x.svg)
  for(let i=0;i<texts.length;i++){
   if(i%512===0)await checkpoint()
   const item=texts[i],next=texts[i+1]
   if(item.command.kind==='text'){
    const cellBoundary=!!item.cell&&!!next?.cell&&item.cell!==next.cell&&item.cell.parentElement===next.cell.parentElement
    // A real table gutter separates adjacent cell values even where a PDF
    // reader discards the geometric space. Associate a logical whitespace
    // separator with the preceding visible glyph; do not paint another glyph.
    if(cellBoundary)item.command.cellSeparator=true
    item.command.lineBreak=!next||(!cellBoundary&&item.group!==next.group)||next.box.y>bottom(item.box)-2||next.box.y<item.box.y-3
   }
  }
  const cuts=pageCuts(height,hardIntervals,softIntervals,pageHeight),buckets=cuts.map(()=>[] as C[]);let emitted=0
  const pushPage=(index:number,c:C)=>{buckets[index].push(c);if(++emitted>MAX_COMMANDS)throw Error('Too much paginated PDF content. Split the collection.')}
  // Assign in original paint/DOM order. Binary-search the first intersecting
  // page and visit only spanned pages, not all 150 × all 100k commands.
  const firstPage=(y:number)=>{let lo=0,hi=cuts.length;while(lo<hi){const mid=(lo+hi)>>1;if(cuts[mid].to<=y+.1)lo=mid+1;else hi=mid}return lo}
  for(const [ordinal,item] of items.entries()){
   if(ordinal%256===0)await checkpoint()
   const c=item.command
   for(let index=firstPage(item.box.y);index<cuts.length;index++){
    const cut=cuts[index],offset=(index?TOP:0)-cut.from
    if(item.box.height>.1?cut.from>=bottom(item.box)-.1:cut.from>item.box.y+.1)break
    if(item.box.y>=cut.to-.1)continue
    if(item.svg){
     if(item.box.y<cut.from-.5||bottom(item.box)>cut.to+.5)throw Error('Diagram would be split across PDF pages.')
     if(c.kind==='path'||c.kind==='text'&&c.transform){const t=c.transform??[1,0,0,1,0,0];pushPage(index,{...c,transform:[t[0],t[1],t[2],t[3],t[4],t[5]+offset]})}
     else if(c.kind==='line')pushPage(index,{...c,y1:c.y1+offset,y2:c.y2+offset})
     else pushPage(index,{...c,y:c.y+offset} as C)
     continue
    }
    if(c.kind==='rect'){
     const y=Math.max(c.y,cut.from),end=Math.min(c.y+c.height,cut.to)
     if(end>y)pushPage(index,{...c,y:y+offset,height:end-y,...(c.radius?{radius:Math.min(c.radius,c.width/2,(end-y)/2)}:{})});continue
    }
    if(c.kind==='line'){
     if(Math.abs(c.x1-c.x2)<.1){const low=Math.max(Math.min(c.y1,c.y2),cut.from),hi=Math.min(Math.max(c.y1,c.y2),cut.to);if(hi>=low)pushPage(index,{...c,y1:low+offset,y2:hi+offset})}
     else if(item.box.y>=cut.from-.1&&bottom(item.box)<=cut.to+.1)pushPage(index,{...c,y1:c.y1+offset,y2:c.y2+offset})
     continue
    }
    if(c.kind==='path')throw Error('Unexpected page vector path.')
    if(item.box.y<cut.from-.5||bottom(item.box)>cut.to+.5)throw Error('Text or image would be clipped on a PDF page.')
    pushPage(index,{...c,y:c.y+offset})
   }
  }
  await checkpoint(true)
  const pageIndices=new Map<number,number>(),pages:SemanticPdfPage[]=[]
  for(const [index,commands] of buckets.entries())if(commands.some(x=>x.kind==='text'||x.kind==='image'||x.kind==='path')){pageIndices.set(index,pages.length);pages.push({width:pageWidth,height:pageHeight,background:initial,commands})}
  // Only the generated Notes collection headings may create PDF outlines;
  // authored rich HTML is never interpreted as navigation instructions.
  const bookmarks:Array<{title:string;page:number;y:number}>=[]
  if(root.matches('article.note-export-themed.note-export-book-layout.note-export-book')){
   for(const heading of root.querySelectorAll<HTMLElement>(':scope>section.note-export-card>h1[data-pdf-bookmark]')){
    const name=heading.textContent?.trim(),bounds=box(heading.getBoundingClientRect());if(!name||!okay(bounds))continue
    const index=firstPage(bounds.y),page=pageIndices.get(index);if(page===undefined||!cuts[index])continue
    bookmarks.push({title:name.slice(0,500),page,y:Math.max(0,Math.min(pageHeight,bounds.y-cuts[index].from+(index?TOP:0)))})
   }
  }
  if(!pages.length)throw Error('This document has no exportable content.')
  // Short, direct study PDFs need not include a huge blank tail. Keep A4
  // width; only a single measured page below the standard page height is
  // fitted to the last painted content plus a comfortable bottom gutter.
  // Long/multipage exports and the separate native Print path remain A4.
  if(!landscape&&!root.matches('.note-export-book,.concept-export-collection')&&cuts.length===1&&pages.length===1){
   const lastPaint=items.reduce((max,item)=>Math.max(max,bottom(item.box)),0)
   const fitted=Math.min(pageHeight,Math.max(320,Math.ceil(height),Math.ceil(lastPaint+28)))
   pages[0]={...pages[0],height:fitted}
  }
  ensure(signal,stillCurrent);return {title:title.slice(0,1000),pages,...(bookmarks.length?{bookmarks}:{})}
 }finally{frame.remove()}
}
