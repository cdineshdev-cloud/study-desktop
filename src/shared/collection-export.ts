/** Full committed collection visual export. Never serializes a viewport or writes data. */
import {type Entry,get,kids,trashed,unsaved,title,linkedStickyRows,linkedNote,stickyLinkedNoteId,isCollection,collectionItemKind,STICKY_LABEL} from '../storage/store'
import {getCollectionDraftActionsSnapshot,displayFileName,displayPath} from '../desktop/collection-routing'
import {prepareNoteExport,printPreparedArticle,encodePreparedPng,measurePreparedArticle,downloadVisualBlob,VISUAL_EXPORT_MAX_HEIGHT} from '../features/notes/note-export'
import {sanitizeDiagram} from '../features/flowcharts/mermaid-svg'
import {linkedFlowchartIds,savedFlowchart} from '../features/flowcharts/linked-flowchart'
import type {RawDiagram} from '../features/flowcharts/mermaid-policy'

export type CollectionExportRow={id:string;title:string;group?:string;fields?:readonly {label:string;value:string}[];richHtml?:string;linkedNotes?:readonly {title:string;html:string}[];diagram?:{source:string;raw?:RawDiagram;warning?:string}}
export type CollectionExportBuilder=(row:Entry,ctx:{signal:AbortSignal})=>Promise<CollectionExportRow>
const MAX_ROWS=5000,MAX_IMAGES=240,MAX_MEDIA_BYTES=48*1024*1024,MAX_HTML=8_000_000,MAX_SHEETS=150,MAX_ZIP_BYTES=160*1024*1024
const order=(a:Entry,b:Entry)=>b.updated-a.updated||a.id.localeCompare(b.id)
const signature=(v:unknown)=>JSON.stringify(v)
function getSavedCollection(ownerId:string){
 const owner=get(ownerId)
 if(!owner||!isCollection(owner.type)||trashed(ownerId))throw Error('This collection is no longer available.')
 const expected=collectionItemKind(owner.type)
 const rows=kids(ownerId).filter(x=>!trashed(x.id)).sort(order)
 if(rows.some(r=>r.parentId!==ownerId||r.type!==expected||(owner.type==='stickies'&&r.label!==STICKY_LABEL)||(owner.type==='notes'&&r.label===STICKY_LABEL)))throw Error('This collection contains an incompatible saved item. Export a workspace backup instead.')
 if(rows.length>MAX_ROWS)throw Error('Too many items for a safe visual export. Export a workspace backup or divide the collection.')
 const linked=new Map<string,readonly Entry[]>()
 if(owner.type==='notes')for(const r of rows)linked.set(r.id,linkedStickyRows(r.id).slice())
 const related=owner.type==='stickies'?rows.map(row=>{const target=linkedNote(row);return [stickyLinkedNoteId(row)??null,target??null,target?displayPath(target.id):null]}):[]
 const diagramIds=new Set<string>();for(const row of [...rows,...[...linked.values()].flat()])for(const id of linkedFlowchartIds(row.html??''))diagramIds.add(id)
 const relatedDiagrams=[...diagramIds].sort().map(id=>[id,savedFlowchart(id)??null])
 return {owner,rows,linked,related,relatedDiagrams}
}
export function snapshotCollectionExportRows(ownerId:string){
 if(getCollectionDraftActionsSnapshot().some(x=>x.ownerId===ownerId))throw Error('Save or cancel changes in this collection before exporting.')
 const {owner,rows,linked,related,relatedDiagrams}=getSavedCollection(ownerId)
 const linkedSignature=()=>signature([...linked.entries()])
 const original=signature([owner,rows,linkedSignature(),related,relatedDiagrams])
 if(unsaved())throw Error('Wait for pending changes to finish or Save / Cancel before exporting.')
 const stillCurrent=()=>{try{if(unsaved()||getCollectionDraftActionsSnapshot().some(x=>x.ownerId===ownerId))return false;const curr=getSavedCollection(ownerId);return original===signature([curr.owner,curr.rows,signature([...curr.linked.entries()]),curr.related,curr.relatedDiagrams])}catch{return false}}
 // Shallow copies isolate builders from the actual store; all Entry fields are scalar.
 return {owner:{...owner},rows:rows.map(r=>({...r})),linked:new Map([...linked].map(([id,v])=>[id,v.map(r=>({...r}))])),stillCurrent}
}
const assertCurrent=(signal:AbortSignal,valid:()=>boolean)=>{signal.throwIfAborted();if(!valid())throw Error('Collection changed during export. Save your changes and try again. Nothing was exported.')}
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string,cls?:string){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node}
function fileName(name:string,ext:string){return (name.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_').slice(0,115)||'Study collection')+'.'+ext}
function newArticle(name:string,subtitle:string){const article=el('article'),head=el('header',undefined,'collection-export-heading');head.append(el('h1',name),el('p',subtitle,'meta'));article.append(head);return article}
export async function prepareCollectionExport(ownerId:string,{buildRow,signal=new AbortController().signal}:{buildRow:CollectionExportBuilder;signal?:AbortSignal}){
 const snap=snapshotCollectionExportRows(ownerId),name=displayFileName(snap.owner)
 assertCurrent(signal,snap.stillCurrent)
 if(!snap.rows.length)throw Error('This file has no saved entries to export.')
 const article=newArticle(name,snap.rows.length+' saved entries · Full file')
 let images=0,imageBytes=0,htmlBytes=0
 const groups=new Map<string,HTMLElement[]>()
 for(const [index,saved] of snap.rows.entries()){
  signal.throwIfAborted();if(index%64===0)assertCurrent(signal,snap.stillCurrent)
  const row=await buildRow(saved,{signal})
  if(row.id!==saved.id)throw Error('Export row identity does not match the saved item.')
  const rich=row.richHtml??saved.html??'',linked=snap.linked.get(saved.id)??[]
  htmlBytes+=rich.length+row.title.length+(row.group?.length??0)+(row.diagram?.source.length??0)+(row.diagram?.warning?.length??0)+(row.fields?.reduce((n,f)=>n+f.label.length+f.value.length,0)??0)+linked.reduce((n,x)=>n+(x.html?.length??0)+x.name.length,0)
  if(htmlBytes>MAX_HTML)throw Error('This collection is too large for a single safe visual export. Split the collection or use a workspace backup.')
  // The original per-note renderer handles rich HTML and exact local raster
  // assets. Linked rows come from the committed snapshot, not visible UI.
  const prepared=await prepareNoteExport({...saved,name:row.title,html:rich},linked,signal)
  signal.throwIfAborted()
  images+=prepared.images;imageBytes+=prepared.imageBytes
  if(images>MAX_IMAGES||imageBytes>MAX_MEDIA_BYTES)throw Error('Too many image bytes for a safe full-file export; use a workspace backup or split this file.')
  const invalid=Array.from(prepared.article.querySelectorAll('.file-label')).find(x=>x.textContent?.startsWith('Image unavailable:'))
  if(invalid)throw Error('Export stopped: '+invalid.textContent+'. Restore the image first; no partial export was produced.')
  const block=el('section',undefined,'collection-export-row')
  const group=row.group??'';let groupRows=groups.get(group);if(!groupRows){groupRows=[];groups.set(group,groupRows);if(group)block.append(el('h2',group,'collection-export-group'))}
  block.append(el('h3',row.title))
  for(const f of row.fields??[]){const p=el('p',undefined,'collection-export-field');p.append(el('strong',f.label+': '),document.createTextNode(f.value));block.append(p)}
  const body=prepared.article.querySelector(':scope>section');if(body)block.append(body)
  if(row.diagram){
   block.append(el('h4','Diagram'),el('pre',row.diagram.source))
   if(row.diagram.raw){
    if(images>=MAX_IMAGES)throw Error('Too many image bytes for a safe full-file export; use a workspace backup or split this file.')
    const d=sanitizeDiagram(row.diagram.raw),bytes=new TextEncoder().encode(d.svg).length
    if(imageBytes+bytes>MAX_MEDIA_BYTES)throw Error('Too many image bytes for a safe full-file export; use a workspace backup or split this file.')
    images++;imageBytes+=bytes
    const img=el('img');img.alt=row.title+' diagram';img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(d.svg);img.style.width='100%';img.style.height='auto';block.append(img)
   }
   else block.append(el('p',row.diagram.warning||'Diagram unavailable; original source preserved.','file-label'))
  }
  groupRows.push(block)
 }
 for(const blocks of groups.values())article.append(...blocks)
 assertCurrent(signal,snap.stillCurrent)
 return {article,name,rows:snap.rows.length,stillCurrent:snap.stillCurrent,signal}
}
/** ZIP STORE, UTF-8 filenames; all sheets complete before a single download. */
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0})
function crc(bytes:Uint8Array){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^crcTable[(c^b)&255];return(c^0xffffffff)>>>0}
/** Reserve the sheet number before truncating the title. UTF-8 member
 * filenames stay below the usual 255-byte filesystem component limit, and
 * slicing never splits an astral Unicode character. */
