import {measurePreparedArticle,VISUAL_EXPORT_MAX_HEIGHT} from '../notes/note-export'
/** Preserve card groups and identical detached theme on every sheet. Never
 * crop a card: long rows are split at safe authored block boundaries. */
export async function termVisualPages(article:HTMLElement,format:'pdf'|'png',signal:AbortSignal,stillCurrent:()=>boolean,maxOverride?:number){
 const check=()=>{signal.throwIfAborted();if(!stillCurrent())throw Error('Collection changed during export. Nothing was downloaded.')}
 const max=Math.min(maxOverride??VISUAL_EXPORT_MAX_HEIGHT,format==='pdf'?1100:VISUAL_EXPORT_MAX_HEIGHT),layout=await measurePreparedArticle(article);check()
 if(layout.height<=max)return [article]
 const rows=Array.from(article.children) as HTMLElement[]
 if(layout.blocks.length!==rows.length)throw Error('Terms export layout mismatch.')
 const limit=max-190,safe=VISUAL_EXPORT_MAX_HEIGHT-210,pages:HTMLElement[]=[]
 let page=article.cloneNode(false) as HTMLElement,used=0
 const flush=()=>{if(page.children.length){pages.push(page);page=article.cloneNode(false) as HTMLElement;used=0}}
 function append(node:HTMLElement,height:number){if(page.children.length&&used+height>limit)flush();page.append(node.cloneNode(true));used+=height}
 for(const [i,row] of rows.entries()){
  check();const r=layout.blocks[i],height=Math.ceil(r.bottom-r.top)+28
  if(height<=limit){append(row,height);continue}
  flush()
  const clone=row.cloneNode(true) as HTMLElement
  // A single Extra group can contain several authored paragraphs. Flatten
  // only its detached wrapper into cloned presentation boxes if oversized;
  // preserve each original child (including rich markup/images).
  const probe=article.cloneNode(false) as HTMLElement;probe.append(clone)
  const m=await measurePreparedArticle(probe,'article>.term-export-card>*');check()
  const original=Array.from(clone.children) as HTMLElement[]
  if(m.blocks.length!==original.length)throw Error('Terms card layout mismatch.')
  const units:{node:HTMLElement;height:number}[]=[]
  for(const [j,node] of original.entries()){
   const block=m.blocks[j],h=Math.ceil(block.bottom-block.top)+20
   if(h<=limit||!node.classList.contains('term-export-extra-block')){units.push({node,height:h});continue}
   const group=node.querySelector<HTMLElement>(':scope>.term-study-group')
   if(!group||!group.children.length){units.push({node,height:h});continue}
   const sub=await measurePreparedArticle(probe,'article>.term-export-card>*:nth-child('+(j+1)+')>.term-study-group>*');check()
   const children=Array.from(group.childNodes).filter(n=>n.nodeType!==Node.TEXT_NODE||!!n.textContent?.trim())
   if(children.some(n=>n.nodeType!==Node.ELEMENT_NODE)||children.length!==sub.blocks.length){units.push({node,height:h});continue}
   for(const [k,child] of children.entries()){
    const item=node.cloneNode(false) as HTMLElement,inner=group.cloneNode(false) as HTMLElement
    inner.append(child.cloneNode(true));item.append(inner)
    units.push({node:item,height:Math.ceil(sub.blocks[k].bottom-sub.blocks[k].top)+34})
   }
  }
  let card=row.cloneNode(false) as HTMLElement,cardHeight=0
  const flushCard=()=>{if(card.children.length){append(card,cardHeight+68);card=row.cloneNode(false) as HTMLElement;cardHeight=0}}
  for(const unit of units){
   if(unit.height>safe)throw Error('One Terms content block is too large for a safe visual export. Nothing was cropped; divide the block into smaller paragraphs.')
   if(card.children.length&&cardHeight+unit.height>limit-68)flushCard()
   card.append(unit.node.cloneNode(true));cardHeight+=unit.height
   if(cardHeight>limit-68)flushCard()
  }flushCard();flush()
 }
 flush()
 if(!pages.length||pages.length>150)throw Error('Too many Terms visual pages. Split the Terms file.')
 return pages
}
