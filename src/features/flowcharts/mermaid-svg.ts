import makeDOMPurify from 'dompurify'
import {type RawDiagram,validRawDiagram} from './mermaid-policy'
const SVG_NS='http://www.w3.org/2000/svg'
const banned=new Set(['script','foreignobject','iframe','object','embed','image','feimage','animate','animatetransform','animatemotion','set','discard','a','audio','video','link'])
const RESOURCE_ATTR=new Set(['href','xlink:href','src','srcset','poster','srcdoc','action','formaction','xml:base'])
function localRef(value:string){return /^#[a-zA-Z0-9_.:-]+$/.test(value.trim())}
function rejectCss(css:string){
 // The engine emits self-contained style rules and fragment references only. Escaped CSS
 // syntax is refused rather than attempting to interpret obfuscated remote URL functions.
 if(/\\|@import\b|@font-face\b|javascript\s*:|data\s*:|https?\s*:|image-set\s*\(|expression\s*\(|-moz-binding/i.test(css))throw new Error('The diagram uses unsafe or external stylesheet resources.')
 for(const m of css.matchAll(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi))if(!localRef(m[1]??m[2]??m[3]??''))throw new Error('The diagram references an external resource.')
}
function inspect(svg:SVGSVGElement){
 for(const el of [svg,...svg.querySelectorAll('*')]){
  const tag=el.localName.toLowerCase()
  if(banned.has(tag)||el.namespaceURI!==SVG_NS)throw new Error('The diagram contains an unsupported active or image element.')
  if(tag==='style')rejectCss(el.textContent??'')
  for(const a of [...el.attributes]){
   const key=a.name.toLowerCase()
   if(key.startsWith('on'))throw new Error('The diagram contains an executable attribute.')
   if(RESOURCE_ATTR.has(key)&&!localRef(a.value))throw new Error('The diagram contains an external link or source.')
   if(key==='style'||/url\s*\(/i.test(a.value))rejectCss(a.value)
  }
 }
}
function parseSvg(text:string):SVGSVGElement{
 if(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))throw new Error('External XML declarations are not allowed in diagram output.')
 const doc=new DOMParser().parseFromString(text,'image/svg+xml'),root=doc.documentElement
 if(doc.querySelector('parsererror')||root.namespaceURI!==SVG_NS||root.localName!=='svg')throw new Error('The preview is not a valid SVG diagram.')
 return root as unknown as SVGSVGElement
}
/** Refuse active/external output before and after independent sanitization. No SVG markup is
 * inserted into the app DOM; the result becomes an img Blob and a standalone download. */
export function sanitizeDiagram(raw:RawDiagram):RawDiagram{
 if(!validRawDiagram(raw))throw new Error('Invalid diagram preview result.')
 inspect(parseSvg(raw.svg))
 // A fresh instance is required because store.ts configures rich-text-specific sanitizer hooks.
 const purifier=makeDOMPurify(window)
 const cleaned=String(purifier.sanitize(raw.svg,{USE_PROFILES:{svg:true,svgFilters:true},FORBID_TAGS:[...banned],FORBID_ATTR:['src','srcdoc','srcset','poster','xml:base'],ALLOW_DATA_ATTR:true,ALLOW_ARIA_ATTR:true}))
 const root=parseSvg(cleaned)
 inspect(root)
 // Explicit intrinsic dimensions make export/rasterization independent of viewBox/100% sizing.
 root.setAttribute('xmlns',SVG_NS);root.setAttribute('width',String(raw.width));root.setAttribute('height',String(raw.height))
 return {...raw,svg:new XMLSerializer().serializeToString(root)}
}
export function safeDiagramFilename(name:string,ext:'svg'|'png'){
 return (name.trim().replace(/[\\/?<>:*|"\x00-\x1f]/g,'_').slice(0,120)||'flowchart')+'.'+ext
}
export function pngDimensions(width:number,height:number):{width:number,height:number}{
 const scale=Math.min(1,4096/width,4096/height,Math.sqrt(8000000/(width*height)))
 return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}
}
