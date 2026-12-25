import {title,type Entry} from '../../storage/store'
import type {CollectionExportRow} from '../../shared/collection-export'
export type ConceptExportContent={topic:string;memory:string;explanation:string}

/** Full committed concept, independent of current flashcard view or search. */
export async function buildConceptExportRow(row:Entry,{signal}:{signal:AbortSignal}):Promise<CollectionExportRow>{
 signal.throwIfAborted()
 if(row.type!=='concept')throw Error('Expected a saved concept.')
 return {id:row.id,title:title(row),concept:{topic:row.label??'',memory:row.trick??'',explanation:row.answer??''},richHtml:row.html??''}
}

/** Authored values only; create text nodes rather than interpolating HTML. */
export function appendConceptExportDetails(parent:HTMLElement,content:ConceptExportContent){
 for(const [value,style] of [[content.topic,'concept-export-topic'],[content.memory,'concept-export-memory'],[content.explanation,'concept-export-explanation']]){
  if(!value.trim())continue
  const p=document.createElement('p');p.className=style
  // Existing semantic fields have their real labels, never duplicate an
  // authored prefix or invent a value/field for empty content.
  const label=style==='concept-export-memory'?'Memory Trick':style==='concept-export-explanation'?'Explanation':''
  const hasLabel=style==='concept-export-memory'?/^\s*memory\s+trick\s*(?:[:—–-]|\n|$)/i.test(value):style==='concept-export-explanation'?/^\s*explanation\s*(?:[:—–-]|\n|$)/i.test(value):false
  if(label&&!hasLabel){const tag=document.createElement('span');tag.className='concept-export-label';tag.textContent=label;p.append(tag)}
  const text=document.createElement('span');text.className='concept-export-value';text.textContent=value;p.append(text)
  if(style==='concept-export-topic')p.setAttribute('data-pdf-keep-next','')
  if(style==='concept-export-memory')p.setAttribute('data-pdf-keep-together','')
  parent.append(p)
 }
}
/** Keep a short explicitly authored formula as a visual panel beside an
 * actual saved explanation. Only a direct, unambiguous heading plus a short
 * plain paragraph/pre is moved; arbitrary authored HTML stays untouched. */
export function arrangeConceptPanels(parent:HTMLElement,body:HTMLElement,content:ConceptExportContent){
 const details=document.createElement('div');appendConceptExportDetails(details,content)
 const explanation=details.querySelector<HTMLElement>('.concept-export-explanation')
 const children=Array.from(body.children)
 const first=children[0],value=children[1]
 const formula=first&&value&&/^H[1-6]$/.test(first.tagName)&&/^key formula:?$/i.test(first.textContent?.trim()??'')&&
  /^(P|PRE)$/.test(value.tagName)&&(value.textContent?.trim().length??0)>0&&(value.textContent?.length??0)<=320&&
  !value.querySelector('img,figure,table,svg,video,audio,input,iframe')&&
  Array.from(body.childNodes).every(n=>n.nodeType!==Node.TEXT_NODE||!n.textContent?.trim())
 if(explanation&&formula&&content.explanation.length<=320){
  const pair=document.createElement('div');pair.className='concept-export-panels'
  const box=document.createElement('section');box.className='concept-export-formula';box.append(first,value)
  explanation.replaceWith(pair);pair.append(explanation,box)
 }
 parent.append(...Array.from(details.children))
}
/** Prepared rich body already sanitized. Move authored topic outside the
 * body so it is a single pill; no generated subtitle or extra field. */
export function prepareConceptCard(article:HTMLElement,body:HTMLElement,content:ConceptExportContent){
 const block=document.createElement('section');block.className='note-export-entry collection-export-row concept-export-card'
 const heading=article.querySelector(':scope>h1')
 if(!heading)throw Error('Concept export title unavailable.')
 const topic=document.createElement('p');topic.className='concept-export-topic';topic.textContent=content.topic
 if(content.topic.trim()){topic.setAttribute('data-pdf-keep-next','');block.append(topic)}
 const details=document.createElement('div');arrangeConceptPanels(details,body,{...content,topic:''});body.prepend(...Array.from(details.children))
 block.append(heading,body);return block
}
/** Export fonts/geometry compiler accepts ordinary opaque RGB. Blend the
 * accent tints into the captured active paper once, keeping contrast. */
