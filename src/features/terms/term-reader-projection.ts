/** Transient same-block text projection. Never mutates reader DOM or HTML. */
const blockSelector='address,article,aside,blockquote,div,dd,dt,h1,h2,h3,h4,h5,h6,li,p,section,td,th'
const excludedSelector='a,code,pre,button,input,textarea,select,script,style,svg,iframe,figure,br,[contenteditable],.editor-tools,.notes-linked-paper'
export type ReaderSegment={node:Text;from:number;to:number;sourceFrom?:number}
export type ReaderProjection={text:string;segments:ReaderSegment[]}
export function termReaderBlock(node:Text):HTMLElement|null{
 const el=node.parentElement
 if(!el||el.closest(excludedSelector))return null
 const host=el.closest<HTMLElement>('.notes-reading .rich,.concepts-collection .rich,.concepts-collection .collection-memory p,.concepts-collection .collection-prewrap,.concepts-collection .collection-concept-card h3')
 if(!host)return null
 const block=el.closest<HTMLElement>(blockSelector)
 return block&&host.contains(block)?block:host
}
/** Inline spans/emphasis can share a match; block, link, code, figure and BR
 * boundaries are hard separators. A large block is bounded for responsiveness. */
export function projectReaderBlock(block:HTMLElement,maxChars=20000):ReaderProjection|null{
 const parts:string[]=[],segments:ReaderSegment[]=[];let length=0
 const stack=Array.from(block.childNodes).reverse()
 const boundary=()=>{if(parts.at(-1)!=='\0'){parts.push('\0');length++}}
 while(stack.length){
  const node=stack.pop()!
  if(node instanceof Text){
   if(!node.data)continue
   if(termReaderBlock(node)!==block){boundary();continue}
   segments.push({node,from:length,to:length+node.data.length});parts.push(node.data);length+=node.data.length
  }else if(node instanceof Element){
   if(node.matches(excludedSelector)||node.matches(blockSelector)){boundary();continue}
   for(let i=node.childNodes.length-1;i>=0;i--)stack.push(node.childNodes[i])
  }
  if(length>maxChars)return null
 }
 return {text:parts.join(''),segments}
}
/** On-demand bounded projection near the pointer/selection when an unusually
 * large reader block exceeds the normal highlight budget. Walk only adjacent
 * inline text, never join across excluded or block boundaries. Trim clipped
 * edges at whitespace so the matcher cannot see a partial word/URL. */
export function projectReaderPoint(block:HTMLElement,target:Text,offset:number,radius=4096):ReaderProjection|null{
 if(termReaderBlock(target)!==block||offset<0||offset>target.data.length||radius<1)return null
 type Slice={node:Text;start:number;end:number}
 function gather(forward:boolean):{slices:Slice[];clipped:boolean}{
  const slices:Slice[]=[];let budget=radius,steps=4096,cursor:Node=target,first=true
  const step=():Text|null=>{
   while(cursor!==block&&steps>0){steps--;const sibling:Node|null=forward?cursor.nextSibling:cursor.previousSibling
    if(sibling){cursor=sibling;while(cursor instanceof Element){if(cursor.matches(excludedSelector)||cursor.matches(blockSelector))return null;const child:ChildNode|null=forward?cursor.firstChild:cursor.lastChild;if(!child)break;if(steps--<=0)return null;cursor=child}if(cursor instanceof Text&&cursor.data.length)return termReaderBlock(cursor)===block?cursor:null}
    else {const parent:Node|null=cursor.parentNode;if(!parent)return null;cursor=parent}
   }return null
  }
  while(budget>0){const text:Text|null=first?target:step();if(!text)return {slices:forward?slices:slices.reverse(),clipped:steps<=0};const bound=first?offset:(forward?0:text.data.length);first=false
   const start=forward?bound:Math.max(0,bound-budget),end=forward?Math.min(text.data.length,bound+budget):bound
   if(end>start){slices.push({node:text,start,end});budget-=end-start}
  }
  return {slices:forward?slices:slices.reverse(),clipped:true}
 }
 const left=gather(false),right=gather(true),slices=[...left.slices,...right.slices],merged:Slice[]=[]
 for(const slice of slices){const last=merged.at(-1);if(last?.node===slice.node&&last.end===slice.start)last.end=slice.end;else merged.push({...slice})}
 const text=merged.map(s=>s.node.data.slice(s.start,s.end)).join('');let from=0,to=text.length
 if(left.clipped){const space=text.search(/\s/u);if(space<0)return null;from=space+1}
 if(right.clipped){let space=text.length-1;while(space>=0&&!/\s/u.test(text[space]))space--;if(space<0)return null;to=space}
 if(to<=from)return null
 const segments:ReaderSegment[]=[];let position=0
 for(const slice of merged){const end=position+slice.end-slice.start,start=Math.max(position,from),stop=Math.min(end,to);if(stop>start)segments.push({node:slice.node,from:start-from,to:stop-from,sourceFrom:slice.start+start-position});position=end}
 const result={text:text.slice(from,to),segments}
 return readerOffset(result,target,offset)===undefined?null:result
}
export function readerOffset(p:ReaderProjection,node:Text,offset:number){
 const segment=p.segments.find(s=>s.node===node&&offset>=(s.sourceFrom??0)&&offset<=(s.sourceFrom??0)+s.to-s.from);return segment?segment.from+offset-(segment.sourceFrom??0):undefined
}
export function readerRange(p:ReaderProjection,from:number,to:number):Range|null{
 if(from<0||to<=from||to>p.text.length||p.text.slice(from,to).includes('\0'))return null
 const first=p.segments.find(s=>from>=s.from&&from<s.to),last=p.segments.find(s=>to>s.from&&to<=s.to)
 if(!first||!last)return null
 const range=document.createRange();range.setStart(first.node,from-first.from+(first.sourceFrom??0));range.setEnd(last.node,to-last.from+(last.sourceFrom??0));return range
}
