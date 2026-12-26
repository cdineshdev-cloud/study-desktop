/** Read-only HTML export serializer. This does not reuse arbitrary HTML, live
 * controls, unsafe CSS or user IDs. Only explicitly understood content survives. */
import {sanitizeDiagram} from '../features/flowcharts/mermaid-svg'
import {safePdfLinkUrl} from './pdf-note-links'
import {inspectLocalExportImage,assertDecodedExportImage} from '../features/notes/export-image-limits'
const SVG_NS='http://www.w3.org/2000/svg'
const TAGS=new Set('article section header div p h1 h2 h3 h4 h5 h6 blockquote pre code ul ol li dl dt dd strong b em i u s strike del ins mark small sub sup span br hr figure figcaption img a table caption thead tbody tfoot tr th td input label'.split(' '))
const DROP=new Set('script style iframe frame frameset object embed applet link meta base template noscript audio video source track picture canvas svg math form button select textarea option datalist details summary dialog'.split(' '))
const CLASSES=new Set('note-export-diagram note-export-body note-export-topic note-export-entry note-export-themed collection-export-row collection-export-field collection-export-group collection-export-heading term-export term-export-card term-export-head term-export-field term-export-memory term-export-label term-export-extra-label term-export-extra-block term-study-group term-export-pill term-export-subtitle term-export-meaning-pair term-export-formula term-export-explanation term-export-formula-pair term-export-unit concept-export concept-export-topic concept-export-memory concept-export-explanation concept-export-formula concept-export-panels concept-export-label concept-export-value flow-export-diagram flow-export-code sticky-export sticky-export-card linked-paper file-label'.split(' '))
const WRAPPERS=new Set('note-export-themed term-export term-export-card term-export-head term-export-field term-export-memory term-export-label term-export-extra-label term-export-extra-block term-study-group term-export-pill term-export-subtitle term-export-meaning-pair term-export-formula term-export-explanation term-export-formula-pair term-export-unit sticky-export sticky-export-card'.split(' '))
const SAFE_STYLE=['color','background-color','font-size','font-weight','font-style','text-decoration','text-decoration-line','text-align','margin-left','margin-inline-start','white-space','list-style-type','width','height'] as const
const MAX_NODES=1_200_000,MAX_DEPTH=180,MAX_DATA_IMAGE_CHARS=35_000_000,MAX_SVG_CHARS=1_000_000,MAX_SERIALIZED_CHARS=180_000_000,MAX_INLINE_MEDIA_CHARS=140_000_000
export const htmlEscape=(value:string)=>value.replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!))
const attr=(key:string,value:string)=>' '+key+'="'+htmlEscape(value)+'"'
const escapeText=(value:string)=>htmlEscape(value)
// Script metadata is added only to generated reader text, not the saved
// document. Keep all characters, internal spaces and joiners byte-for-byte
// through HTML escaping; never infer a language from Latin/Tanglish.
const TAMIL_SCRIPT=/\p{Script=Tamil}/u
const TAMIL_CLUSTER=/^[\p{Script=Tamil}\p{Mark}\u200C\u200D]+$/u
const tamilGraphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):undefined

