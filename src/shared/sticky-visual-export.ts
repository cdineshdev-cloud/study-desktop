import {stickyColour,type StickyColour} from '../features/sticky/sticky-palette'

/** A detached export uses only locally resolved, trusted card appearance,
 * never an interactive screenshot or wallpaper. Fallback paper shades mirror
 * the saved palette when the app stylesheet is unavailable (e.g. DOM tests). */
const paper:Record<StickyColour,string>={
 yellow:'#fff3aa',pink:'#ffd6e5',mint:'#d0f0d5',blue:'#d5e9ff',lavender:'#eadcff',peach:'#ffe0c2',coral:'#ffd1c8',
 rose:'#f5c5d7',lilac:'#e5c9f5',periwinkle:'#ccd5fa',sky:'#cceff9',aqua:'#c3eae7',sage:'#dfe7c4',lime:'#edf4bc',cream:'#f9e9d4',
}
type Appearance={backgroundColor:string;color:string;borderColor:string;borderRadius:string}
function opaquePaper(value:string,fallback:string){
 // A document has no live backdrop. Composite a translucent card over white
 // paper rather than capture the underlying app, wallpaper or private content.
 const channels=value.match(/^rgba?\(\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*(\d+(?:\.\d+)?))?\s*\)$/)
 if(!channels)return fallback
 const a=channels[4]===undefined?1:Number(channels[4]);if(a===0)return fallback
 return 'rgb('+channels.slice(1,4).map(x=>Math.round(Number(x)*a+255*(1-a))).join(', ')+')'
}
/** Snapshot appearance once at export invocation, including offscreen or
 * filtered saved rows. No authored body or metadata enters the live probe. */
export function stickyExportAppearance(colours:readonly (string|undefined)[]){
 const styles=new Map<StickyColour,Appearance>()
 const probe=document.createElement('article');probe.className='sticky-collection-paper';probe.inert=true;probe.setAttribute('aria-hidden','true')
 Object.assign(probe.style,{position:'fixed',left:'-10000px',top:'0',visibility:'hidden',pointerEvents:'none'})
 document.body.append(probe)
 try{for(const key of new Set(colours.map(stickyColour))){
  probe.dataset.colour=key
  const style=probe.ownerDocument.defaultView?.getComputedStyle(probe),styled=!!style?.getPropertyValue('--sticky-paper').trim()||style?.borderTopStyle==='solid',backgroundColor=opaquePaper(style?.backgroundColor??'',paper[key])
  styles.set(key,{backgroundColor,color:styled&&style?.color?style.color:'#302e20',borderColor:styled&&style?.borderTopColor?style.borderTopColor:'rgba(104, 83, 35, 0.25)',borderRadius:styled&&style?.borderRadius?style.borderRadius:'8px'})
 }}finally{probe.remove()}
 return (value?:string)=>styles.get(stickyColour(value))!
}
/** Only authored body goes to the document; file titles, link labels, dates
 * and colour names remain in storage and never become printed content. */
export function stickyExportArticle(){const article=document.createElement('article');article.className='sticky-export';return article}
export function stickyExportCard(body:HTMLElement,appearance:Appearance){body.className='collection-export-row sticky-export-card';Object.assign(body.style,appearance);return body}
