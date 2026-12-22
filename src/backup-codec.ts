import type {Codec} from './sdesk'
import {checkZstdFrame,CHUNK} from './sdesk'
type Response={id:number;ok:true;bytes?:Uint8Array<ArrayBuffer>}|{id:number;ok:false;error:string}
type Session={codec:Codec;worker:boolean;close:()=>void}
function frameSize(bytes:Uint8Array){
 // The caller already preflighted the frame. Read the explicit ZSTD FCS for
 // the worker's independent bound check (never trust a decoder output size).
 const d=bytes[4],flag=d>>>6,single=!!(d&32),start=single?5:6,n=flag===0?(single?1:0):flag===1?2:flag===2?4:8
 if(!n||bytes.length<start+n)throw Error('Invalid backup ZSTD frame')
 let result=0n;for(let i=0;i<n;i++)result|=BigInt(bytes[start+i])<<BigInt(i*8)
 if(n===2)result+=256n
 if(result<1n||result>BigInt(CHUNK))throw Error('Backup frame exceeds memory safety limit')
 return Number(result)
}
export async function createBackupCodec(signal?:AbortSignal,compatibility?:()=>void):Promise<Session>{
 signal?.throwIfAborted()
 if(typeof Worker==='function'){
  let worker:Worker|undefined,closed=false,serial=0
  const pending=new Map<number,{ok:(v:Uint8Array<ArrayBuffer>|undefined)=>void;bad:(e:unknown)=>void}>()
  const close=(reason:unknown=Error('Backup compression stopped'))=>{if(closed)return;closed=true;worker?.terminate();for(const p of pending.values())p.bad(reason);pending.clear();signal?.removeEventListener('abort',cancel)}
  const cancel=()=>close(signal?.reason??Error('Backup cancelled'))
  const send=(kind:'ready'|'compress'|'decompress',input?:Uint8Array,level?:number,expected?:number)=>new Promise<Uint8Array<ArrayBuffer>|undefined>((ok,bad)=>{
   if(closed){bad(Error('Backup compression stopped'));return}
   const id=++serial,bytes=input?new Uint8Array(input):undefined
   pending.set(id,{ok,bad})
   try{worker!.postMessage({id,kind,bytes,level,expected},bytes?[bytes.buffer]:[])}catch(e){pending.delete(id);bad(e)}
  })
  try{
   worker=new Worker(new URL('./backup-worker.js',import.meta.url),{type:'module',name:'study-backup-codec'})
   worker.onmessage=(e:MessageEvent<Response>)=>{const r=e.data,p=pending.get(r?.id);if(!p)return;pending.delete(r.id);if(r.ok)p.ok(r.bytes);else p.bad(Error(r.error))}
   worker.onerror=()=>close(Error('Offline backup worker failed to start or run.'))
   worker.onmessageerror=()=>close(Error('Backup worker response could not be decoded.'))
   signal?.addEventListener('abort',cancel,{once:true});signal?.throwIfAborted()
   let timer:ReturnType<typeof setTimeout>|undefined
   try{await Promise.race([send('ready'),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Backup worker startup timed out')),20000)})])}finally{if(timer)clearTimeout(timer)}
   return {worker:true,close:()=>close(),codec:{
    async compress(bytes,level){const result=await send('compress',bytes,level);if(!result)throw Error('Backup worker returned no data');return result},
    async decompress(bytes){const expected=frameSize(bytes);checkZstdFrame(bytes,expected);const result=await send('decompress',bytes,undefined,expected);if(!result)throw Error('Backup worker returned no data');return result}
   }}
  }catch(e){close(e);signal?.throwIfAborted()}
 }
 // Compatibility fallback: still bounded per frame, but CPU work is in the UI
 // thread. Yield to rendering/cancellation before each synchronous codec call.
 compatibility?.()
 const {Zstd}=await import('@hpcc-js/wasm-zstd'),codec=await Zstd.load()
 const breathe=async()=>{await new Promise<void>(r=>setTimeout(r,0));signal?.throwIfAborted()}
 return {worker:false,close:()=>{},codec:{async compress(data,level){await breathe();return codec.compress(data,level)},async decompress(data){await breathe();return codec.decompress(data)}}}
}
