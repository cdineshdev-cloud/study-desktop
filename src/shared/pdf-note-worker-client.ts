import type {ImagePdfNote} from './pdf-note-assembler'
import type {VisualPdfLink} from './pdf-note-links'
type Command={kind:'begin';title:string}|{kind:'page';buffer:ArrayBuffer;links?:readonly VisualPdfLink[]}|{kind:'finish'}
type Reply={id:number;ok:true;buffer?:ArrayBuffer}|{id:number;ok:false;error:string}
export type PdfNoteClient={begin:(title:string)=>Promise<void>;page:(buffer:ArrayBuffer,links?:readonly VisualPdfLink[])=>Promise<void>;finish:()=>Promise<ArrayBuffer>;dispose:()=>void}
const TIMEOUT=60_000
/** Worker transfer is one PNG page at a time, then one finished PDF. Abort
 * immediately terminates the isolated assembler rather than waiting for PDF
 * compression. No HTML, credentials, or storage handles cross this channel. */
export function createPdfNoteClient(signal:AbortSignal):PdfNoteClient{
 signal.throwIfAborted()
 let worker:Worker|undefined
 if(typeof Worker==='function')try{worker=new Worker(new URL('./pdf-note-worker.js',import.meta.url),{type:'module',name:'study-note-pdf'})}catch{/* Compatibility path below if Worker creation is unavailable. */}
 if(!worker){
  let note:ImagePdfNote|undefined,disposed=false
  const check=()=>{signal.throwIfAborted();if(disposed)throw Error('PDF assembly stopped.')}
  const dispose=()=>{disposed=true;note=undefined;signal.removeEventListener('abort',dispose)}
  signal.addEventListener('abort',dispose,{once:true})
  return {async begin(title){check();const {ImagePdfNote}=await import('./pdf-note-assembler');check();const next=await ImagePdfNote.create(title);check();note=next},
   async page(buffer,links){check();if(!note)throw Error('No image-based PDF is being prepared.');await note.addPage(buffer,links);check()},
   async finish(){check();if(!note)throw Error('No image-based PDF is being prepared.');const bytes=await note.finish();check();note=undefined;return bytes},dispose}
 }
 let closed=false,serial=0,pending:{id:number;resolve:(value?:ArrayBuffer)=>void;reject:(error:unknown)=>void;timer:ReturnType<typeof setTimeout>}|undefined
 const stop=(error:unknown)=>{
  if(closed)return;closed=true;signal.removeEventListener('abort',aborted);worker?.terminate()
  if(pending){clearTimeout(pending.timer);pending.reject(error);pending=undefined}
 }
 const aborted=()=>stop(signal.reason??new DOMException('Export cancelled','AbortError'))
 signal.addEventListener('abort',aborted,{once:true})
 worker.onmessage=(event:MessageEvent<Reply>)=>{
  const reply=event.data;if(!pending||reply?.id!==pending.id)return
  const p=pending;pending=undefined;clearTimeout(p.timer)
  if(reply.ok)p.resolve(reply.buffer)
  else{p.reject(Error(reply.error));stop(Error(reply.error))}
 }
 worker.onerror=()=>stop(Error('Local PDF worker failed. Nothing was exported.'))
 worker.onmessageerror=()=>stop(Error('Local PDF worker response was invalid. Nothing was exported.'))
 const send=(command:Command)=>new Promise<ArrayBuffer|undefined>((resolve,reject)=>{
  if(closed||signal.aborted){reject(signal.reason??Error('PDF worker stopped.'));return}
  if(pending){reject(Error('PDF worker is already processing a page.'));return}
  const id=++serial,timer=setTimeout(()=>stop(Error('Local PDF assembly exceeded its safe time limit.')),TIMEOUT)
  pending={id,resolve,reject,timer}
  try{worker!.postMessage({...command,id},command.kind==='page'?[command.buffer]:[])}catch(error){stop(error)}
 })
 return {async begin(title){await send({kind:'begin',title})},async page(buffer,links){await send({kind:'page',buffer,links})},
  async finish(){const bytes=await send({kind:'finish'});if(!(bytes instanceof ArrayBuffer))throw Error('PDF worker returned no PDF bytes.');return bytes},
  dispose:()=>stop(Error('PDF assembly stopped.'))}
}
