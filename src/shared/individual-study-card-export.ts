import {get,trashed,unsaved,clean,isCollection,collectionItemKind,STICKY_LABEL,linkedNote,stickyLinkedNoteId,type Entry} from '../storage/store'
import {beginOperationProgress} from './operation-progress'
import {displayPath,getCollectionDraftActionsSnapshot} from '../desktop/collection-routing'
import {stickyExportArticle,stickyExportCard} from './sticky-visual-export'
import type {CollectionExportBuilder} from './collection-export'
import {linkedFlowchartIds,savedFlowchart} from '../features/flowcharts/linked-flowchart'

/** Exact committed child identity, not a card's current face or filtered view. */
export function assertSavedStudyCard(ownerId:string,row:Entry){
 const owner=get(ownerId)
 if(!owner||!isCollection(owner.type)||owner.type==='notes'||trashed(ownerId)||row.parentId!==ownerId||row.type!==collectionItemKind(owner.type)||get(row.id)!==row||trashed(row.id)||(owner.type==='stickies'&&row.label!==STICKY_LABEL))throw Error('This saved item changed or is unavailable. Reopen it and try again.')
 if(getCollectionDraftActionsSnapshot().some(x=>x.ownerId===ownerId))throw Error('Save or cancel changes in this file first.')
 return row
}

const element=(tag:string,text?:string)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node}
const fileName=(name:string)=>{const cleaned=name.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_');let stem='';for(const c of cleaned){if(stem.length+c.length>115)break;stem+=c}return (stem||'Study item')+'.png'}

/** Prepares shared PDF/PNG visual content from a single immutable saved item.
 * Existing row builders own type-specific fields and diagram generation. The
 * same rich-content sanitizer and local raster resolver as Notes owns media. */
export async function prepareSavedStudyCard(ownerId:string,row:Entry,buildRow:CollectionExportBuilder,signal=new AbortController().signal){
 assertSavedStudyCard(ownerId,row);if(unsaved())throw Error('Wait for pending changes or Save / Cancel before exporting.')
 const diagramIds=linkedFlowchartIds(row.html??'')
 const related=()=>{const note=linkedNote(row);return JSON.stringify([stickyLinkedNoteId(row)??null,note??null,note?displayPath(note.id):null,diagramIds.map(id=>[id,savedFlowchart(id)??null])])}
 const snapshot=related()
 const stillCurrent=()=>{try{assertSavedStudyCard(ownerId,row);return !signal.aborted&&!unsaved()&&related()===snapshot}catch{return false}}
 const check=()=>{signal.throwIfAborted();if(!stillCurrent())throw Error('The saved item or its links changed during export. Nothing was exported.')}
 check();const data=await buildRow({...row},{signal});check()
 if(data.id!==row.id)throw Error('Export row identity does not match the saved item.')
 if(get(ownerId)?.type==='stickies'){
  const {prepareNoteExport}=await import('../features/notes/note-export');check()
  const prepared=await prepareNoteExport({...row,html:data.richHtml??row.html??''},[],signal);check()
  if(prepared.nonVisual)throw Error('Export stopped: an attachment is unavailable. Restore the content first.')
  const body=prepared.article.querySelector<HTMLElement>(':scope>section');if(!body)throw Error('Sticky export body is unavailable.')
  const article=stickyExportArticle();article.append(stickyExportCard(body))
  return {article,title:data.title,stillCurrent,check,sticky:true}
 }
 const content=element('div')
 for(const field of data.fields??[]){
  const p=element('p');p.append(element('strong',field.label+': '),document.createTextNode(field.value));content.append(p)
 }
 const rich=element('div');rich.innerHTML=clean(data.richHtml??row.html??'');content.append(rich)
 if(data.linkedNotes?.length){content.append(element('h2','Linked notes'));for(const note of data.linkedNotes){content.append(element('h3',note.title));const detail=element('div');detail.innerHTML=clean(note.html);content.append(detail)}}
 // The existing renderer sanitizes the entire string before its DOM is mounted.
 const {prepareNoteExport}=await import('../features/notes/note-export');check()
 const prepared=await prepareNoteExport({...row,name:data.title,html:content.innerHTML},[],signal);check()
 if(prepared.nonVisual)throw Error('Export stopped: '+(prepared.article.querySelector('.file-label')?.textContent||'An attachment is unavailable')+'. Restore the content first.')
 if(data.diagram){
  const body=prepared.article.querySelector(':scope>section');if(!body)throw Error('Export content is unavailable.')
  body.append(element('h2','Diagram'),element('pre',data.diagram.source))
  if(data.diagram.raw){
   const {sanitizeDiagram}=await import('../features/flowcharts/mermaid-svg');check()
   const diagram=sanitizeDiagram(data.diagram.raw),img=document.createElement('img')
   img.alt=data.title+' diagram';img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(diagram.svg);img.style.width='100%';img.style.height='auto';body.append(img)
  }else body.append(element('p',data.diagram.warning||'Diagram unavailable; original source preserved.'))
 }
 return {article:prepared.article,title:data.title,stillCurrent,check,sticky:false}
}
export async function exportSavedStudyCard(ownerId:string,row:Entry,format:'pdf'|'png',buildRow:CollectionExportBuilder,signal=new AbortController().signal):Promise<void>{
 const progress=beginOperationProgress('export','Preparing saved item',row.name)
 try{
  const prepared=await prepareSavedStudyCard(ownerId,row,buildRow,signal)
  const {printPreparedArticle,encodePreparedPng,downloadVisualBlob}=await import('../features/notes/note-export');prepared.check()
  if(prepared.sticky){const {exportStickyArticleVisual}=await import('./collection-export');prepared.check();await exportStickyArticleVisual(prepared.article,prepared.title,format,signal,prepared.stillCurrent);return}
  if(format==='pdf'){if(!await printPreparedArticle(prepared.article,prepared.stillCurrent))throw Error('Export cancelled or changed.');return}
  const blob=await encodePreparedPng(prepared.article,prepared.stillCurrent)
  if(!blob)throw Error('Export cancelled or changed.')
  prepared.check();downloadVisualBlob(blob,fileName(prepared.title))
 }finally{progress.end()}
}
