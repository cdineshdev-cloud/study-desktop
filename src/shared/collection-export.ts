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
type NamedVisual={name:string;blob:Blob}
async function zipNamedVisuals(sheets:readonly NamedVisual[]){
 if(!sheets.length||sheets.length>MAX_SHEETS)throw Error('Too many visual files. Use full-file Print / Save as PDF.')
 const names=new Set<string>()
 const local:BlobPart[]=[],central:BlobPart[]=[];let offset=0,centralBytes=0;const encoder=new TextEncoder()
 for(let i=0;i<sheets.length;i++){
  const {name,blob:png}=sheets[i],bytes=new Uint8Array(await png.arrayBuffer()),pdf=name.endsWith('.pdf')
  if(pdf){if(bytes.length<16||new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-'||!new TextDecoder().decode(bytes.subarray(Math.max(0,bytes.length-16))).includes('%%EOF'))throw Error('Individual PDF is invalid.')}
  else if(bytes.length<8||![137,80,78,71,13,10,26,10].every((b,j)=>bytes[j]===b))throw Error('PNG sheet is invalid.')
  const key=name.normalize('NFC').toLowerCase();if(names.has(key)||(!pdf&&!name.endsWith('.png'))||/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name))throw Error('Invalid or duplicate visual filename.');names.add(key)
  const label=encoder.encode(name);if(label.length>240)throw Error('Visual filename is too long.');const sum=crc(bytes),l=new Uint8Array(30),v=new DataView(l.buffer)
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,0x21,true);v.setUint32(14,sum,true);v.setUint32(18,png.size,true);v.setUint32(22,png.size,true);v.setUint16(26,label.length,true)
  const c=new Uint8Array(46),cv=new DataView(c.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,0x21,true);cv.setUint32(16,sum,true);cv.setUint32(20,png.size,true);cv.setUint32(24,png.size,true);cv.setUint16(28,label.length,true);cv.setUint32(42,offset,true)
  local.push(l,label,png);central.push(c,label);offset+=l.length+label.length+png.size;centralBytes+=c.length+label.length
  if(offset+centralBytes>MAX_ZIP_BYTES)throw Error('Visual files are too large for one ZIP. Split the collection or use full-file PDF.')
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,sheets.length,true);e.setUint16(10,sheets.length,true);e.setUint32(12,centralBytes,true);e.setUint32(16,offset,true)
 return new Blob([...local,...central,end],{type:'application/zip'})
}
export async function zipPngSheets(sheets:readonly Blob[],name:string){return zipNamedVisuals(sheets.map((blob,i)=>({blob,name:pngSheetName(name,i+1)})))}

/** Flat, UTF-8 and extraction-safe note names. Reserve page/collision suffix
 * before truncation; case-insensitive collisions include Unicode NFC. */
