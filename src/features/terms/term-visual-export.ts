/** Detached committed Terms cards, with presentation captured from the active
 * app theme and no controls, date/file metadata or live wallpaper pixels. */
import {captureReadingNoteTheme,applyReadingNoteTheme,type ReadingNoteTheme} from '../notes/note-export-theme'
import {groupTermExtraNodes} from './term-extra-groups'
import type {CollectionExportRow} from '../../shared/collection-export'

type CardPaint={backgroundColor:string;color:string;borderColor?:string;borderRadius?:string;backgroundImage?:string,borderLeftColor?:string}
export type TermExportAppearance={theme:ReadingNoteTheme;card:CardPaint;head:CardPaint;memory:CardPaint;detail:CardPaint;label:string}
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls?:string,text?:string)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
function colorOn(value:string,fallback:string,background?:string){
 // Values come only from computed app CSS. Canvas resolves modern CSS
 // color() / color-mix() to sRGB and composites alpha without wallpaper.
 if(!value||value==='transparent')return fallback
 try{
  const c=document.createElement('canvas');c.width=c.height=1
  const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)return fallback
  ctx.fillStyle=background||fallback;ctx.fillRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1)
  const d=ctx.getImageData(0,0,1,1).data
  if(d[3]!==255)return fallback
  return '#'+[d[0],d[1],d[2]].map(x=>x.toString(16).padStart(2,'0')).join('')
 }catch{return fallback}
}
function paint(css:CSSStyleDeclaration,paper:string,ink:string,line:string):CardPaint{
 const backgroundColor=colorOn(css.backgroundColor,paper,paper)
 // Only locally generated gradient paint, not a user/wallpaper URL or arbitrary image.
 const gradient=css.backgroundImage
 const backgroundImage=gradient&&/^(?:radial|linear)-gradient\(/i.test(gradient)&&!/(?:url|image-set|@|[{};])/i.test(gradient)?gradient:undefined
 return {backgroundColor,color:colorOn(css.color,ink,backgroundColor),borderColor:colorOn(css.borderTopColor,line,backgroundColor),borderRadius:/^[\d.]+px$/.test(css.borderTopLeftRadius)?css.borderTopLeftRadius:'10px',backgroundImage}
}
export function captureTermExportAppearance():TermExportAppearance{
 const theme=captureReadingNoteTheme(),fallback={backgroundColor:theme.paper,color:theme.ink,borderColor:theme.line,borderRadius:'10px'}
 const card=el('article','term-card'),head=el('div','term-card-head'),details=el('div','term-details'),memory=el('section','term-memory term-study-group'),label=el('small',undefined,'Meaning')
 const normal=el('section','term-study-group');normal.append(label);head.append(el('h3',undefined,'Term'));memory.append(el('small',undefined,'Memory Trick'));details.append(normal,memory);card.append(head,details)
 card.setAttribute('aria-hidden','true');card.inert=true;Object.assign(card.style,{position:'fixed',left:'-10000px',top:'0',visibility:'hidden',pointerEvents:'none',width:'360px'})
 document.body.append(card)
 try{
  const c=getComputedStyle(card),h=getComputedStyle(head),m=getComputedStyle(memory),l=getComputedStyle(label)
  // DOM-only tests have no stylesheet/canvas. Use the same root palette safely.
  if(c.borderTopStyle!=='solid')return {theme,card:fallback,head:{...fallback,backgroundColor:theme.soft},memory:{...fallback,backgroundColor:theme.soft,borderLeftColor:theme.accent},detail:fallback,label:theme.muted}
  const cardStyle=paint(c,theme.paper,theme.ink,theme.line)
  return {theme,card:cardStyle,head:paint(h,cardStyle.backgroundColor,cardStyle.color,theme.line),memory:{...paint(m,theme.soft,cardStyle.color,theme.line),borderLeftColor:colorOn(m.borderLeftColor,theme.accent,theme.soft)},detail:paint(getComputedStyle(normal),cardStyle.backgroundColor,cardStyle.color,theme.line),label:colorOn(l.color,theme.muted,cardStyle.backgroundColor)}
 }finally{card.remove()}
}
export function termExportArticle(appearance:TermExportAppearance){
 const a=el('article','term-export');applyReadingNoteTheme(a,appearance.theme);return a
}
/** The sanitized prepared body is moved, not copied from the live card.
 * Explicit authored block boundaries remain available for long visual sheets. */
export function termExportCard(row:CollectionExportRow,body:HTMLElement,appearance:TermExportAppearance){
 const card=el('section','collection-export-row term-export-card');card.setAttribute('data-pdf-keep-together','')
 Object.assign(card.style,appearance.card)
 const header=el('header','term-export-head');header.setAttribute('data-pdf-keep-next','');Object.assign(header.style,appearance.head);header.append(el('h3',undefined,row.title));card.append(header)
 for(const f of row.fields??[]){
  if(!f.value.trim())continue
  const section=el('section',f.label==='Memory Trick'?'term-export-field term-export-memory term-study-group':'term-export-field term-study-group')
  section.setAttribute('data-pdf-keep-together','');Object.assign(section.style,f.label==='Memory Trick'?appearance.memory:appearance.detail)
  const label=el('small','term-export-label',f.label);label.setAttribute('data-pdf-keep-next','');label.style.color=appearance.label
  section.append(label,el('p',undefined,f.value));card.append(section)
 }
 // Every meaningful authored Extra block is retained; do not infer or delete
 // dictionary labels, whitespace, images, links or formatting based on text.
 if(body.textContent?.trim()||body.querySelector('figure,img,table,hr,input')){
  const label=el('small','term-export-label term-export-extra-label','Extra');label.setAttribute('data-pdf-keep-next','');label.style.color=appearance.label
  card.append(label)
  for(const group of Array.from(groupTermExtraNodes(body).childNodes)){
   if(group.nodeType===Node.TEXT_NODE&&!group.textContent?.trim())continue
   const block=el('div','term-export-extra-block');block.setAttribute('data-pdf-keep-together','');Object.assign(block.style,appearance.detail);block.append(group);card.append(block)
  }
 }
 return card
}
