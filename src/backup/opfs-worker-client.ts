type Reply={id:number;ok:true}|{id:number;ok:false;error:string;code?:string}
export type TemporaryWritable={write:(data:BufferSource|Blob|string)=>Promise<void>;close:()=>Promise<void>;abort:(reason?:unknown)=>Promise<void>}
/** A local, file-handle-scoped fallback when OPFS createWritable is absent.
 * Worker transfers are at most one archive frame (+small header/marker).
 */
export async function syncWorkerWritable(handle:FileSystemFileHandle):Promise<TemporaryWritable>{
 if(typeof Worker!=='function')throw new DOMException('OPFS sync worker unsupported','NotSupportedError')
 let worker:Worker|undefined,closed=false,serial=0
 const pending=new Map<number,{resolve:()=>void;reject:(e:unknown)=>void}>()
 const stop=(error:unknown=Error('Temporary file worker stopped'))=>{
  if(closed)return;closed=true;worker?.terminate();for(const p of pending.values())p.reject(error);pending.clear()
 }
 const send=(kind:'open'|'write'|'close'|'abort',bytes?:Uint8Array<ArrayBuffer>)=>new Promise<void>((resolve,reject)=>{
  if(closed){reject(Error('Temporary file worker is closed'));return}
  const id=++serial;pending.set(id,{resolve,reject})
  try{worker!.postMessage({id,kind,file:kind==='open'?handle:undefined,bytes},bytes?[bytes.buffer]:[])}catch(e){pending.delete(id);reject(e)}
 })
 try{
  worker=new Worker(new URL('./opfs-writer-worker.js',import.meta.url),{type:'module',name:'study-opfs-backup-writer'})
  worker.onmessage=(event:MessageEvent<Reply>)=>{const r=event.data,p=pending.get(r?.id);if(!p)return;pending.delete(r.id);if(r.ok)p.resolve();else p.reject(r.code?new DOMException(r.error,r.code):Error(r.error))}
  worker.onerror=()=>stop(Error('Temporary file worker failed.'))
  worker.onmessageerror=()=>stop(Error('Temporary file worker response could not be decoded.'))
  let timer:ReturnType<typeof setTimeout>|undefined
  try{await Promise.race([send('open'),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Temporary file worker did not start')),20000)})])}finally{if(timer)clearTimeout(timer)}
  return {
   async write(value){
    const cap=4*1024*1024+65536
    const inputSize=typeof value==='string'?value.length:value instanceof Blob?value.size:value.byteLength
    if(inputSize>cap)throw Error('Temporary worker write exceeds bounded frame size')
    const bytes=typeof value==='string'?new TextEncoder().encode(value):value instanceof Blob?new Uint8Array(await value.arrayBuffer()):ArrayBuffer.isView(value)?new Uint8Array(new Uint8Array(value.buffer,value.byteOffset,value.byteLength)):new Uint8Array(value.slice(0))
    if(bytes.length>cap)throw Error('Temporary worker UTF-8 write exceeds bounded frame size')
    await send('write',bytes)
   },
   async close(){try{await send('close')}finally{stop()}},
   async abort(){if(!closed)try{await send('abort')}finally{stop()}}
  }
 }catch(e){stop(e);if((e instanceof DOMException&&e.name==='DataCloneError')||e instanceof TypeError)throw new DOMException('This browser cannot transfer temporary file handles to a worker.','NotSupportedError');throw e}
}