export function applyConceptExportPalette(article:HTMLElement){
 const token=(key:string,fallback:string)=>{const v=article.style.getPropertyValue(key).trim();return /^#[0-9a-f]{6}$/i.test(v)?v:fallback}
 const paper=token('--note-paper','#ffffff'),ink=token('--note-ink','#17243a')
 const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
 const hex=(values:number[])=>'#'+values.map(c=>Math.round(c).toString(16).padStart(2,'0')).join('')
 const l=(h:string)=>rgb(h).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0)
 const readable=(h:string)=>(Math.max(l(h),l(ink))+.05)/(Math.min(l(h),l(ink))+.05)>=4.5
 const mix=(color:string,amount:number)=>{const base=rgb(paper),blend=rgb(color);return hex(base.map((v,i)=>v*(1-amount)+blend[i]*amount))}
 const fill=(color:string,amount:number)=>{const blended=mix(color,amount);return readable(blended)?blended:paper}
 for(const [key,value] of Object.entries({topic:fill('#7c57c2',.15),'topic-line':mix('#7c57c2',.30),memory:fill('#e3a942',.15),'memory-line':mix('#bf8423',.36),formula:fill('#7c57c2',.10)}))article.style.setProperty('--concept-'+key,value)
 if(paper==='#ffffff'&&ink==='#17243a'){
  for(const [key,value] of Object.entries({soft:'#f8fafc',line:'#e2e8f0',ink:'#0f172a'}))article.style.setProperty('--note-'+key,value)
  for(const [key,value] of Object.entries({canvas:'#f3f6fb',topic:'#f5f3ff','topic-line':'#f5f3ff','topic-ink':'#6d28d9',memory:'#fffbeb','memory-line':'#f5d061','memory-ink':'#451a03',formula:'#f8fafc'}))article.style.setProperty('--concept-'+key,value)
 }
 return article
}
export const CONCEPT_EXPORT_STYLE=`
article.note-export-themed.concept-export{background:var(--concept-canvas,var(--note-soft,#e9eff6));color:var(--note-ink,#17243a);padding:24px 28px;font-size:11.5pt;line-height:1.56}
article.note-export-themed.concept-export>.concept-export-card,article.note-export-themed.concept-export>.concept-export-card:last-child{display:flow-root;min-width:0;border:1px solid var(--note-line,#d6dde4);border-radius:16px;background:var(--note-paper,#fff);padding:22px 26px;margin:0 0 16px;box-decoration-break:clone}
article.note-export-themed.concept-export>.concept-export-card:last-child{margin-bottom:0}
article.note-export-themed.concept-export>.concept-export-card>h1,article.note-export-themed.concept-export>h1{font-size:22pt;font-weight:750;line-height:1.23;margin:0 0 13px;color:inherit;letter-spacing:-.025em;break-after:avoid}
article.concept-export .concept-export-topic{display:table;max-width:100%;font-size:9.5pt;font-weight:650;line-height:1.4;padding:4px 11px;margin:0 0 9px;border-radius:14px;background:var(--concept-topic,#ebe6f6);color:var(--concept-topic-ink,var(--note-ink,#20232a));border:1px solid var(--concept-topic-line,#c7b7e3);white-space:pre-wrap;overflow-wrap:anywhere;break-after:avoid}
article.concept-export .note-export-body>.concept-export-memory,article.concept-export .concept-export-memory{border:1px solid var(--concept-memory-line,#e7c99d);border-inline-start:4px solid #d97706;border-radius:11px;background:var(--concept-memory,#fbf2e1);color:var(--concept-memory-ink,inherit);padding:13px 16px;margin:0 0 14px;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid}
article.concept-export .concept-export-explanation,article.concept-export .concept-export-formula{min-width:0;display:flow-root;margin:0 0 12px;white-space:pre-wrap;background:var(--note-soft,#eef2f6);border:1px solid var(--note-line,#d6dde4);border-radius:11px;padding:12px 14px;overflow-wrap:anywhere}
article.concept-export .concept-export-formula{background:var(--concept-formula,#f2eef9)}
article.concept-export .concept-export-formula>:first-child{margin-top:0;font-size:12pt}
article.concept-export .concept-export-formula>:last-child{margin-bottom:0}
article.concept-export .concept-export-panels{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin:0 0 12px;align-items:stretch;break-inside:avoid}
article.concept-export .concept-export-panels>*{margin:0}
article.concept-export .concept-export-label{display:block;font-size:9pt;font-weight:700;letter-spacing:.04em;margin:0 0 5px;color:inherit}
article.concept-export .concept-export-value{display:block;font-weight:inherit;white-space:pre-wrap}
article.concept-export .note-export-body>:last-child{margin-bottom:0}
article.note-export-themed.concept-export:has(>h1){background:var(--note-paper);padding:30px 36px}
@media print{
 article.note-export-themed.concept-export{padding:12px}
 article.concept-export>.concept-export-card{break-inside:auto;page-break-inside:auto;box-decoration-break:clone}
 article.concept-export>.concept-export-card>h1,article.concept-export .concept-export-topic{break-after:avoid-page;page-break-after:avoid}
}
`
