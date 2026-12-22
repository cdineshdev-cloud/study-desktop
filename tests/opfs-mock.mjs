// Synthetic OPFS File System Access API. Small payloads retain exact bytes;
// sparse mode tracks logical large-file writes without constructing 68 MiB RAM fixtures.
const notFound=()=>new DOMException('not found','NotFoundError')
const quota=()=>new DOMException('synthetic quota exhausted','QuotaExceededError')
class MockFile {
 constructor(name,settings,log){
  this.name=name;this.kind='file';this.settings=settings;this.log=log;this.size=0;this.parts=[];this.modified=Date.now();
  if(settings.noWriter)this.createWritable=undefined
 }
 async createWritable(){
  let bytes=0,parts=[],closed=false;const file=this,archive=this.name.endsWith('.sdesk'),sparse=archive&&this.settings.sparse===true
  return{
   async write(value){
    if(closed)throw Error('writer closed')
    const b=new Blob([value]);file.log.maxChunk=Math.max(file.log.maxChunk,b.size);file.log.bytesWritten+=b.size
    if(archive&&file.settings.failWriteAt!==undefined&&bytes+b.size>file.settings.failWriteAt)throw quota()
    bytes+=b.size;if(!sparse)parts.push(b)
   },
   async close(){
    if(closed)throw Error('writer closed')
    if(file.name.endsWith('.ready.json')&&file.settings.failMarker)throw quota()
    closed=true;file.size=bytes;file.parts=parts;file.modified=Date.now();file.log.closed.push(file.name)
   },
   async abort(){closed=true;parts=[];file.log.aborted.push(file.name)}
  }
 }
 async createSyncAccessHandle(){
  if(!this.settings.syncWriter)throw new DOMException('sync unsupported','NotSupportedError')
  const file=this;let content=new Uint8Array(0),closed=false
  return {
   truncate(size){assertOpen();const next=new Uint8Array(size);next.set(content.subarray(0,size));content=next},
   write(bytes,{at}){assertOpen();const n=Math.min(bytes.length,file.settings.shortWrite??bytes.length),required=at+n;if(required>content.length){const next=new Uint8Array(required);next.set(content);content=next}content.set(bytes.subarray(0,n),at);return n},
   flush(){assertOpen();file.log.closed.push('flush:'+file.name)},
   close(){assertOpen();closed=true;file.parts=[new Blob([content])];file.size=content.length;file.modified=Date.now();file.log.closed.push(file.name)}
  }
  function assertOpen(){if(closed)throw Error('sync handle closed')}
 }
 async getFile(){
  if(this.settings.sparse&&this.name.endsWith('.sdesk'))return {name:this.name,size:this.size,lastModified:this.modified,text(){throw Error('Large file should not be read into memory')},arrayBuffer(){throw Error('Large file should not be read into memory')}}
  return new File(this.parts,this.name,{lastModified:this.modified})
 }
}
class MockDir {
 constructor(name,settings,log){this.name=name;this.kind='directory';this.settings=settings;this.log=log;this.children=new Map()}
 async getDirectoryHandle(name,{create=false}={}){
  let dir=this.children.get(name)
  if(!dir){if(!create)throw notFound();dir=new MockDir(name,this.settings,this.log);this.children.set(name,dir)}
  if(dir.kind!=='directory')throw Error('not directory');return dir
 }
 async getFileHandle(name,{create=false}={}){
  let file=this.children.get(name)
  if(!file){if(!create)throw notFound();file=new MockFile(name,this.settings,this.log);this.children.set(name,file)}
  if(file.kind!=='file')throw Error('not file');return file
 }
 async removeEntry(name){if(!this.children.has(name))throw notFound();this.log.removed.push(name);this.children.delete(name)}
 async *entries(){yield* this.children.entries()}
 usage(){return [...this.children.values()].reduce((n,h)=>n+(h.kind==='file'?h.size:h.usage()),0)}
}
export function mockStorage(settings={}){
 const log={bytesWritten:0,maxChunk:0,closed:[],aborted:[],removed:[]},root=new MockDir('',settings,log)
 const manager={async getDirectory(){return root},async estimate(){return {quota:settings.quota??1024**3,usage:root.usage()+(settings.baseUsage??0)}},async persisted(){return settings.persistent??false},async persist(){settings.persistent=true;return true}}
 if(settings.noOpfs)delete manager.getDirectory
 return {settings,root,manager,log,async directory(){return root.getDirectoryHandle('study-desktop-portable-downloads-v1',{create:true})}}
}
