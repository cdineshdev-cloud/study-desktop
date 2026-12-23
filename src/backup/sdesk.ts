import {types as entryTypes,allowedParent,STICKY_LABEL,type Kind} from '../storage/entry-model'
/**
 * Study Desktop portable binary archive v1 — isolated candidate.
 * Codec only: never reads/writes the active database. The caller supplies an
 * immutable snapshot and an isolated, rollback-capable stage.
 */
export const CHUNK = 4 * 1024 * 1024
export const TABLES = ['entries','progress','history','positions','preferences'] as const
export type Table = typeof TABLES[number]
export type Scalar = string | number | boolean | null
export type Row = Record<string, Scalar> & {id:string}
export type Counts = Record<Table | 'assets', number>
export type Manifest = Readonly<{schema:'study-desktop-v2'; counts:Counts; mediaBytes:number}>
export type Asset = {id:string;name:string;blob:Blob}
export type AssetHeader = {id:string;name:string;mime:string;size:number}
export interface Source {
  manifest: Manifest
  // Strict ascending primary-key order. Freeze workspace or read a consistent
  // snapshot for the entire operation. Do not construct whole library arrays.
  records(table:Table): AsyncIterable<Row> | Iterable<Row>
  assets(): AsyncIterable<Asset> | Iterable<Asset>
}
export interface Writer {
  write(chunk:Uint8Array<ArrayBuffer>): Promise<void> | void
  close?(): Promise<void> | void
  abort?(reason:unknown):Promise<void> | void
}
export interface Stage {
  // All writes are sandboxed and invisible to the current workspace. Enforce
  // strict insert (not upsert) on each identifier. begin may check quota.
  begin(manifest:Manifest):Promise<void>
  addRecords(table:Table,rows:Row[]):Promise<void>
  beginAsset(meta:AssetHeader):Promise<void>
  writeAsset(chunk:Uint8Array<ArrayBuffer>,verifiedDigest?:Uint8Array<ArrayBuffer>):Promise<void>
  endAsset():Promise<void>
  // Called only after full structural/hash/count/EOF verification.
  validate(manifest:Manifest):Promise<void>
  // Marks staging complete; MUST NOT activate or erase the active database.
  seal(report:Report):Promise<void>
  // Idempotent cleanup of stage only, including partially created stages.
  abort(reason:unknown):Promise<void>
}
export interface Codec {
  compress(input:Uint8Array,level?:number):Uint8Array|Promise<Uint8Array>
  decompress(input:Uint8Array):Uint8Array|Promise<Uint8Array>
}
export type Progress = {frames:number; rawBytes:number; archiveBytes:number; counts:Counts; mediaBytes:number}
export type Report = Progress & {verified:boolean; transcript:string}
export type Options = {
  codec?:Codec;
  compressionLevel?:1|3;
  signal?:AbortSignal;
  maxRawBytes?:number;
  maxMediaBytes?:number;
  maxFrames?:number;
  onProgress?:(state:Progress)=>void
}
const MAGIC = new TextEncoder().encode('SDESK01\n')
const enc = new TextEncoder(), dec = new TextDecoder('utf-8',{fatal:true})
const HEAD=16, FRAME=48, MAX_MANIFEST=64*1024, MAX_PACKED=CHUNK+65536
const RECORD=1, ASSET=2, MEDIA=3, FOOTER=255
const maxDefault=32*1024**3 // explicit bounded default; allow caller to lower for quota
const invalid=(message:string):never=>{throw new Error(message)}
const assert=(ok:unknown,msg:string):void=>{if(!ok)invalid(msg)}
const eq=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((v,i)=>v===b[i])
const sha=async(bytes:Uint8Array<ArrayBuffer>)=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
const hex=(bytes:Uint8Array)=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')
const bytes=(value:unknown)=>enc.encode(JSON.stringify(value))
const json=(raw:Uint8Array)=>{try{return JSON.parse(dec.decode(raw)) as unknown}catch{return invalid('Invalid UTF-8 or JSON frame')}}
const concat=(a:Uint8Array,b:Uint8Array)=>{const c=new Uint8Array(a.length+b.length);c.set(a);c.set(b,a.length);return c}
const checkedInt=(x:unknown,min:number,max:number)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype
const exactKeys=(x:Record<string,unknown>,keys:readonly string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k))
const validID=(id:unknown):id is string=>typeof id==='string'&&/^[\w-]{1,100}$/.test(id)
const countsEmpty=():Counts=>({entries:0,progress:0,history:0,positions:0,preferences:0,assets:0})
const countKeys=[...TABLES,'assets'] as const
const countEqual=(a:Counts,b:Counts)=>countKeys.every(k=>a[k]===b[k])
const abortCheck=(opts:Options)=>opts.signal?.throwIfAborted()
function limits(opts:Options) {
  const raw=opts.maxRawBytes??maxDefault, media=opts.maxMediaBytes??maxDefault, frames=opts.maxFrames??30_000_000
  assert(checkedInt(raw,1,Number.MAX_SAFE_INTEGER)&&checkedInt(media,0,Number.MAX_SAFE_INTEGER)&&checkedInt(frames,1,0xfffffffe),'Invalid backup limits')
  assert(opts.compressionLevel===undefined||opts.compressionLevel===1||opts.compressionLevel===3,'Invalid compression level')
  return {raw,media,frames}
}
function manifestCheck(value:unknown,opts:Options):Manifest {
  const cap=limits(opts)
  if(!record(value)||!exactKeys(value,['schema','counts','mediaBytes'])||value.schema!=='study-desktop-v2'||!record(value.counts)||!exactKeys(value.counts,countKeys)||!checkedInt(value.mediaBytes,0,Math.min(cap.raw,cap.media)))invalid('Unsupported or invalid archive manifest')
  const x=value as Record<string,unknown>, c=x.counts as Record<string,unknown>
  for(const k of countKeys)assert(checkedInt(c[k],k==='preferences'?1:0,k==='preferences'?1:30_000_000),'Invalid manifest record count')
  assert((c.entries as number)<=10_000_000,'Manifest exceeds entry safety limit')
  assert((c.assets as number)>0||x.mediaBytes===0,'Invalid media declaration')
  const counts=countsEmpty();for(const k of countKeys)counts[k]=c[k] as number
  return {schema:'study-desktop-v2',counts,mediaBytes:x.mediaBytes as number}
}
const states=['New','Learning','Difficult','Remembered','Mastered']
const entryStrings=['color','symbol','label','html','answer','trick','session','mode','sort','view']
const prefsFields={id:'string',theme:'string',wall:'string',custom:'string',size:'number',gap:'number',opacity:'number',reduce:'boolean',view:'string',sort:'string',migrated:'boolean'} as const
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
function keysAllowed(x:Record<string,unknown>,allowed:readonly string[]){assert(Object.keys(x).every(k=>allowed.includes(k)),'Unknown or unsupported record field; no data was changed')}
export function validateRow(table:Table, value:unknown):Row {
  if(!record(value)||!validID(value.id))invalid('Invalid record identifier')
  const x=value as Record<string,unknown>
  switch(table){
  case 'entries':
    keysAllowed(x,['id','type','parentId','name','updated','order','slot','trash','star',...entryStrings])
    assert((x.parentId===''||validID(x.parentId))&&typeof x.name==='string'&&typeof x.type==='string'&&entryTypes.includes(x.type as Kind)&&finite(x.updated)&&finite(x.order),'Invalid study entry')
    for(const k of entryStrings)assert(x[k]===undefined||typeof x[k]==='string','Invalid entry text field')
    assert(x.slot===undefined||checkedInt(x.slot,0,Number.MAX_SAFE_INTEGER),'Invalid entry slot')
    assert(x.trash===undefined||(finite(x.trash)&&x.trash>0),'Invalid Trash metadata')
    assert(x.star===undefined||typeof x.star==='boolean','Invalid favorite state')
    break
  case 'progress':
    keysAllowed(x,['id','level','due','wrong']);assert(typeof x.level==='string'&&states.includes(x.level)&&finite(x.due)&&typeof x.wrong==='boolean','Invalid progress');break
  case 'history':
    keysAllowed(x,['id','card','level','time','wrong']);assert(validID(x.card)&&typeof x.level==='string'&&states.includes(x.level)&&finite(x.time)&&typeof x.wrong==='boolean','Invalid review');break
  case 'positions':
    keysAllowed(x,['id','x','y','w','h','max','snap']);assert(finite(x.x)&&finite(x.y)&&finite(x.w)&&x.w>0&&finite(x.h)&&x.h>0&&typeof x.max==='boolean'&&(x.snap===undefined||((x.snap==='left'||x.snap==='right')&&x.max===false)),'Invalid window position');break
  case 'preferences':
    assert(exactKeys(x,Object.keys(prefsFields)),'Unknown or missing preference field')
    for(const [k,t] of Object.entries(prefsFields))assert(typeof x[k]===t,'Invalid preferences')
    assert(x.id==='prefs'&&((x.custom==='')||validID(x.custom))&&finite(x.size)&&x.size>=36&&x.size<=130&&finite(x.gap)&&x.gap>=0&&x.gap<=60&&finite(x.opacity)&&x.opacity>=0&&x.opacity<=100,'Invalid preferences')
    break
  default: invalid('Unknown table')
  }
  return x as Row
}
function assetCheck(value:unknown):AssetHeader{
  if(!record(value)||!exactKeys(value,['id','name','mime','size'])||!validID(value.id)||typeof value.name!=='string'||typeof value.mime!=='string'||!checkedInt(value.size,0,Number.MAX_SAFE_INTEGER))invalid('Invalid asset metadata')
  const x=value as AssetHeader
  // Blob types are printable ASCII and lower-case in the current store. Keep
  // original media bytes regardless of type and never execute them here.
  assert(/^[\x20-\x7e]*$/.test(x.mime)&&x.mime===x.mime.toLowerCase(),'Invalid asset MIME metadata')
  return x
}
/** Preflight a single Zstandard frame before passing any bytes to the decoder.
 * We require a standard non-dictionary frame with an explicit content length,
 * a bounded window, structurally bounded blocks, and no concatenated frames.
 * The actual codec must also enforce its declared content length.
 */