export function uniqueNotePngName(title:string,sheet:number,total:number,used:Set<string>){return uniqueNoteFileName(title,sheet,total,used,'png')}
function uniqueNoteFileName(title:string,sheet:number,total:number,used:Set<string>,extension:'png'|'pdf'){
 const encoder=new TextEncoder(),cleaned=title.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_').replace(/^[. ]+|[. ]+$/g,'')||'Note'
 const base=/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned)?'_'+cleaned:cleaned
 const page=total>1?' - Sheet '+String(sheet).padStart(3,'0')+' of '+String(total).padStart(3,'0'):''
 for(let i=1;i<=MAX_SHEETS+1;i++){
  const suffix=page+(i>1?' ('+i+')':'')+'.'+extension;let stem='',bytes=encoder.encode(suffix).length
  for(const char of base){const cp=char.codePointAt(0)!,safe=cp>=0xd800&&cp<=0xdfff?'_':char,len=encoder.encode(safe).length;if(bytes+len>240||stem.length+safe.length+suffix.length>160)break;stem+=safe;bytes+=len}
  const name=(stem.replace(/[. ]+$/g,'')||'Note')+suffix,key=name.normalize('NFC').toLowerCase()
  if(!used.has(key)){used.add(key);return name}
 }
 throw Error('Too many duplicate note filenames.')
}
async function notePngPages(article:HTMLElement,signal:AbortSignal,stillCurrent:()=>boolean,maxHeight=VISUAL_EXPORT_MAX_HEIGHT,allowTallBlock=false){
 const valid=()=>!signal.aborted&&stillCurrent()
 const body=article.querySelector(':scope>section'),heading=article.querySelector(':scope>h1'),meta=article.querySelector(':scope>.meta')
 if(!body||!heading||!meta)throw Error('Note export content is unavailable.')
 const layout=await measurePreparedArticle(article);assertCurrent(signal,stillCurrent)
 if(layout.height<=maxHeight)return [article]
 // A note longer than one canvas is divided at complete authored block boundaries.
 // Bare text is wrapped, never discarded; images/tables/linked notes remain intact.
 for(const node of Array.from(body.childNodes))if(node.nodeType===Node.TEXT_NODE&&node.textContent?.trim()){const wrapper=el('p');body.replaceChild(wrapper,node);wrapper.append(node)}
 const blocks=Array.from(body.children)
 if(!blocks.length)throw Error('This note is too long for a safe PNG. Use PDF; nothing was cropped.')
 const measured=await measurePreparedArticle(article,'article > section > *');assertCurrent(signal,stillCurrent)
 if(measured.blocks.length!==blocks.length)throw Error('Note sheet layout mismatch.')
 const groups:Element[][]=[];let group:Element[]=[],height=0
 const reserve=allowTallBlock?Math.max(140,Math.ceil(layout.blocks[1].bottom)+70):Math.max(260,Math.ceil(layout.blocks[1].bottom)+120)
 for(let i=0;i<blocks.length;i++){
  const b=measured.blocks[i],next=measured.blocks[i+1],h=allowTallBlock?Math.ceil(Math.max(b.bottom-b.top,next?next.top-b.top:0))+4:Math.ceil(b.bottom-b.top)+32
  if(h>VISUAL_EXPORT_MAX_HEIGHT-reserve)throw Error('One note block is too large for a safe image export. Use Print / Save as PDF; nothing was cropped.')
  if(h>maxHeight-reserve&&allowTallBlock){
   if(group.length){groups.push(group);group=[];height=0}
   groups.push([blocks[i]]);continue
  }
  if(group.length&&height+h>maxHeight-reserve){groups.push(group);group=[];height=0}
  group.push(blocks[i]);height+=h
 }
 if(group.length)groups.push(group)
 if(groups.length>MAX_SHEETS)throw Error('Too many note PNG sheets.')
 const pages:HTMLElement[]=[]
 for(const [i,nodes] of groups.entries()){
  if(!valid())throw Error('Export cancelled or changed.')
  const page=el('article'),details=meta.cloneNode(true) as HTMLElement,section=el('section')
  details.append(document.createTextNode('  ·  Sheet '+(i+1)+' of '+groups.length))
  section.append(...nodes.map(n=>n.cloneNode(true)))
  page.append(heading.cloneNode(true),details,section);pages.push(page)
 }
 return pages
}
type NoteZipOptions={signal?:AbortSignal;onProgress?:(done:number,total:number)=>void}
export function exportNotesPngZip(ownerId:string,options:NoteZipOptions={}){return exportNotesVisualZip(ownerId,'png',options)}
export function exportNotesPdfZip(ownerId:string,options:NoteZipOptions={}){return exportNotesVisualZip(ownerId,'pdf',options)}
async function exportNotesVisualZip(ownerId:string,format:'png'|'pdf',{signal=new AbortController().signal,onProgress}:NoteZipOptions){
 const PDF=format==='pdf'?await import('pdf-lib'):undefined
 const pageWidth=595.28,pageHeight=841.89,margin=12,maxPdfNotePixels=40_000_000

 const snap=snapshotCollectionExportRows(ownerId)
 if(snap.owner.type!=='notes')throw Error('Individual visual ZIP is available for Notes collections.')
 if(!snap.rows.length)throw Error('This file has no saved notes to export.')
 if(snap.rows.length>MAX_SHEETS)throw Error('Too many notes for a safe visual ZIP. Split the collection or use full-file PDF.')
 const valid=()=>!signal.aborted&&snap.stillCurrent(),files:NamedVisual[]=[],used=new Set<string>()
 let bytes=0,images=0,imageBytes=0,htmlBytes=0,pageCount=0
 for(const [index,row] of snap.rows.entries()){
  assertCurrent(signal,snap.stillCurrent);onProgress?.(index+1,snap.rows.length)
  const linked=snap.linked.get(row.id)??[]
  htmlBytes+=(row.html?.length??0)+row.name.length+linked.reduce((n,x)=>n+(x.html?.length??0)+x.name.length,0)
  if(htmlBytes>MAX_HTML)throw Error('This collection is too large for a safe visual ZIP. Use a workspace backup or split the file.')
  const prepared=await prepareNoteExport(row,linked,signal);assertCurrent(signal,snap.stillCurrent)
  images+=prepared.images;imageBytes+=prepared.imageBytes
  if(images>MAX_IMAGES||imageBytes>MAX_MEDIA_BYTES)throw Error('Too many image bytes for a safe full-file export; use a workspace backup or split this file.')
  if(prepared.nonVisual)throw Error('Export stopped: '+(prepared.article.querySelector('.file-label')?.textContent||'A linked attachment is unavailable')+'. Restore the attachment first; no partial export was produced.')
  const pages=await notePngPages(prepared.article,signal,snap.stillCurrent,PDF?1100:VISUAL_EXPORT_MAX_HEIGHT,!!PDF)
  pageCount+=pages.length;if(pageCount>MAX_SHEETS)throw Error('Too many visual pages. Split the collection or use full-file PDF.')
  const pdf=PDF?await PDF.PDFDocument.create():undefined
  let notePixels=0
  if(pdf){pdf.setTitle(title(row));pdf.setSubject('Image-based note export');pdf.setProducer('Study Desktop')}
  for(const [i,page] of pages.entries()){
   assertCurrent(signal,snap.stillCurrent)
   const png=await encodePreparedPng(page,valid);if(!png)throw Error('Export cancelled or changed.')
   if(pdf){
    // Bound decoded PDF image pixels before library decode. The PNG header is
    // generated by the local canvas encoder; it is never a remote/user PDF.
    const header=new DataView(await png.slice(0,24).arrayBuffer()),width=header.getUint32(16),height=header.getUint32(20)
    notePixels+=width*height;if(notePixels>maxPdfNotePixels)throw Error('One note is too large for a safe image-based PDF. Use full-file Print / Save as PDF.')
    const image=await pdf.embedPng(await png.arrayBuffer()),w=pageWidth-2*margin,h=image.height*w/image.width
    const actualHeight=Math.max(pageHeight,h+2*margin),pdfPage=pdf.addPage([pageWidth,actualHeight])
    pdfPage.drawImage(image,{x:margin,y:actualHeight-margin-h,width:w,height:h})
   }else{files.push({name:uniqueNotePngName(title(row),i+1,pages.length,used),blob:png});bytes+=png.size}
   if(files.length>MAX_SHEETS||bytes>MAX_ZIP_BYTES)throw Error('Too many visual files or bytes. Split the collection or use full-file PDF.')
  }
  if(pdf){
   assertCurrent(signal,snap.stillCurrent)
   const data=await pdf.save({addDefaultPage:false,objectsPerTick:20}),blob=new Blob([new Uint8Array(data)],{type:'application/pdf'})
   files.push({name:uniqueNoteFileName(title(row),1,1,used,'pdf'),blob});bytes+=blob.size
   if(bytes>MAX_ZIP_BYTES)throw Error('Individual PDFs are too large for one ZIP. Split the collection.')
  }
 }
 const zip=await zipNamedVisuals(files);assertCurrent(signal,snap.stillCurrent)
 downloadVisualBlob(zip,fileName(displayFileName(snap.owner)+'-individual-'+format.toUpperCase(),'zip'))
 return {notes:snap.rows.length,files:files.length,bytes:zip.size}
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
