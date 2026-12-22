/**
 * Browser-local, lossless Study Desktop backup in standard Apache Parquet.
 * One row per record, a separate binary attachment column, Snappy compression.
 * Imported data always goes through the same validation and confirmation as JSON.
 */
import {parquetWriteBuffer} from 'hyparquet-writer'
import {parquetMetadata,parquetMetadataAsync,parquetReadObjects,type FileMetaData} from 'hyparquet'
import {makeBackup,readBackup} from '../storage/store'

type Backup=Awaited<ReturnType<typeof makeBackup>>
const FORMAT='study-desktop-backup/v1'
const TABLES=['entries','progress','positions','history','assets'] as const
const COLS=['record_type','record_id','payload_json','attachment_bytes']
const MAX_ROWS=1_000_000
const MAX_BYTES=512*1024*1024
function checkBounds(metadata:FileMetaData){
 const count=Number(metadata.num_rows)
 if(!Number.isSafeInteger(count)||count<1||count>MAX_ROWS)throw bad('The backup row count is unsupported.')
 let expected=0,expanded=0
 for(const g of metadata.row_groups){const rows=Number(g.num_rows),bytes=Number(g.total_byte_size);if(!Number.isSafeInteger(rows)||rows<1||!Number.isSafeInteger(bytes)||bytes<0)throw bad();expected+=rows;expanded+=bytes}
 if(expected!==count||!Number.isSafeInteger(expanded)||expanded>MAX_BYTES)throw bad('The expanded backup exceeds the supported in-memory size.')
 return count
}

