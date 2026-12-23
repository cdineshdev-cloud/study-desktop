/** Transient same-block text projection. Never mutates reader DOM or HTML. */
const blockSelector='address,article,aside,blockquote,div,dd,dt,h1,h2,h3,h4,h5,h6,li,p,section,td,th'
const excludedSelector='a,code,pre,button,input,textarea,select,script,style,svg,iframe,figure,br,[contenteditable],.editor-tools,.notes-linked-paper'
export type ReaderSegment={node:Text;from:number;to:number}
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
export function readerOffset(p:ReaderProjection,node:Text,offset:number){
 const segment=p.segments.find(s=>s.node===node);return segment&&offset>=0&&offset<=node.data.length?segment.from+offset:undefined
}
export function readerRange(p:ReaderProjection,from:number,to:number):Range|null{
 if(from<0||to<=from||to>p.text.length||p.text.slice(from,to).includes('\0'))return null
 const first=p.segments.find(s=>from>=s.from&&from<s.to),last=p.segments.find(s=>to>s.from&&to<=s.to)
 if(!first||!last)return null
 const range=document.createRange();range.setStart(first.node,from-first.from);range.setEnd(last.node,to-last.from);return range
}
