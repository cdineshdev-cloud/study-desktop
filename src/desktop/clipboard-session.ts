/** Session-only references and plain text. No persistence or binary content. */
export type Clip=Readonly<{id:number;key:string;kind:'files';ids:readonly string[];cut:boolean}|{id:number;key:string;kind:'text';text:string}|{id:number;key:string;kind:'image';assetId:string;name:string}>
const MAX_ITEMS=20,MAX_TEXT=64*1024,MAX_ITEM_TEXT=16*1024,MAX_FILES=128
// Bound both encoded text and possible JS UTF-16 storage; no unbounded encode.
const textCost=(text:string)=>Math.max(text.length*2,new TextEncoder().encode(text).byteLength)
export function createClipboardSession(library:()=>string){
 let key=library(),serial=0,history:readonly Clip[]=Object.freeze([]),fileId:number|undefined
 const busy=new Map<number,Clip>(),listeners=new Set<()=>void>()
 const notify=()=>{for(const fn of listeners)fn()}
 const update=(next:readonly Clip[])=>{history=Object.freeze([...next]);if(!history.some(x=>x.id===fileId))fileId=undefined;notify()}
 const reset=()=>{busy.clear();fileId=undefined;update([])}
 const check=()=>{const next=library();if(next!==key){key=next;reset()}}
 const push=(clip:Clip)=>{check();if(clip.key!==key)return false;let next=[clip,...history.filter(x=>!(x.kind==='files'&&x.cut))]
  while(next.length>MAX_ITEMS||next.reduce((n,x)=>n+(x.kind==='text'?textCost(x.text):0),0)>MAX_TEXT||next.reduce((n,x)=>n+(x.kind==='files'?x.ids.length:0),0)>MAX_FILES)next.pop()
  if(clip.kind==='files')fileId=clip.id;update(next);return true}
 const id=()=>++serial,snapshot=()=>history
 const find=(n:number)=>{check();return history.find(x=>x.id===n)}
 return {snapshot,resetIfLibraryChanged:check,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn)}},currentFile(){return history.find((x):x is Extract<Clip,{kind:'files'}>=>x.id===fileId&&x.kind==='files')},copyFiles(ids:readonly string[],cut=false){check();if(!ids.length||ids.length>MAX_FILES||ids.some(x=>!x||x.length>100))return false;return push(Object.freeze({id:id(),key,kind:'files',ids:Object.freeze([...new Set(ids)]),cut}))},copyText(text:string){check();return !!text.length&&text.length<=MAX_ITEM_TEXT/2&&textCost(text)<=MAX_ITEM_TEXT&&push(Object.freeze({id:id(),key,kind:'text',text}))},copyImage(assetId:string,name:string){check();return !!assetId&&assetId.length<=100&&push(Object.freeze({id:id(),key,kind:'image',assetId,name:name.slice(0,180)}))},remove(n:number){check();update(history.filter(x=>x.id!==n))},clear(){check();reset()},begin(n:number){const clip=find(n);if(!clip||busy.has(n))throw Error('Clipboard item unavailable or already pasting.');busy.set(n,clip);return clip},assertCurrent(clip:Clip){if(find(clip.id)!==clip||busy.get(clip.id)!==clip)throw Error('Clipboard changed. Select an item again.')},finish(clip:Clip,success:boolean){check();if(busy.get(clip.id)!==clip)return;busy.delete(clip.id);if(success&&clip.kind==='files'&&clip.cut)update(history.filter(x=>x!==clip))}}
}