export function checkZstdFrame(input:Uint8Array,expected:number):void{
  let p=0
  const read=(n:number)=>{assert(p+n<=input.length,'Truncated ZSTD frame');let x=0n;for(let i=0;i<n;i++)x|=BigInt(input[p++])<<BigInt(8*i);return x}
  assert(read(4)===0xfd2fb528n,'Invalid ZSTD magic')
  const d=Number(read(1)), single=!!(d&32), f=d>>>6
  assert(!(d&0x18)&&(d&3)===0,'Unsupported ZSTD descriptor or dictionary')
  if(!single){const w=Number(read(1)),base=2**(10+(w>>>3)),window=base+(base/8)*(w&7);assert(window<=CHUNK,'ZSTD window exceeds chunk safety limit')}
  const n=f===0?(single?1:0):f===1?2:f===2?4:8
  assert(n!==0,'ZSTD frame must declare its decompressed size')
  const content=read(n)+(n===2?256n:0n)
  assert(content===BigInt(expected)&&expected>0&&expected<=CHUNK,'ZSTD content-size mismatch')
  let last=false
  while(!last){const h=Number(read(3)), type=(h>>>1)&3,size=h>>>3;last=!!(h&1)
    assert(type!==3&&size<=128*1024,'Invalid ZSTD block')
    p+=type===1?1:size;assert(p<=input.length,'Truncated ZSTD block')
  }
  if(d&4)p+=4
  assert(p===input.length,'Trailing or concatenated ZSTD frames are not allowed')
}
function initialStats():Progress {return {frames:0,rawBytes:0,archiveBytes:0,counts:countsEmpty(),mediaBytes:0}}
const yieldTurn=()=>new Promise<void>(resolve=>setTimeout(resolve,0))
function snapshot(stats:Progress):Progress{return {...stats,counts:{...stats.counts}}}
function reportProgress(stats:Progress,opts:Options){opts.onProgress?.(snapshot(stats))}
function statsBounds(stats:Progress,opts:Options){
 const c=limits(opts);assert(stats.rawBytes<=c.raw&&stats.mediaBytes<=c.media&&stats.frames<=c.frames,'Backup exceeds processing safety limit')
}
function checkComplete(stats:Progress,manifest:Manifest){
 assert(countEqual(stats.counts,manifest.counts)&&stats.mediaBytes===manifest.mediaBytes,'Archive manifest count or media size differs from snapshot')
}
const alreadyPacked=(mime:string)=>/^(?:image\/(?:jpeg|png|webp|gif|avif|heic|heif)|audio\/|video\/|application\/(?:zip|gzip|x-7z-compressed|x-rar-compressed|pdf))/.test(mime)
function packFrame(kind:number,table:number,seq:number,raw:number,packed:number,codec:number,digest:Uint8Array){
 const h=new Uint8Array(FRAME),v=new DataView(h.buffer);h[0]=kind;h[1]=codec;h[2]=table
 v.setUint32(4,seq,false);v.setUint32(8,raw,false);v.setUint32(12,packed,false);h.set(digest,16);return h
}
function footerValue(stats:Progress,transcript:Uint8Array):unknown{return {...snapshot(stats),transcript:hex(transcript)}}
function sameFooter(value:unknown,expected:unknown):boolean {
 // Footer is a canonical encoding produced by this version; strict equality
 // rejects unknown fields, invalid count declarations and reordered keys.
 return JSON.stringify(value)===JSON.stringify(expected)
}
export async function exportSdesk(source:Source,writer:Writer,opts:Options={}):Promise<Report>{
 try{return await doExport(source,writer,opts)}catch(error){try{await writer.abort?.(error)}catch(cleanup){throw new AggregateError([error,cleanup],'Export failed and partial-file cleanup also failed')}throw error}
}
async function doExport(source:Source,writer:Writer,opts:Options):Promise<Report>{
 const stats=initialStats(),manifest=manifestCheck(source.manifest,opts)
 const man=bytes(manifest)
 assert(man.length<=MAX_MANIFEST,'Manifest too large')
 const h=new Uint8Array(HEAD),v=new DataView(h.buffer);h.set(MAGIC);v.setUint32(8,1,false);v.setUint32(12,man.length,false)
 const manHash=await sha(man)
 let transcript=await sha(concat(h,manHash))
 // Coalesce headers and payloads into bounded sequential writes. Logical
 // archive offsets/byte order are unchanged; at most one pending buffer is
 // held. SHA frames/transcript remain exactly v1.
 const writeCap=CHUNK+FRAME
 let pending:Uint8Array<ArrayBuffer>[]=[];let pendingBytes=0
 async function flushOutput(){
  if(!pendingBytes)return
  abortCheck(opts)
  const parts=pending,total=pendingBytes;pending=[];pendingBytes=0
  let block=parts[0]
  if(parts.length>1){block=new Uint8Array(total);let at=0;for(const p of parts){block.set(p,at);at+=p.length}}
  await writer.write(block);abortCheck(opts)
 }
 async function write(data:Uint8Array<ArrayBuffer>){
  abortCheck(opts)
  if(pendingBytes+data.length>writeCap)await flushOutput()
  if(data.length>writeCap){await writer.write(data);abortCheck(opts)}
  else{pending.push(data);pendingBytes+=data.length}
  stats.archiveBytes+=data.length
 }
 async function frame(kind:number,table:number,raw:Uint8Array<ArrayBuffer>,allowCompress:boolean){
  abortCheck(opts);assert(raw.length>0&&raw.length<=CHUNK,'Frame exceeds safety limit')
  let packed=raw,c=0,digest:Uint8Array<ArrayBuffer>
  if(allowCompress&&opts.codec&&raw.length>=128){
   const [result,hashed]=await Promise.all([opts.codec.compress(raw,opts.compressionLevel??3),sha(raw)]);abortCheck(opts);digest=hashed
   if(result.length+16<raw.length){checkZstdFrame(result,raw.length);packed=new Uint8Array(result);c=1}
  }else digest=await sha(raw)
  const header=packFrame(kind,table,stats.frames,raw.length,packed.length,c,digest)
  if(kind!==FOOTER){stats.frames++;stats.rawBytes+=raw.length;statsBounds(stats,opts);transcript=await sha(concat(transcript,header))}
  await write(header);await write(packed);reportProgress(stats,opts)
 }
  await write(h);await write(man);await write(manHash)
  for(let t=0;t<TABLES.length;t++){
   const table=TABLES[t];let previous='',parts:Uint8Array<ArrayBuffer>[]=[];let length=2
   async function flush(){if(!parts.length)return;const raw=new Uint8Array(length);raw[0]=91;let pos=1;for(let i=0;i<parts.length;i++){if(i)raw[pos++]=44;raw.set(parts[i],pos);pos+=parts[i].length}raw[pos]=93;await frame(RECORD,t,raw,true);parts=[];length=2}
   let sliceStart=performance.now()
   for await(const value of source.records(table)){
    abortCheck(opts);const row=validateRow(table,value)
    assert(row.id>previous,'Record IDs must be sorted and unique');previous=row.id
    const part=bytes(row);assert(part.length+2<=CHUNK,'Single record exceeds portable chunk limit; no backup emitted')
    if(length+part.length+(parts.length?1:0)>CHUNK||parts.length>=4096){await flush();sliceStart=performance.now()}
    length+=part.length+(parts.length?1:0);parts.push(part);stats.counts[table]++
    assert(stats.counts[table]<=manifest.counts[table],'Source changed during export')
    if((parts.length&63)===0&&performance.now()-sliceStart>=8){await yieldTurn();abortCheck(opts);sliceStart=performance.now()}
   }
   await flush()
   assert(stats.counts[table]===manifest.counts[table],'Source record count changed during export')
  }
  let previous=''
  for await(const asset of source.assets()){
   abortCheck(opts);assert(asset.blob instanceof Blob,'Asset is not a Blob')
   const meta=assetCheck({id:asset.id,name:asset.name,mime:asset.blob.type,size:asset.blob.size})
   assert(meta.id>previous,'Asset IDs must be sorted and unique');previous=meta.id
   stats.counts.assets++
   assert(stats.counts.assets<=manifest.counts.assets&&stats.mediaBytes+meta.size<=manifest.mediaBytes,'Source asset count or size changed during export')
   await frame(ASSET,0,bytes(meta),true)
   // Blob slices preserve original bytes without loading the entire media set.
   for(let pos=0;pos<meta.size;pos+=CHUNK){
    const raw=new Uint8Array(await asset.blob.slice(pos,Math.min(pos+CHUNK,meta.size)).arrayBuffer())
    assert(raw.length===Math.min(CHUNK,meta.size-pos),'Media blob size changed')
    stats.mediaBytes+=raw.length
    await frame(MEDIA,0,raw,!alreadyPacked(meta.mime))
   }
  }
  checkComplete(stats,manifest)
  const payload=bytes(footerValue(stats,transcript))
  await frame(FOOTER,0,payload,false)
  await flushOutput();abortCheck(opts);await writer.close?.()
  return {...snapshot(stats),verified:false,transcript:hex(transcript)}
}
export async function inspectSdesk(archive:Blob,opts:Options={}):Promise<{manifest:Manifest;offset:number;transcript:Uint8Array<ArrayBuffer>}>{
 abortCheck(opts)
 async function take(start:number,n:number){assert(start+n<=archive.size,'Truncated archive');return new Uint8Array(await archive.slice(start,start+n).arrayBuffer())}
 const h=await take(0,HEAD)
 assert(eq(h.subarray(0,8),MAGIC),'Not a Study Desktop portable backup')
 const v=new DataView(h.buffer),n=v.getUint32(12,false)
 assert(v.getUint32(8,false)===1&&n>0&&n<=MAX_MANIFEST,'Unsupported backup version or manifest length')
 const raw=await take(HEAD,n),digest=await take(HEAD+n,32)
 assert(eq(await sha(raw),digest),'Manifest integrity check failed')
 return {manifest:manifestCheck(json(raw),opts),offset:HEAD+n+32,transcript:await sha(concat(h,digest))}
}
export async function importSdesk(archive:Blob,stage:Stage,opts:Options={}):Promise<Report>{
 const stats=initialStats(),cap=limits(opts)
 let began=false
 try{
  const inspected=await inspectSdesk(archive,opts),manifest=inspected.manifest
  let pos=inspected.offset,transcript=inspected.transcript
  stats.archiveBytes=pos
  let table=-1,lastIDs=TABLES.map(()=>''),previousAsset='',active:AssetHeader|null=null,remaining=0,mediaStarted=false
  // Read ahead a bounded window rather than performing a Blob/file read for
  // every tiny frame header/descriptor. Views are immutable; crossing windows
  // copies only the requested frame, never the full archive.
  let windowBytes=new Uint8Array(0),windowStart=pos
  async function refill(){
   abortCheck(opts);windowStart=pos
   windowBytes=new Uint8Array(await archive.slice(pos,Math.min(pos+CHUNK,archive.size)).arrayBuffer())
   abortCheck(opts);assert(windowBytes.length>0,'Truncated archive')
  }
  async function take(n:number):Promise<Uint8Array<ArrayBuffer>>{
   abortCheck(opts);assert(pos+n<=archive.size,'Truncated archive')
   if(pos<windowStart||pos>=windowStart+windowBytes.length)await refill()
   const local=pos-windowStart,available=windowBytes.length-local
   if(n<=available){const value=windowBytes.subarray(local,local+n);pos+=n;return value}
   const result=new Uint8Array(n);let written=0
   while(written<n){
    const off=pos-windowStart,remaining=windowBytes.length-off
    if(remaining<=0){await refill();continue}
    const count=Math.min(remaining,n-written)
    result.set(windowBytes.subarray(off,off+count),written);written+=count;pos+=count
   }
   return result
  }
  began=true;await stage.begin(manifest)
  while(true){
   const header=await take(FRAME),view=new DataView(header.buffer,header.byteOffset,header.byteLength)
   const [kind,codec,t,flags]=header,seq=view.getUint32(4,false),len=view.getUint32(8,false),stored=view.getUint32(12,false)
   assert(flags===0&&seq===stats.frames&&len>0&&len<=CHUNK&&stored>0&&stored<=MAX_PACKED,'Invalid frame header')
   assert(codec===0||codec===1,'Unknown compression codec')
   if(codec===0)assert(stored===len,'Uncompressed frame length mismatch')
   if(kind!==FOOTER)assert(stats.frames<cap.frames&&stats.rawBytes+len<=cap.raw,'Backup exceeds processing safety limit')
   // Reject unexpected frame types and state mismatches before payload reads.
   assert([RECORD,ASSET,MEDIA,FOOTER].includes(kind),'Unknown frame type')
   if(kind===RECORD)assert(!mediaStarted&&!active&&t<TABLES.length&&t>=table,'Unexpected record table sequence')
   else {
    assert(t===0,'Invalid media or footer table')
    if(kind===ASSET)assert(!active,'Asset payload incomplete')
    if(kind===MEDIA)assert(active&&len===Math.min(remaining,CHUNK),'Unexpected asset chunk')
    if(kind===FOOTER)assert(!active&&codec===0&&len<=MAX_MANIFEST,'Invalid archive footer')
   }
   const data=await take(stored);let raw=data
   if(codec===1){
    assert(opts.codec,'This archive requires the offline ZSTD codec')
    checkZstdFrame(data,len)
    raw=new Uint8Array(await opts.codec!.decompress(data));abortCheck(opts)
   }
   assert(raw.length===len,'Frame integrity check failed')
   const verifiedDigest=await sha(raw)
   assert(eq(verifiedDigest,header.subarray(16)),'Frame integrity check failed')
   if(kind===FOOTER){
    checkComplete(stats,manifest)
    assert(sameFooter(json(raw),footerValue(stats,transcript)),'Footer transcript, counts or sizes differ')
    assert(pos===archive.size,'Unexpected bytes after archive footer')
    stats.archiveBytes=pos
    abortCheck(opts);await stage.validate(manifest);abortCheck(opts)
    const report={...snapshot(stats),verified:true,transcript:hex(transcript)}
    await stage.seal(report)
    return report
   }
   stats.frames++;stats.rawBytes+=len;stats.archiveBytes=pos
   transcript=await sha(concat(transcript,header))
   if(kind===RECORD){
    table=t
    let sliceStart=performance.now()
    const value=json(raw);if(!Array.isArray(value)||!value.length||value.length>4096)invalid('Invalid record chunk')
    const list=value as unknown[],name=TABLES[t]
    if(list.length>256&&performance.now()-sliceStart>=8){await yieldTurn();abortCheck(opts);sliceStart=performance.now()}
    const rows:Row[]=new Array(list.length)
    for(let i=0;i<list.length;i++){
     const row=validateRow(name,list[i])
     assert(row.id>lastIDs[t],'Record identifiers duplicate or out of order');lastIDs[t]=row.id
     rows[i]=row
     if((i&127)===127&&i+1<list.length&&performance.now()-sliceStart>=8){await yieldTurn();abortCheck(opts);sliceStart=performance.now()}
    }
    stats.counts[name]+=rows.length
    assert(stats.counts[name]<=manifest.counts[name],'Unexpected additional records')
    if(performance.now()-sliceStart>=8){await yieldTurn();abortCheck(opts)}
    await stage.addRecords(name,rows)
   }else if(kind===ASSET){
    mediaStarted=true;active=assetCheck(json(raw))
    assert(active.id>previousAsset,'Asset identifiers duplicate or out of order');previousAsset=active.id
    stats.counts.assets++;remaining=active.size
    assert(stats.counts.assets<=manifest.counts.assets&&stats.mediaBytes+remaining<=manifest.mediaBytes,'Unexpected asset count or size')
    await stage.beginAsset(active)
    if(remaining===0){await stage.endAsset();active=null}
   }else{
    remaining-=len;stats.mediaBytes+=len;statsBounds(stats,opts)
    await stage.writeAsset(raw,verifiedDigest)
    if(remaining===0){await stage.endAsset();active=null}
   }
   reportProgress(stats,opts)
  }
 }catch(error){if(began)try{await stage.abort(error)}catch(cleanup){throw new AggregateError([error,cleanup],'Import failed and temporary staging cleanup also failed')}throw error}
}

