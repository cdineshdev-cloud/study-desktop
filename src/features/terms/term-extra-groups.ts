import {clean} from '../../storage/store'
/** Only recognize explicit, authored label boundaries at top level. The
 * entire original node (label, punctuation, inline HTML, links, media) is
 * retained; no text is rewritten, moved across labels, inferred or saved. */
function authoredLabel(node:Node){
 if(!(node instanceof HTMLElement)||!/^(P|H[1-6]|DIV)$/.test(node.tagName))return false
 const text=node.textContent?.trimStart()??''
 if(!text)return false
 const label='(?:Tamil(?: meaning)?|தமிழ்|English(?: meaning)?|Meaning|Definition|Examples?|Synonyms?|Antonyms?|Memory(?: Trick)?|Pronunciation|Part of Speech)'
 return new RegExp('^'+label+'\\s*:', 'i').test(text)||(/^H[1-6]$/.test(node.tagName)&&new RegExp('^'+label+'\\s*$', 'i').test(text.trim()))
}
/** Detached semantic wrapper. Unlabelled content remains one ordinary group;
 * no label is invented for it. Plain text and nested structures stay intact. */
export function groupTermExtraNodes(body:ParentNode){
 const fragment=document.createDocumentFragment()
 let group:HTMLDivElement|undefined
 for(const node of Array.from(body.childNodes)){
  if(node.nodeType===Node.TEXT_NODE&&!node.textContent?.trim()){if(group)group.append(node);else fragment.append(node);continue}
  if(!group||authoredLabel(node)){group=document.createElement('div');group.className='term-study-group';fragment.append(group)}
  group.append(node)
 }
 return fragment
}
export function groupedTermExtraHtml(html:string){
 const template=document.createElement('template');template.innerHTML=clean(html)
 const fragment=groupTermExtraNodes(template.content)
 return Array.from(fragment.childNodes).filter((n):n is HTMLDivElement=>n.nodeType===Node.ELEMENT_NODE).map(group=>group.innerHTML)
}
