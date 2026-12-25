import {stickyColour,type StickyColour} from '../features/sticky/sticky-palette'
import {derivedTitle} from '../features/sticky/sticky-text'
import {applyReadingNoteTheme,captureReadingNoteTheme,visibleReadingNoteInk,type ReadingNoteTheme} from '../features/notes/note-export-theme'
import type {Entry} from '../storage/store'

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
/** Light paper gets a muted ivory/sand tint; dark themes retain their
 * actual opaque reading surface. The stored individual card colours stay exact. */
export function stickyExportTheme(theme:ReadingNoteTheme):ReadingNoteTheme{
 const paper=theme.paper.slice(1).match(/../g)!.map(x=>parseInt(x,16))
 if(paper.every(n=>n>=180)){const warm=[244,236,221],mix=paper.map((n,i)=>Math.round((n+warm[i])/2).toString(16).padStart(2,'0')).join('');return {...theme,paper:'#'+mix}}
 return theme
}
export function stickyExportArticle(collectionTitle?:string,theme=captureReadingNoteTheme()){
 const article=applyReadingNoteTheme(document.createElement('article'),stickyExportTheme(theme));article.classList.add('sticky-export')
 if(collectionTitle){const header=document.createElement('header'),heading=document.createElement('h1'),pill=document.createElement('span');header.className='sticky-export-header';heading.textContent=collectionTitle;pill.className='sticky-export-type';pill.textContent='Sticky Notes';header.append(heading,pill);article.append(header)}
 else article.classList.add('sticky-export-individual')
 return article
}
export function stickyExportCard(body:HTMLElement,appearance:Appearance,row?:Entry){
 body.className='collection-export-row sticky-export-card';if(stickyWideBody(body))body.classList.add('sticky-export-wide')
 Object.assign(body.style,appearance,{borderRadius:'14px'})
 const title=row&&stickySavedTitle(row);if(title){const heading=document.createElement('h2');heading.className='sticky-authored-title';heading.textContent=title;body.prepend(heading)}
 return body
}

/** Only short plain-paper text is paired. Complex/tall cards retain the full
 * page width so neither images nor long authored blocks are compressed. */
export function stickyWideBody(body:HTMLElement){return (body.textContent??'').trim().length>420||body.children.length>6||!!body.querySelector('figure,img,table,pre,blockquote,li ul,li ol')||body.querySelectorAll('li').length>6}
export function stickySavedTitle(row:Entry){return row.name.trim()&&row.name.trim()!==derivedTitle(row.html??'')?row.name.trim():''}
function hexColour(value:string){if(/^#[0-9a-f]{6}$/i.test(value))return value;const m=/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(value);return m?'#'+m.slice(1).map(x=>Math.min(255,Number(x)).toString(16).padStart(2,'0')).join(''):''}
/** The headerless individual Sticky still proves actual saved card paper
 * and legible authored ink. Images are independently pixel-verified later. */
export function visibleStickyCardInk(data:Uint8ClampedArray,article:HTMLElement){
 const card=article.querySelector<HTMLElement>('.sticky-export-card');if(!card)return false
 const bg=hexColour(card.style.backgroundColor),ink=hexColour(card.style.color)
 if(!bg||!ink)return false
 if(visibleReadingNoteInk(data,bg,ink))return true
 if((card.textContent??'').trim()||!card.querySelector('img'))return false
 const rgb=bg.slice(1).match(/../g)!.map(n=>parseInt(n,16));let matches=0
 for(let i=0;i+3<data.length;i+=4)if(data[i+3]>=224&&Math.max(...rgb.map((n,j)=>Math.abs(n-data[i+j])))<=20&&++matches>=12)return true
 return false
}
export const STICKY_VISUAL_EXPORT_STYLE=`
article.note-export-themed.sticky-export{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:14px;padding:24px;font-size:11pt;line-height:1.52}
article.sticky-export>.sticky-export-header{grid-column:1/-1;display:block;padding:0 0 11px;border-bottom:1px solid var(--note-line);margin:0}
article.note-export-themed.sticky-export .sticky-export-header h1{color:var(--note-ink);font-size:23pt;line-height:1.25;margin:0 0 8px;letter-spacing:-.025em;overflow-wrap:anywhere}
.sticky-export-type{font-size:10pt;font-weight:650;display:inline-block;padding:4px 10px;border-radius:999px;background:var(--note-soft);color:var(--note-ink)}
article.note-export-themed.sticky-export>.sticky-export-card{display:flow-root;min-width:0;min-height:0;margin:0;padding:15px 17px;border-radius:14px;border-style:solid;border-width:1px;overflow-wrap:anywhere}
article.note-export-themed.sticky-export>.sticky-export-card:last-child{padding:15px 17px;margin:0;border-width:1px}
article.sticky-export>.sticky-export-wide,article.sticky-export-individual>.sticky-export-card{grid-column:1/-1}
article.sticky-export .sticky-export-card :is(h1,h2,h3,h4,h5,h6){color:inherit}
article.sticky-export .sticky-export-card>.sticky-authored-title{font-size:15pt;line-height:1.3;margin:0 0 10px}
article.sticky-export .sticky-export-card a{color:#1458a9}
article.sticky-export .sticky-export-card :is(code,pre,blockquote,th){background:#ffffff99;color:inherit;border-color:#68532340}
article.sticky-export .sticky-export-card pre code{background:none}
article.sticky-export .sticky-export-card figcaption{color:#514b3b}
article.sticky-export .sticky-export-card>:first-child{margin-top:0}
article.sticky-export .sticky-export-card>:last-child{margin-bottom:0}
@media(max-width:520px){article.note-export-themed.sticky-export{grid-template-columns:minmax(0,1fr);padding:16px;gap:10px}article.sticky-export>.sticky-export-card{grid-column:1/-1}}
`