/** Indexed staging lookup surface. Validation markers live only in temporary
 * storage, not in restored file contents. clearMarks makes retries independent.
 * htmlRefs must parse with the application's sanitizer/DOM parser (not regex)
 * and reject unsafe/irrecoverable markup instead of silently altering it.
 */
export interface StagedLookup {
  rows(table:Table): AsyncIterable<Row>|Iterable<Row>
  get(table:Table,id:string):Promise<Row|undefined>
  hasAsset(id:string):Promise<boolean>
  hasAssets?(ids:readonly string[]):Promise<Set<string>>
  assetSummary():Promise<{count:number;bytes:number}>
  clearMarks():Promise<void>
  isMarked(id:string):Promise<boolean>
  markedMany?(ids:readonly string[]):Promise<Set<string>>
  markMany(ids:string[]):Promise<void>
  htmlRefs(html:string):Promise<Iterable<string>>|Iterable<string>
}
export async function validateStagedWorkspace(manifest:Manifest,store:StagedLookup,signal?:AbortSignal):Promise<void>{
 const counts=countsEmpty();await store.clearMarks()
 const check=()=>signal?.throwIfAborted()
 // Metadata-only bounded caches avoid repeating parent, mark and asset-key
 // transactions for large siblings/decks. No note bodies or Blobs are cached.
 const CACHE=8192,LINK_BATCH=128,KEY_BATCH=256,MARK_BATCH=1024
 type Link={id:string;type:string;parentId:string;label?:string}
 const links=new Map<string,Link>(),verified=new Map<string,true>(),assetCache=new Map<string,true>()
 const pendingMarks=new Set<string>(),pendingRefs=new Set<string>()
 function remember<T>(map:Map<string,T>,id:string,value:T){
  map.delete(id);map.set(id,value)
  if(map.size>CACHE)map.delete(map.keys().next().value!)
 }
 function lookup<T>(map:Map<string,T>,id:string):T|undefined{
  const value=map.get(id);if(value!==undefined)remember(map,id,value);return value
 }
 function cacheLink(row:Row):Link{
  const link={id:row.id,type:String(row.type),parentId:String(row.parentId),label:row.label===STICKY_LABEL?STICKY_LABEL:undefined},old=links.get(row.id)
  assert(!old||(old.type===link.type&&old.parentId===link.parentId&&old.label===link.label),'Staged parent metadata changed during validation')
  remember(links,row.id,link);return link
 }
 async function getLink(id:string):Promise<Link|undefined>{
  const cached=lookup(links,id);if(cached)return cached
  const row=await store.get('entries',id);if(!row)return undefined
  assert(row.id===id,'Staged record lookup returned an unexpected identifier')
  return cacheLink(validateRow('entries',row))
 }
 async function flushMarks(){
  if(!pendingMarks.size)return
  check();const ids=[...pendingMarks]
  await store.markMany(ids);pendingMarks.clear()
  for(const id of ids)remember(verified,id,true)
 }
 async function flushRefs(){
  if(!pendingRefs.size)return
  check();const ids=[...pendingRefs]
  if(store.hasAssets){const found=await store.hasAssets(ids);for(const id of ids)assert(found.has(id),'Broken attachment relationship')}
  else for(const id of ids){check();assert(await store.hasAsset(id),'Broken attachment relationship')}
  pendingRefs.clear();for(const id of ids)remember(assetCache,id,true)
 }
 async function queueRef(id:string){
  assert(validID(id),'Broken attachment relationship')
  if(lookup(assetCache,id)||pendingRefs.has(id))return
  pendingRefs.add(id);if(pendingRefs.size>=KEY_BATCH)await flushRefs()
 }
 async function validateLinks(batch:Link[]){
  if(!batch.length)return
  check()
  // Bulk-read temporary marks in one read transaction when supported.
  // Pending marks and current-batch positives take precedence over the
  // prefetched negative results, even if a long chain evicts an LRU entry.
  const toCheck=batch.map(x=>x.id).filter(id=>!pendingMarks.has(id)&&!lookup(verified,id))
  const prefetched=new Set(toCheck),batchPositive=new Set<string>()
  if(store.markedMany){
   const found=await store.markedMany(toCheck)
   for(const id of found){batchPositive.add(id);remember(verified,id,true)}
  }else for(const id of toCheck){check();if(await store.isMarked(id)){batchPositive.add(id);remember(verified,id,true)}}
  const batchIDs=new Set(batch.map(x=>x.id))
  async function marked(id:string){
   if(pendingMarks.has(id)||batchPositive.has(id)||lookup(verified,id))return true
   if(prefetched.has(id))return false
   const result=await store.isMarked(id);if(result)remember(verified,id,true);return result
  }
  for(const start of batch){
   check()
   const path:string[]=[];const seen=new Set<string>();let current:Link|undefined=start
   while(current&&!await marked(current.id)){
    check();assert(!seen.has(current.id),'Circular folder relationship')
    seen.add(current.id);path.push(current.id)
    if(current.parentId===''){assert(allowedParent(current,undefined,true),'A card must belong to a flashcard file');break}
    assert(validID(current.parentId),'Invalid parent reference')
    const parent=await getLink(current.parentId)
    assert(parent&&allowedParent(current,parent,false),'Broken parent relationship')
    current=parent
   }
   // Only a fully resolved ancestor chain may be marked. Strict insert IDs
   // are accumulated and committed in bounded batches instead of one durable
   // transaction per row. Every cycle/missing parent still fails before seal.
   for(const id of path){
    pendingMarks.add(id)
    if(batchIDs.has(id))batchPositive.add(id)
    if(pendingMarks.size>=MARK_BATCH)await flushMarks()
   }
  }
 }
 try{
  const assets=await store.assetSummary();counts.assets=assets.count
  assert(assets.bytes===manifest.mediaBytes,'Stored media size does not match manifest')
  for(const table of TABLES){
   let last='',batch:Link[]=[]
   let valSliceStart=performance.now()
   for await(const value of store.rows(table)){
    check();const row=validateRow(table,value)
    assert(row.id>last,'Staged identifiers must be unique and sorted');last=row.id
    counts[table]++
    if(table==='entries'){
     if(typeof row.html==='string')for(const ref of await store.htmlRefs(row.html))await queueRef(ref)
     batch.push(cacheLink(row))
     if(batch.length>=LINK_BATCH){await validateLinks(batch);batch=[]}
    }else if(table==='progress'){
     assert((await getLink(row.id))?.type==='card','Broken progress relationship')
    }else if(table==='history'){
     assert((await getLink(String(row.card)))?.type==='card','Broken review relationship')
    }else if(table==='positions'){
     assert(row.id==='desktop'||await getLink(row.id),'Broken position relationship')
    }else if(table==='preferences'&&row.custom){
     await queueRef(String(row.custom))
    }
    if(performance.now()-valSliceStart>=8){await yieldTurn();check();valSliceStart=performance.now()}
   }
   if(batch.length)await validateLinks(batch)
   await flushRefs();await flushMarks()
  }
  assert(countEqual(counts,manifest.counts),'Staged record counts differ')
 }finally{await store.clearMarks()}
}