function pngSheetName(name:string,index:number){
 const suffix='-'+String(index).padStart(3,'0'),ending=suffix+'.png',encoder=new TextEncoder()
 const cleaned=name.trimStart().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_')
 let stem='',bytes=encoder.encode(ending).length
 for(const char of cleaned){
  const cp=char.codePointAt(0)!,safe=cp>=0xd800&&cp<=0xdfff?'_':char,size=encoder.encode(safe).length
  if(stem.length+safe.length+suffix.length>115||bytes+size>240)break
  stem+=safe;bytes+=size
 }
 return stem+ending
}
export async function zipPngSheets(sheets:readonly Blob[],name:string){
 if(!sheets.length||sheets.length>MAX_SHEETS)throw Error('Too many PNG sheets. Use PDF for the full collection.')
 const local:BlobPart[]=[],central:BlobPart[]=[];let offset=0,centralBytes=0;const encoder=new TextEncoder()
 for(let i=0;i<sheets.length;i++){
  const png=sheets[i],bytes=new Uint8Array(await png.arrayBuffer())
  if(bytes.length<8||![137,80,78,71,13,10,26,10].every((b,j)=>bytes[j]===b))throw Error('PNG sheet is invalid.')
  const label=encoder.encode(pngSheetName(name,i+1)),sum=crc(bytes),l=new Uint8Array(30),v=new DataView(l.buffer)
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,0x21,true);v.setUint32(14,sum,true);v.setUint32(18,png.size,true);v.setUint32(22,png.size,true);v.setUint16(26,label.length,true)
  const c=new Uint8Array(46),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,0x21,true);cv.setUint32(16,sum,true);cv.setUint32(20,png.size,true);cv.setUint32(24,png.size,true);cv.setUint16(28,label.length,true);cv.setUint32(42,offset,true)
  local.push(l,label,png);central.push(c,label);offset+=l.length+label.length+png.size;centralBytes+=c.length+label.length
  if(offset+centralBytes>MAX_ZIP_BYTES)throw Error('PNG sheets are too large. Use PDF for the full collection.')
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,sheets.length,true);e.setUint16(10,sheets.length,true);e.setUint32(12,centralBytes,true);e.setUint32(16,offset,true)
 return new Blob([...local,...central,end],{type:'application/zip'})
}
export async function exportCollectionVisual(ownerId:string,format:'pdf'|'png',options:{buildRow:CollectionExportBuilder;signal?:AbortSignal}){
 const p=await prepareCollectionExport(ownerId,options),valid=()=>!p.signal.aborted&&p.stillCurrent();assertCurrent(p.signal,p.stillCurrent)
 if(format==='pdf'){if(!await printPreparedArticle(p.article,valid))throw Error('Export cancelled or changed.');return}
 const layout=await measurePreparedArticle(p.article);assertCurrent(p.signal,p.stillCurrent)
 if(layout.height<=VISUAL_EXPORT_MAX_HEIGHT){const png=await encodePreparedPng(p.article,valid);if(!png)throw Error('Export cancelled or changed.');assertCurrent(p.signal,p.stillCurrent);downloadVisualBlob(png,fileName(p.name,'png'));return}
 // Individually measured full row blocks, never crop content. Pack under a
 // conservative reserve for heading/padding and verify every sheet in renderer.
 const rowNodes=Array.from(p.article.children).slice(1);if(layout.blocks.length!==rowNodes.length+1)throw Error('Full export layout mismatch.')
 const groups:Element[][]=[];let current:Element[]=[],estimated=0
 for(let i=0;i<rowNodes.length;i++){const b=layout.blocks[i+1],h=Math.ceil(b.bottom-b.top)+30
  if(h>VISUAL_EXPORT_MAX_HEIGHT-240)throw Error('One entry is too large for a safe PNG sheet. Use PDF for the full file; nothing was cropped.')
  if(current.length&&estimated+h>VISUAL_EXPORT_MAX_HEIGHT-240){groups.push(current);current=[];estimated=0}
  current.push(rowNodes[i]);estimated+=h
 }if(current.length)groups.push(current)
 if(groups.length>MAX_SHEETS)throw Error('Too many PNG sheets. Use PDF for the full collection.')
 const sheets:Blob[]=[];let bytes=0
 for(let i=0;i<groups.length;i++){assertCurrent(p.signal,p.stillCurrent)
  const page=newArticle(p.name,'Full file · Sheet '+(i+1)+' of '+groups.length+' · '+p.rows+' saved entries')
  page.append(...groups[i].map(n=>n.cloneNode(true)))
  const png=await encodePreparedPng(page,valid);if(!png)throw Error('Export cancelled or changed.');sheets.push(png);bytes+=png.size
  if(bytes>MAX_ZIP_BYTES)throw Error('Too many PNG sheet bytes; use PDF for the full file.')
 }
 const zip=await zipPngSheets(sheets,p.name);assertCurrent(p.signal,p.stillCurrent);downloadVisualBlob(zip,fileName(p.name+'-PNG-sheets','zip'))
}