function safeUrl(value:string){
 if(!value||value.length>4096||/[\u0000-\u001f\u007f]/.test(value))return ''
 try{const u=new URL(value);if(u.username||u.password)return '';return safePdfLinkUrl(value)}catch{return ''}
}
function safeValue(key:string,value:string){
 if(!value||value.length>180||/[{};\\]|url\s*\(|expression\s*\(|var\s*\(|@|javascript:|data:/i.test(value))return ''
 if(key==='width'||key==='height')return /^(?:auto|\d{1,4}(?:\.\d{1,3})?(?:%|px))$/.test(value)?value:''
 if(key==='font-size')return /^(?:\d{1,2}(?:\.\d{1,2})?(?:px|pt|em|rem|%)|small|medium|large)$/.test(value)?value:''
 if(key==='margin-left'||key==='margin-inline-start')return /^\d{1,3}(?:\.\d{1,2})?(?:px|em|rem|%)$/.test(value)?value:''
 if(key==='color'||key==='background-color')return /^(?:#[0-9a-f]{3,8}|[a-z]{3,24}|rgba?\([\d.,%\s/]+\)|hsla?\([\d.,%\s/]+\))$/i.test(value)?value:''
 return /^[a-z0-9\s_-]+$/i.test(value)?value:''
}
function safeStyle(el:HTMLElement,classes:readonly string[]){
 if(classes.some(c=>WRAPPERS.has(c)))return '' // generated screen palette, not authored formatting
 const out:string[]=[]
 for(const key of SAFE_STYLE){if((key==='width'||key==='height')&&el.localName!=='img'&&el.localName!=='td'&&el.localName!=='th')continue;const value=safeValue(key,el.style.getPropertyValue(key).trim());if(value)out.push(key+':'+value)}
 return out.join(';')
}
// Contrast is a reader-only presentation hint, never persisted markup. Only
// a known opaque, bright background is eligible; preserve explicit ink on
// the mark or an authored ancestor (including named colors).
let markColorContext:CanvasRenderingContext2D|null|undefined
function readerMarkClass(el:HTMLElement){
 for(let ancestor:HTMLElement|null=el;ancestor;ancestor=ancestor.parentElement){
  if(Array.from(ancestor.classList).some(c=>WRAPPERS.has(c)))continue
  const ink=safeValue('color',ancestor.style.color.trim()).toLowerCase()
  if(ink&&!['inherit','unset','currentcolor'].includes(ink))return ''
 }
 const paint=el.style.backgroundColor.trim().toLowerCase()
 if(!paint)return 'read-default-mark'
 if(/^(?:inherit|unset|initial|revert|revert-layer|currentcolor|transparent)$/.test(paint))return ''
 markColorContext??=el.ownerDocument.createElement('canvas').getContext('2d')
 if(!markColorContext)return ''
 // Canvas canonicalizes named/hex/rgb/hsl colors. Unknown colors retain a
 // sentinel which cannot qualify as a bright background. No layout reads.
 markColorContext.fillStyle='#000001';markColorContext.fillStyle=paint
 const normalized=String(markColorContext.fillStyle)
 const hex=/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(normalized)
 const rgb=hex?.slice(1).map(v=>parseInt(v,16))
 if(!rgb)return '' // transparent or unsupported color, no contrast override
 if(rgb[0]===255&&rgb[1]===240&&rgb[2]===144)return 'read-default-mark'
 const luminance=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
 // Dark ink #1d1d1f meets 4.5:1 on backgrounds of this luminance.
 return luminance>=.30?'read-bright-mark':''
}
function rasterHeader(mime:string,base64:string){
 try{const b=Uint8Array.from(atob(base64.slice(0,80)),x=>x.charCodeAt(0)),ascii=(start:number,end:number)=>String.fromCharCode(...b.subarray(start,end))
  if(mime==='image/png')return b.length>=8&&[137,80,78,71,13,10,26,10].every((n,i)=>b[i]===n)
  if(mime==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255
  if(mime==='image/gif')return /^GIF8[79]a$/.test(ascii(0,6))
  if(mime==='image/webp')return ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP'
  if(mime==='image/avif')return ascii(4,8)==='ftyp'&&/avif|avis/.test(ascii(8,Math.min(b.length,48)))
  if(mime==='image/bmp')return ascii(0,2)==='BM'
  return false
 }catch{return false}
}
function decodeSvg(source:string){const comma=source.indexOf(',');if(comma<0||source.length>MAX_SVG_CHARS*4+100)throw Error('Invalid or overlarge local diagram in HTML export.');const meta=source.slice(0,comma),payload=source.slice(comma+1);if(!/^data:image\/svg\+xml(?:;charset=utf-8)?(?:;base64)?$/i.test(meta))throw Error('Unsupported diagram data.');try{const svg=meta.endsWith(';base64')?new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(payload),c=>c.charCodeAt(0))):decodeURIComponent(payload);if(svg.length>MAX_SVG_CHARS)throw Error('Diagram exceeds local export bounds.');return svg}catch{throw Error('Invalid local diagram encoding.')}}
const TAMIL=/[\u0B82-\u0BFA]/u,MATH=/[±×÷\u2190-\u22FF\u27C0-\u27EF\u2900-\u2BFF]/u,SYMBOLS=/[\u25A0-\u27BF\u{1F512}-\u{1F513}]/u,SCIENCE=/[\u2070-\u209C]/u
export function workspaceHtmlFontHints(article:HTMLElement){let tamil=false,math=false,symbols=false,science=false;const inspect=(text:string)=>{tamil||=TAMIL.test(text);math||=MATH.test(text);symbols||=SYMBOLS.test(text);science||=SCIENCE.test(text)};inspect(article.textContent??'');for(const image of article.querySelectorAll('img')){if(tamil&&math&&symbols&&science)break;const src=image.dataset.exportSource??image.getAttribute('src')??'';if(/^data:image\/svg\+xml/i.test(src))inspect(decodeSvg(src))}return (tamil?'தமிழ்':'')+(math?'↗':'')+(symbols?'✓':'')+(science?'₆':'')}
function safeSvg(source:string,fonts:string){
 const text=decodeSvg(source);if(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))throw Error('Unsafe diagram declaration in HTML export.')
 const doc=new DOMParser().parseFromString(text,'image/svg+xml'),root=doc.documentElement,width=Number(root.getAttribute('width')),height=Number(root.getAttribute('height'))
 if(doc.querySelector('parsererror')||root.namespaceURI!==SVG_NS||root.localName!=='svg')throw Error('Invalid saved diagram in HTML export.')
 // Existing renderer rejects all SVG active tags, events, external CSS/URLs.
 const clean=sanitizeDiagram({svg:text,width,height,diagramType:'workspace-html',warnings:[]}).svg
 if(!fonts||!(TAMIL.test(text)||MATH.test(text)||SYMBOLS.test(text)||SCIENCE.test(text)))return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(clean)
 const safeDoc=new DOMParser().parseFromString(clean,'image/svg+xml'),style=safeDoc.createElementNS(SVG_NS,'style')
 // These faces are release-verified local data, never authored SVG CSS.
 style.textContent=fonts+'\ntext,tspan{font-family:"Study Desktop Tamil","Study Export Math","Study Export Symbols",sans-serif !important}'
 safeDoc.documentElement.prepend(style)
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(safeDoc.documentElement))
}
export class StudyHtmlSerializer{
 private nodes=0;private length=0;private media=0;private readonly svgCache=new Map<string,string>();private readonly validated=new Set<string>()
 constructor(private readonly svgFonts=''){}
 /** Visible prose/title text only. Generated span nodes share the existing
  * document structure bound, including deliberately alternating scripts. */
 languageText(value:string):string{
  // Older engines without grapheme segmentation still export exact text.
  // Never risk splitting an authored combining sequence just to annotate it.
  if(!tamilGraphemes||!TAMIL_SCRIPT.test(value))return escapeText(value)
  const parts:string[]=[];let written=0,start=-1,end=0
  const flush=()=>{
   if(start<0)return
   if((this.nodes+=3)>MAX_NODES)throw Error('HTML export document exceeds safe structure limits.')
   parts.push(escapeText(value.slice(written,start)),'<span lang="ta">'+escapeText(value.slice(start,end))+'</span>')
   written=end;start=-1
  }
  for(const {segment,index} of tamilGraphemes.segment(value)){
   if(TAMIL_SCRIPT.test(segment)&&TAMIL_CLUSTER.test(segment)){
    if(start<0)start=index
    end=index+segment.length
   }else if(start<0||!/^\s+$/u.test(segment)||/[\r\n]/u.test(segment))flush()
  }
  flush();parts.push(escapeText(value.slice(written)));return parts.join('')
 }

 private resolveSource(el:HTMLElement){
  const raw=el.dataset.exportSource??el.getAttribute('src')??''
  // Never load a network resource; unsupported referenced images cause a
  // fail-closed error rather than silently dropping a genuine attachment.
  if(!raw||el.hasAttribute('data-export-source')&&!raw.startsWith('data:'))throw Error('A saved local image source is unavailable. Nothing was exported.');if(!raw.startsWith('data:'))return ''
  let value=raw
  if(/^data:image\/svg\+xml/i.test(raw)){let existing=this.svgCache.get(raw);if(!existing){existing=safeSvg(raw,this.svgFonts);this.svgCache.set(raw,existing)}value=existing}
  else{
   const m=/^data:(image\/(?:png|jpeg|webp|gif|avif|bmp));base64,([A-Za-z0-9+/=]+)$/i.exec(raw)
   if(!m||raw.length>MAX_DATA_IMAGE_CHARS||m[2].length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(m[2])||!rasterHeader(m[1].toLowerCase(),m[2]))throw Error('A saved image is not a supported local attachment. Nothing was exported.')
  }
  return value
 }
 private source(el:HTMLElement){const value=this.resolveSource(el);if(!value)return '';if(!this.validated.has(value))throw Error('Unverified local HTML export image. Nothing was exported.');this.media+=value.length;if(this.media>MAX_INLINE_MEDIA_CHARS)throw Error('Too much inline image data for a safe single-file HTML export. Nothing was downloaded.');return value}
 async validateImages(article:HTMLElement,check:()=>void){
  for(const el of article.querySelectorAll('img')){check();const value=this.resolveSource(el);if(!value||this.validated.has(value))continue;if(this.validated.size>=2000)throw Error('Too many unique images for a safe single HTML export. Nothing was exported.');const expected=await inspectLocalExportImage(value,check),image=new Image();let timer:ReturnType<typeof setTimeout>|undefined
   try{image.src=value;await Promise.race([image.decode(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Local HTML export image decode timed out.')),10000)})]);check();assertDecodedExportImage(image,expected);this.validated.add(value)}catch(error){check();throw Error('A saved local image could not be decoded for HTML export. Restore it first; nothing was downloaded.',{cause:error})}finally{if(timer)clearTimeout(timer);image.removeAttribute('src')}
  }
 }
 private node(node:Node,depth:number,literal=false):string{
  if(++this.nodes>MAX_NODES||depth>MAX_DEPTH)throw Error('HTML export document exceeds safe structure limits.')
  if(node.nodeType===Node.TEXT_NODE)return literal?escapeText(node.nodeValue??''):this.languageText(node.nodeValue??'')
  if(node.nodeType!==Node.ELEMENT_NODE)return ''
  const el=node as HTMLElement,tag=el.localName.toLowerCase()
  if(el.namespaceURI!=='http://www.w3.org/1999/xhtml'||DROP.has(tag))return ''
  const childLiteral=literal||['pre','code','kbd','samp'].includes(tag)||el.classList.contains('flow-export-code')
  const children=()=>Array.from(el.childNodes,child=>this.node(child,depth+1,childLiteral)).join('')
  if(!TAGS.has(tag))return children()
  if(tag==='input')return el.getAttribute('type')==='checkbox'?'<span class="read-check" role="img" aria-label="'+((el as HTMLInputElement).checked||el.hasAttribute('checked')?'Checked':'Unchecked')+'">'+((el as HTMLInputElement).checked||el.hasAttribute('checked')?'☑':'☐')+'</span>':''
  let attributes='';const classes=Array.from(el.classList).filter(c=>CLASSES.has(c));if(tag==='mark'){const markClass=readerMarkClass(el);if(markClass)classes.push(markClass)}if(classes.length)attributes+=attr('class',classes.join(' '))
  const css=safeStyle(el,classes);if(css)attributes+=attr('style',css)
  const dir=el.getAttribute('dir');if(dir==='ltr'||dir==='rtl'||dir==='auto')attributes+=attr('dir',dir)
  if(tag==='a'){const href=safeUrl(el.getAttribute('href')??'');return href?'<a'+attributes+attr('href',href)+' target="_blank" rel="noopener noreferrer">'+children()+'</a>':'<span'+attributes+'>'+children()+'</span>'}
  if(tag==='img'){
   const src=this.source(el);if(!src)return '<span class="unavailable-media">Image unavailable</span>'
   attributes+=attr('src',src)+attr('alt',(el.getAttribute('alt')??'').slice(0,2000))+' loading="lazy" decoding="async"'
   return '<img'+attributes+'>'
  }
  if(tag==='ul'&&el.dataset.type==='taskList')attributes+=' data-task-list="true"'
  if(tag==='ol'){const n=Number(el.getAttribute('start'));if(Number.isInteger(n)&&n>=-10000&&n<=10000&&el.hasAttribute('start'))attributes+=attr('start',String(n))}
  if(tag==='td'||tag==='th')for(const key of ['colspan','rowspan']){const n=Number(el.getAttribute(key));if(Number.isInteger(n)&&n>1&&n<=100)attributes+=attr(key,String(n))}
  if(tag==='br'||tag==='hr')return '<'+tag+attributes+'>'
  return '<'+tag+attributes+'>'+children()+'</'+tag+'>'
 }
 /** Preserve the trusted detached semantic wrapper but drop all app controls. */
 serialize(article:HTMLElement){const out=this.node(article,0);this.length+=out.length;if(this.length>MAX_SERIALIZED_CHARS)throw Error('This workspace is too large for a safe single HTML export. Nothing was downloaded.');return out}
}