function bad(message='This is not a valid Study Desktop Parquet backup.'){return new Error(message)}
function toBytes(s:string):Uint8Array<ArrayBuffer>{
 const decoded=atob(s),bytes=new Uint8Array(decoded.length)
 for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i)
 return bytes
}
function toBase64(bytes:Uint8Array){
 // Avoid spreading arbitrarily large byte arrays onto the JS argument stack.
 let binary=''
 for(let i=0;i<bytes.length;i+=0x4000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x4000))
 return btoa(binary)
}
export function encodeParquet(data:Backup):ArrayBuffer{
 const kinds:string[]=[],ids:string[]=[],json:string[]=[],binary:(Uint8Array|null)[]=[],utf8=new TextEncoder();let rawBytes=0
 const add=(kind:string,id:string,payload:object,bytes:Uint8Array|null=null)=>{
  if(kinds.length>=MAX_ROWS)throw bad('This workspace exceeds the supported backup row count.')
  const text=JSON.stringify(payload);rawBytes+=utf8.encode(kind).length+utf8.encode(id).length+utf8.encode(text).length+(bytes?.byteLength??0);if(rawBytes>MAX_BYTES)throw bad('This backup exceeds the supported in-memory size.');kinds.push(kind);ids.push(id);json.push(text);binary.push(bytes)
 }
 add('manifest',FORMAT,{format:FORMAT,version:data.version,prefs:data.prefs})
 for(const table of TABLES){
  if(table==='assets'){
   for(const asset of data.assets){
    const {id,data:base64,...rest}=asset
    add(table,id,rest,toBytes(base64))
   }
  }else for(const record of data[table]){
   const {id,...rest}=record
   add(table,id,rest)
  }
 }
 const packed=parquetWriteBuffer({
  columnData:[
   {name:COLS[0],data:kinds,type:'STRING',nullable:false},
   {name:COLS[1],data:ids,type:'STRING',nullable:false},
   {name:COLS[2],data:json,type:'STRING',nullable:false},
   {name:COLS[3],data:binary,type:'BYTE_ARRAY',nullable:true}
  ],codec:'SNAPPY',rowGroupSize:10000,statistics:false,createdBy:'Study Desktop',
  kvMetadata:[{key:'study-desktop-format',value:FORMAT}]
 })
 if(packed.byteLength>MAX_BYTES)throw bad('This backup exceeds the supported in-memory size.');checkBounds(parquetMetadata(packed));return packed
}
export async function decodeParquet(blob:Blob):Promise<Backup>{
 if(blob.size<12||blob.size>MAX_BYTES)throw bad('Choose a valid Parquet backup of at most 512 MiB.')
 const magic=(bytes:Uint8Array)=>bytes[0]===80&&bytes[1]===65&&bytes[2]===82&&bytes[3]===49
 const first=new Uint8Array(await blob.slice(0,4).arrayBuffer())
 const last=new Uint8Array(await blob.slice(-8).arrayBuffer())
 const footerLength=new DataView(last.buffer).getUint32(0,true)
 if(!magic(first)||!magic(last.subarray(4))||footerLength<1||footerLength>blob.size-12||footerLength>16*1024*1024)throw bad()
 const file={byteLength:blob.size,slice:(start:number,end?:number)=>blob.slice(start,end).arrayBuffer()}
 const metadata=await parquetMetadataAsync(file)
 const count=checkBounds(metadata)
 if(!metadata.key_value_metadata?.some(x=>x.key==='study-desktop-format'&&x.value===FORMAT))throw bad()
 const schema=metadata.schema
 if(schema.length!==5||schema[0].num_children!==4||COLS.some((x,i)=>schema[i+1].name!==x||schema[i+1].type!=='BYTE_ARRAY'))throw bad()
 let prefs:Backup['prefs']|undefined
 const out={version:2,prefs:undefined,entries:[],progress:[],positions:[],history:[],assets:[]} as unknown as Backup
 for(let offset=0;offset<count;offset+=10000){
  const rows=await parquetReadObjects({file,metadata,columns:COLS,rowStart:offset,rowEnd:Math.min(offset+10000,count),utf8:false})
  if(rows.length!==Math.min(10000,count-offset))throw bad()
  for(const r of rows){
   const kind=r[COLS[0]],id=r[COLS[1]],raw=r[COLS[2]],bytes=r[COLS[3]]
   if(typeof kind!=='string'||typeof id!=='string'||typeof raw!=='string')throw bad()
   const payload:unknown=JSON.parse(raw)
   if(!payload||typeof payload!=='object'||Array.isArray(payload))throw bad()
   const p=payload as Record<string,unknown>
   if(kind==='manifest'){
    if(prefs||id!==FORMAT||p.format!==FORMAT||p.version!==2||!p.prefs||typeof p.prefs!=='object'||bytes!=null)throw bad()
    prefs=p.prefs as Backup['prefs'];continue
   }
   if(!TABLES.some(t=>t===kind)||!id||Object.hasOwn(p,'id'))throw bad()
   if(kind==='assets'){
    if(!(bytes instanceof Uint8Array)||typeof p.name!=='string'||typeof p.mime!=='string'||Object.hasOwn(p,'data'))throw bad()
    out.assets.push({id,name:p.name,mime:p.mime,data:toBase64(bytes)})
   }else{
    if(bytes!=null)throw bad()
    ;(out[kind as Exclude<typeof TABLES[number],'assets'>] as unknown[]).push({...p,id})
   }
  }
 }
 if(!prefs)throw bad()
 out.prefs=prefs
 return out
}
export async function exportParquet(){
 const data=encodeParquet(await makeBackup())
 const url=URL.createObjectURL(new Blob([data],{type:'application/vnd.apache.parquet'}))
 const a=document.createElement('a');a.href=url;a.download='Study-Desktop-'+new Date().toISOString().slice(0,10)+'.parquet';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export async function readParquet(file:File){
 try{
  const data=await decodeParquet(file)
  return await readBackup(new File([JSON.stringify(data)],'study-desktop-import.json',{type:'application/json'}))
 }catch(e){throw bad('Cannot import this Parquet backup: '+(e instanceof Error?e.message:'invalid file'))}
}
