export type TermDefinition={id:string;text:string;meaning:string;trick:string;path:string}
export type TermMatch={from:number;to:number;definitions:TermDefinition[]}
type Trie={next:Map<string,Trie>;defs?:TermDefinition[]}
const node=():Trie=>({next:new Map()})
const word=(s:string|undefined)=>!!s&&/[\p{L}\p{N}\p{M}_]/u.test(s)
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'})
/** Preserve UTF-16 source offsets through NFC/case normalization and whitespace. */
function projection(text:string){
 const chars:string[]=[],starts:number[]=[],ends:number[]=[]
 for(const {segment,index} of segmenter.segment(text)){
  const normalized=segment.normalize('NFC').toLowerCase()
  for(const c of normalized){
   if(/\s/u.test(c)&&chars.at(-1)===' '){ends[ends.length-1]=index+segment.length;continue}
   chars.push(/\s/u.test(c)?' ':c);starts.push(index);ends.push(index+segment.length)
  }
 }
 return {chars,starts,ends}
}
export function addTerm(root:Trie,entry:TermDefinition){
 if(entry.text.includes('\0')||entry.text.length>4096)return
 const p=projection(entry.text.trim());if(!p.chars.length||p.chars.length>512)return
 let cursor=root;for(const c of p.chars){let next=cursor.next.get(c);if(!next){next=node();cursor.next.set(c,next)}cursor=next}
 ;(cursor.defs??=[]).push(entry)
}
export function buildTermIndex(entries:readonly TermDefinition[]){
 const root=node();for(const entry of entries)addTerm(root,entry);return root
}
export function matchTerms(text:string,index:Trie,maxMatches=1000):TermMatch[]{
 if(!text||!index.next.size)return []
 const {chars,starts,ends}=projection(text),matches:TermMatch[]=[]
 // Do not decorate addresses or URLs, including URL substrings.
 const urls=[...text.matchAll(/(?:https?:\/\/|www\.|mailto:)[^\s<>"']+|[\p{L}\p{N}.+_-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu)].map(m=>({from:m.index,to:m.index+m[0].length}))
 let u=0
 for(let i=0;i<chars.length&&matches.length<maxMatches;i++){
  if(word(chars[i])&&word(chars[i-1]))continue
  let t=index,best:TermMatch|undefined,end=i
  for(let j=i;j<chars.length&&j-i<512;j++){
   const next=t.next.get(chars[j]);if(!next)break;t=next
   if(t.defs&&!(word(chars[j])&&word(chars[j+1]))){best={from:starts[i],to:ends[j],definitions:t.defs};end=j}
  }
  if(!best)continue
  while(u<urls.length&&urls[u].to<=best.from)u++
  if(urls[u]&&urls[u].from<best.to)continue
  matches.push(best);i=end
 }
 return matches
}
