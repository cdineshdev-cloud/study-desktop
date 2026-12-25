/** Only committed learning text and explicitly tagged read-only previews.
 * UI controls, Finder names, draggable handles, hidden/private data and
 * editable controls remain controlled by their own native/application paths. */
export const readableTextSelector=':is(.rich,.term-details,.term-card h3,.term-trick-only,.collection-concept-card .collection-memory,.collection-prewrap,.collection-turn-face h3,.collection-extra,.sticky-collection-hit,.notes-reader-heading,.notes-linked-paper>strong,.collection-source-excerpt,.collection-code,.flow-collection-detail .collection-list-header h2,.collection-flow-card>h3,[data-study-readable])'
const excluded='button,input,textarea,select,[role=button],[contenteditable=true],[contenteditable=""],[hidden],[inert],[aria-hidden=true],[data-private],[data-sensitive],[data-clipboard-private]'
function asElement(target:EventTarget|null){return target instanceof Element?target:target instanceof Node?target.parentElement:null}
export function readableTextTarget(target:EventTarget|null){
 const el=asElement(target);return !!el?.closest(readableTextSelector)&&!el.closest(excluded)
}
export function hasReadableSelection(){
 const s=window.getSelection();return !!s&&!s.isCollapsed&&!!s.rangeCount&&!!s.toString()&&readableTextTarget(s.anchorNode)&&readableTextTarget(s.focusNode)
}

/** A prior explicit copy can leave a range selected in another paragraph.
 * Native selection only owns the current stationary hold if it covers its
 * actual screen point. Never mistake a stale range for fresh native handles. */
export function readableSelectionAtPoint(x:number,y:number){
 if(!hasReadableSelection())return false
 const range=window.getSelection()?.getRangeAt(0)
 return !!range&&[...range.getClientRects()].some(r=>x>=r.left-3&&x<=r.right+3&&y>=r.top-3&&y<=r.bottom+3)
}
/** Bounded fallback for trusted stationary touch when the browser did not
 * expose native long-press selection. Never selects hidden/control text. */
export function readWordAtPoint(target:HTMLElement,x:number,y:number){
 if(!target.isConnected||!readableTextTarget(target)||target.closest('a[href]'))return null
 const doc=document as Document&{caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node,offset:number}|null;caretRangeFromPoint?:(x:number,y:number)=>Range|null}
 const position=doc.caretPositionFromPoint?.(x,y),legacy=position?null:doc.caretRangeFromPoint?.(x,y)
 const node=position?.offsetNode??legacy?.startContainer,offset=position?.offset??legacy?.startOffset
 if(!(node instanceof Text)||offset===undefined||!readableTextTarget(node)||node.parentElement?.closest('a[href]')||!target.contains(node))return null
 const text=node.data;if(!text||text.length>65536)return null
 let from=-1,to=-1
 if(typeof Intl.Segmenter==='function'){
  for(const segment of new Intl.Segmenter(undefined,{granularity:'word'}).segment(text))if(segment.isWordLike&&segment.index<=offset&&offset<=segment.index+segment.segment.length){from=segment.index;to=from+segment.segment.length;break}
 }else for(const part of text.matchAll(/[\p{L}\p{N}\p{M}_]+/gu)){const start=part.index??0;if(start<=offset&&offset<=start+part[0].length){from=start;to=start+part[0].length;break}}
 if(from<0||to<=from)return null
 const range=document.createRange();range.setStart(node,from);range.setEnd(node,to)
 if(![...range.getClientRects()].some(r=>x>=r.left-2&&x<=r.right+2&&y>=r.top-2&&y<=r.bottom+2))return null
 const block=node.parentElement?.closest<HTMLElement>('p,h1,h2,h3,h4,h5,h6,li,pre,td,th')??target
 const blockText=readableTextTarget(block)&&!block.querySelector(excluded)?block.innerText:''
 return {range,word:text.slice(from,to),block,blockText}
}
