import {assembleSemanticPdf} from '../shared/semantic-pdf-engine'
import type {SemanticPdfDocument} from '../shared/semantic-pdf-model'
const scope=globalThis as typeof globalThis&{onmessage:((e:MessageEvent<SemanticPdfDocument>)=>void)|null;postMessage:(r:{ok?:boolean;ready?:boolean;bytes?:ArrayBuffer;error?:string},t?:Transferable[])=>void}
let busy=false
scope.onmessage=async({data})=>{if(busy){scope.postMessage({ok:false,error:'The selectable PDF worker already has a document.'});return}busy=true;try{const bytes=await assembleSemanticPdf(data),buffer=bytes.buffer instanceof ArrayBuffer&&bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:new Uint8Array(bytes).buffer;scope.postMessage({ok:true,bytes:buffer},[buffer])}catch(error){scope.postMessage({ok:false,error:(error instanceof Error?error.message:String(error)).slice(0,1000)})}}

scope.postMessage({ready:true})
