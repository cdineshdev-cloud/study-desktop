/** Detached, theme-aware Terms study card. The renderer consumes only the
 * committed fields and sanitized prepared rich body, never a live screenshot
 * or an invented explanation/topic. */
import {captureReadingNoteTheme,applyReadingNoteTheme} from '../notes/note-export-theme'
import {groupTermExtraNodes,termExportGroupRole} from './term-extra-groups'
import type {CollectionExportRow} from '../../shared/collection-export'

import {termExportPalette,type TermExportAppearance} from './term-export-palette'
export type {TermExportAppearance} from './term-export-palette'
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls?:string,text?:string)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
export function captureTermExportAppearance(){return termExportPalette(captureReadingNoteTheme(),document.documentElement.dataset.theme??'System')}
export function termExportArticle(appearance:TermExportAppearance){
 const a=el('article','term-export');applyReadingNoteTheme(a,{...appearance.theme,paper:appearance.canvas})
 a.style.setProperty('--term-code-bg',appearance.code.backgroundColor);a.style.setProperty('--term-code-ink',appearance.code.color)
 return a
}
const meaningful=(n:Node)=>n.nodeType!==Node.TEXT_NODE||!!n.textContent?.trim()
/** Extract only a concise explicit authored Tamil-meaning/explanation group.
 * Move the entire original DOM (including labels and rich inline markup);
 * ambiguous or complex groups stay in Extra, unchanged. */
function smallExplicitGroup(group:HTMLElement,max:number){
 const content=group.textContent?.trim()??''
 const elements=Array.from(group.childNodes).filter(meaningful)
 return content.length>0&&content.length<=max&&elements.length<=2&&!group.querySelector('figure,img,table,pre,code,ul,ol,blockquote,hr,input,a')
}
function panel(group:HTMLElement,appearance:TermExportAppearance,role:ReturnType<typeof termExportGroupRole>){
 const block=el('section','term-export-extra-block');block.setAttribute('data-pdf-keep-together','')
 Object.assign(block.style,role==='formula'||role==='unit'||role==='code'?appearance.code:appearance.detail)
 if(role==='formula'||role==='unit'||role==='code')block.classList.add('term-export-formula')
 if(role==='tamilExplanation')block.classList.add('term-export-explanation')
 block.append(group);return block
}
function field(label:string,value:string,appearance:TermExportAppearance){
 const memory=label==='Memory Trick',section=el('section',memory?'term-export-field term-export-memory term-study-group':'term-export-field term-study-group')
 section.setAttribute('data-pdf-keep-together','');Object.assign(section.style,memory?appearance.memory:appearance.detail)
 const title=el('small','term-export-label',memory?'★ '+label:label);title.setAttribute('data-pdf-keep-next','');title.style.color=memory?appearance.memoryLabel:appearance.label
 section.append(title,el('p',undefined,value));return section
}
/** Commit-preserving hierarchy: topic/type → title → optional explicit Tamil
 * subtitle → meaning/explanation → memory hook → remaining authored groups. */
export function termExportCard(row:CollectionExportRow,body:HTMLElement,appearance:TermExportAppearance){
 const card=el('section','collection-export-row term-export-card');card.setAttribute('data-pdf-keep-together','');Object.assign(card.style,appearance.card)
 const header=el('header','term-export-head');header.setAttribute('data-pdf-keep-next','');Object.assign(header.style,appearance.head)
 const topic='termCategory' in row&&row.termCategory===true?row.group?.trim():undefined
 const pill=el('div','term-export-pill',(topic?topic+' · ':'')+'Term Card');Object.assign(pill.style,appearance.pill);header.append(pill,el('h3',undefined,row.title));card.append(header)
 const groups=Array.from(groupTermExtraNodes(body,true).childNodes).filter(meaningful)
 let subtitle:HTMLElement|undefined,explanation:HTMLElement|undefined
 for(const node of groups){if(!(node instanceof HTMLElement))continue;const role=termExportGroupRole(node)
  if(!subtitle&&role==='tamilMeaning'&&smallExplicitGroup(node,280))subtitle=node
  else if(!explanation&&role==='tamilExplanation'&&smallExplicitGroup(node,700))explanation=node
 }
 if(subtitle){const sub=el('div','term-export-subtitle');sub.append(subtitle);header.append(sub)}
 const fields=(row.fields??[]).filter(f=>!!f.value.trim()),meaning=fields.find(f=>f.label==='Meaning')
 if(meaning&&explanation&&meaning.value.length<=700){
  const pair=el('div','term-export-meaning-pair');pair.setAttribute('data-pdf-keep-together','')
  pair.append(field(meaning.label,meaning.value,appearance),panel(explanation,appearance,'tamilExplanation'));card.append(pair)
 }else{
  if(meaning)card.append(field(meaning.label,meaning.value,appearance))
  if(explanation)card.append(panel(explanation,appearance,'tamilExplanation'))
 }
 for(const f of fields){if(f===meaning)continue;card.append(field(f.label,f.value,appearance))}
 const remainder=groups.filter(node=>node!==subtitle&&node!==explanation)
 if(remainder.length){
  if(remainder.some(node=>!(node instanceof HTMLElement)||!['formula','code','unit'].includes(termExportGroupRole(node)))){const label=el('small','term-export-label term-export-extra-label','Extra');label.setAttribute('data-pdf-keep-next','');label.style.color=appearance.label;card.append(label)}
  for(let i=0;i<remainder.length;i++){
   const node=remainder[i],group=node instanceof HTMLElement?node:el('div','term-study-group');if(group!==node)group.append(node)
   const role=termExportGroupRole(group),next=remainder[i+1]
   // Join only neighboring explicit formula/code and unit information that
   // really exists. Each original authored node is moved intact.
   if((role==='formula'||role==='code')&&next instanceof HTMLElement&&termExportGroupRole(next)==='unit'&&
     (group.textContent?.length??0)<=500&&(next.textContent?.length??0)<=120&&!group.querySelector('img,figure,table')&&!next.querySelector('img,figure,table')){
    const strip=el('section','term-export-extra-block term-export-formula term-export-formula-pair');strip.setAttribute('data-pdf-keep-together','');Object.assign(strip.style,appearance.code)
    next.classList.add('term-export-unit');strip.append(group,next);card.append(strip);i++;continue
   }
   card.append(panel(group,appearance,role))
  }
 }
 return card
}
