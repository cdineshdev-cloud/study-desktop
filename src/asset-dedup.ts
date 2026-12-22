/** Name-scoped content address for new bounded raster uploads only.
 * The v1 Asset row has one original filename. Different names therefore
 * deliberately retain separate identities, even for otherwise identical data.
 * Imported IDs cannot establish trust: exact bytes/MIME/name are rechecked.
 */
export const DEDUP_MAX_BYTES=8*1024*1024
const compareChunk=256*1024
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
export function dedupRasterEligible(blob:Blob){return blob.size>0&&blob.size<=DEDUP_MAX_BYTES&&/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(blob.type)}
export async function rasterIdentity(name:string,blob:Blob):Promise<string|null>{
 if(!dedupRasterEligible(blob))return null
 try{
  const content=hex(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))
  const input=new TextEncoder().encode(JSON.stringify(['study-desktop-asset-name-v1',name,blob.type,content]))
  return 'asset-sha256-'+hex(await crypto.subtle.digest('SHA-256',input))
 }catch{return null}
}
export async function exactStoredRaster(name:string,blob:Blob,existing:{name:string;blob:Blob}|undefined):Promise<boolean>{
 if(!existing||existing.name!==name||!(existing.blob instanceof Blob)||existing.blob.type!==blob.type||existing.blob.size!==blob.size||!dedupRasterEligible(blob))return false
 // The content address is a candidate only; compare every byte before reuse.
 // One small chunk from each immutable Blob at a time; no full duplicate copy.
 try{
  for(let pos=0;pos<blob.size;pos+=compareChunk){
   const end=Math.min(pos+compareChunk,blob.size)
   const a=new Uint8Array(await blob.slice(pos,end).arrayBuffer())
   const b=new Uint8Array(await existing.blob.slice(pos,end).arrayBuffer())
   if(a.length!==b.length||a.length!==end-pos||!a.every((v,i)=>v===b[i]))return false
  }
  return true
 }catch{return false}
}
