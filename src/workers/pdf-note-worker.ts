import {ImagePdfNote} from '../shared/pdf-note-assembler'
import type {VisualPdfLink} from '../shared/pdf-note-links'

type Job={id:number;kind:'begin';title:string}|{id:number;kind:'page';buffer:ArrayBuffer;links?:readonly VisualPdfLink[]}|{id:number;kind:'finish'}
type Reply={id:number;ok:true;buffer?:ArrayBuffer}|{id:number;ok:false;error:string}
const scope=globalThis as typeof globalThis&{onmessage:((e:MessageEvent<Job>)=>void)|null;postMessage:(r:Reply,transfer?:Transferable[])=>void}
let note:ImagePdfNote|undefined,busy=false
scope.onmessage=async e=>{
 const job=e.data
 if(!job||!Number.isSafeInteger(job.id))return
 if(busy){scope.postMessage({id:job.id,ok:false,error:'PDF worker is already processing an image page.'});return}
 busy=true
 try{
  if(job.kind==='begin'){
   if(note||typeof job.title!=='string'||job.title.length>1000)throw Error('Invalid image-based PDF start.')
   note=await ImagePdfNote.create(job.title);scope.postMessage({id:job.id,ok:true})
  }else if(job.kind==='page'){
   if(!note||!(job.buffer instanceof ArrayBuffer))throw Error('Invalid image-based PDF page.')
   await note.addPage(job.buffer,job.links);scope.postMessage({id:job.id,ok:true})
  }else if(job.kind==='finish'){
   if(!note)throw Error('No image-based PDF is being prepared.')
   const buffer=await note.finish();note=undefined;scope.postMessage({id:job.id,ok:true,buffer},[buffer])
  }else throw Error('Unknown PDF worker action.')
 }catch(error){
  note=undefined;scope.postMessage({id:job.id,ok:false,error:(error instanceof Error?error.message:String(error)).slice(0,1000)})
 }finally{busy=false}
}
