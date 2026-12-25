import {clean} from '../../storage/store'
/** Only recognize explicit, authored label boundaries at top level. The
 * entire original node (label, punctuation, inline HTML, links, media) is
 * retained; no text is rewritten, moved across labels, inferred or saved. */
function authoredLabel(node:Node,exportOnly=false){
 if(!(node instanceof HTMLElement)||!/^(P|H[1-6]|DIV)$/.test(node.tagName))return false
 const text=node.textContent?.trimStart()??''
 if(!text)return false
 // Export-only: a real rich-text heading is already an explicit author
 // boundary, regardless of language or label vocabulary. A short leading
 // bold label with a colon (inside or immediately after the mark) is also
 // explicit. Do not infer groups from arbitrary unmarked prose or move its
 // following paragraphs, images, list, tables, links or code.
 if(exportOnly){
  if(/^H[1-6]$/.test(node.tagName))return true
  const first=Array.from(node.childNodes).find(n=>n.nodeType!==Node.TEXT_NODE||!!n.textContent?.trim())
  if(first instanceof HTMLElement&&/^(STRONG|B)$/.test(first.tagName)){
   const name=first.textContent?.trim()??''
   if(name&&name.length<=80&&!/[\r\n]/.test(name)&&!first.querySelector('a,img,figure,table,pre,code')){
    const colonInside=/[:：]$/.test(name),tail=first.nextSibling
    const colonAfter=tail?.nodeType===Node.TEXT_NODE&&/^\s*[:：]/.test(tail.textContent??'')
    if(colonInside||colonAfter)return true
   }
  }
 }
 const label=exportOnly?'(?:Tamil(?: meaning| explanation)?|தமிழ்(?: பொருள்| அர்த்தம்| விளக்கம்)?|English(?: meaning)?|Meaning|Definition|Examples?|Synonyms?|Antonyms?|Memory(?: Trick)?|Pronunciation|Part of Speech|Formula|SI Unit|Units?)':'(?:Tamil(?: meaning)?|தமிழ்|English(?: meaning)?|Meaning|Definition|Examples?|Synonyms?|Antonyms?|Memory(?: Trick)?|Pronunciation|Part of Speech)'
 return new RegExp('^'+label+'\\s*:', 'i').test(text)||(/^H[1-6]$/.test(node.tagName)&&new RegExp('^'+label+'\\s*$', 'i').test(text.trim()))
}
/** Detached semantic wrapper. Unlabelled content remains one ordinary group;
 * no label is invented for it. Plain text and nested structures stay intact. */
export function groupTermExtraNodes(body:ParentNode,exportOnly=false){
 const fragment=document.createDocumentFragment()
 let group:HTMLDivElement|undefined
 for(const node of Array.from(body.childNodes)){
  if(node.nodeType===Node.TEXT_NODE&&!node.textContent?.trim()){if(group)group.append(node);else fragment.append(node);continue}
  if(!group||authoredLabel(node,exportOnly)||exportOnly&&node instanceof HTMLElement&&node.tagName==='PRE'){group=document.createElement('div');group.className='term-study-group';fragment.append(group)}
  group.append(node)
  if(exportOnly&&node instanceof HTMLElement&&node.tagName==='PRE')group=undefined
 }
 return fragment
}
export function groupedTermExtraHtml(html:string){
 const template=document.createElement('template');template.innerHTML=clean(html)
 const fragment=groupTermExtraNodes(template.content)
 return Array.from(fragment.childNodes).filter((n):n is HTMLDivElement=>n.nodeType===Node.ELEMENT_NODE).map(group=>group.innerHTML)
}

/** Explicit authored labels only; never infer language/topic/formula from
 * unlabelled prose. Used only for export presentation. */
export function termExportGroupRole(group:HTMLElement):'tamilMeaning'|'tamilExplanation'|'formula'|'unit'|'code'|'ordinary'{
 const first=Array.from(group.childNodes).find(n=>n.nodeType!==Node.TEXT_NODE||!!n.textContent?.trim())
 if(!(first instanceof HTMLElement))return 'ordinary'
 if(first.tagName==='PRE')return 'code'
 const text=first.textContent?.trim()??'',heading=/^H[1-6]$/.test(first.tagName)
 const matches=(label:string)=>new RegExp('^'+label+'\\s*:', 'i').test(text)||(heading&&new RegExp('^'+label+'\\s*$', 'i').test(text))
 if(matches('(?:Tamil(?: meaning)?|தமிழ்(?: பொருள்| அர்த்தம்)?)'))return 'tamilMeaning'
 if(matches('(?:Tamil explanation|தமிழ் விளக்கம்)'))return 'tamilExplanation'
 if(matches('Formula'))return 'formula'
 if(matches('(?:SI Unit|Units?)'))return 'unit'
 return 'ordinary'
}
