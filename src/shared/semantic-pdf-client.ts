import type {SemanticPdfDocument} from './semantic-pdf-model'
/** No raster fallback. A failed or cancelled worker never returns a partial PDF. */
export function renderSelectablePdf(document:SemanticPdfDocument,signal=new AbortController().signal):Promise<Uint8Array>{
 signal.throwIfAborted()
 return new Promise((resolve,reject)=>{
  let worker:Worker|undefined,timer:ReturnType<typeof setTimeout>|undefined,finished=false,posted=false
  const cleanup=()=>{if(timer!==undefined)clearTimeout(timer);worker?.terminate();signal.removeEventListener('abort',abort)}
  const fail=(error:unknown)=>{if(finished)return;finished=true;cleanup();reject(error)}
  const abort=()=>fail(signal.reason??new DOMException('PDF export cancelled.','AbortError'))
  try{worker=new Worker(new URL('./semantic-pdf-worker.js',import.meta.url),{type:'module',name:'study-semantic-pdf'})}catch{fail(Error('Selectable PDF rendering needs local worker support. No PDF was downloaded.'));return}
  signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return}
  timer=setTimeout(()=>fail(Error('Selectable PDF rendering exceeded its safe time limit. Split the document and retry. Nothing was downloaded.')),120_000)
  worker.onmessage=({data}:MessageEvent<{ok?:boolean;ready?:boolean;bytes?:ArrayBuffer;error?:string}>)=>{
   if(finished)return
   if(data?.ready===true){if(!posted){posted=true;try{worker!.postMessage(document)}catch(error){fail(error)}}return}
   if(!data?.ok||!(data.bytes instanceof ArrayBuffer)){fail(Error(data?.error||'Local selectable PDF rendering failed.'));return}
   const bytes=new Uint8Array(data.bytes);if(bytes.length<8||new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-'){fail(Error('Worker returned an invalid PDF.'));return}
   finished=true;cleanup();resolve(bytes)
  }
  worker.onerror=()=>fail(Error('The local selectable PDF worker failed. Nothing was downloaded.'))
  worker.onmessageerror=()=>fail(Error('The local selectable PDF worker response was invalid.'))
 })
}
