/** Dedicated-worker OPFS compatibility writer. Only the explicitly supplied
 * random temporary file handle is opened. No directory operations or network.
 */
type SyncHandle={write:(data:Uint8Array<ArrayBuffer>,options:{at:number})=>number;truncate:(size:number)=>void;flush:()=>void;close:()=>void}
type SyncFile=FileSystemFileHandle&{createSyncAccessHandle?:()=>Promise<SyncHandle>}
export {}
type SyncWriterRequest={id:number;kind:'open'|'write'|'close'|'abort';file?:SyncFile;bytes?:Uint8Array<ArrayBuffer>}
type Reply={id:number;ok:true}|{id:number;ok:false;error:string;code?:string}
const scope=globalThis as typeof globalThis&{onmessage:((event:MessageEvent<SyncWriterRequest>)=>void)|null;postMessage:(value:Reply)=>void}
let file:SyncHandle|null=null,offset=0,queue=Promise.resolve()
scope.onmessage=event=>{
 const req=event.data
 if(!req||!Number.isSafeInteger(req.id))return
 queue=queue.then(async()=>{
  try{
   if(req.kind==='open'){
    if(file)throw Error('Temporary worker writer is already open')
    if(!req.file||typeof req.file.createSyncAccessHandle!=='function')throw new DOMException('OPFS sync writer is unsupported','NotSupportedError')
    const opened=await req.file.createSyncAccessHandle();file=opened;try{opened.truncate(0);offset=0}catch(e){file=null;opened.close();throw e}
   }else{
    if(!file)throw Error('Temporary worker writer is closed')
    if(req.kind==='write'){
     if(!(req.bytes instanceof Uint8Array)||req.bytes.length>4*1024*1024+65536)throw Error('Invalid temporary write chunk')
     let pos=0
     while(pos<req.bytes.length){const wrote=file.write(req.bytes.subarray(pos),{at:offset});if(!Number.isSafeInteger(wrote)||wrote<=0||wrote>req.bytes.length-pos)throw Error('OPFS sync writer returned a short/invalid write');offset+=wrote;pos+=wrote}
    }else if(req.kind==='close'){
     const active=file;file=null;try{active.flush()}finally{active.close()}
    }else if(req.kind==='abort'){
     const active=file;file=null;active.close() // owner deletes this partial file
    }else throw Error('Unknown temporary writer command')
   }
   scope.postMessage({id:req.id,ok:true})
  }catch(e){
   scope.postMessage({id:req.id,ok:false,error:e instanceof Error?e.message:'Temporary file write failed',code:e instanceof DOMException?e.name:undefined})
  }
 })
}
