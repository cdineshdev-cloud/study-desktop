/** Standalone read-only HTML export of the committed workspace, a collection,
 * or one saved learning item. Not a portable backup: no DB/codec mutation,
 * recovery drafts, application credentials or live external dependencies. */
import {items,get,db,prefs,unsaved,title,kids,isCollection,STICKY_LABEL,allowedParent,linkedStickyRows,stickyLinkedNoteId,type Entry,type CollectionKind} from '../storage/store'
import {displayFileName,isCollectionChild,getCollectionDraftActionsSnapshot,subscribeCollectionDraftActions} from '../desktop/collection-routing'
import {selectionRaw,currentSelection} from '../storage/library-pointer'
import {appGroupScope,readAppGroups,appGroupEvent} from '../desktop/app-groups-state'
import {prepareNoteExport,downloadVisualBlob} from '../features/notes/note-export'
import {captureReadingNoteTheme} from '../features/notes/note-export-theme'
import {buildTermExportRow} from '../features/terms/term-export'
import {termExportCard,captureTermExportAppearance} from '../features/terms/term-visual-export'
import {buildConceptExportRow,arrangeConceptPanels} from '../features/concepts/concept-collection-export'
import {renderForExport} from '../features/flowcharts/flowchart-collection-export'
import {stickySavedTitle,stickyWideBody} from './sticky-visual-export'
import {diagramPalette} from '../features/flowcharts/diagram-theme'
import {renderStudyHtmlDocument,type StudyHtmlKind,type StudyHtmlSection,type StudyHtmlLocation,type StudyHtmlModel} from './workspace-html-renderer'

export type HtmlExportOptions={signal?:AbortSignal;onProgress?:(done:number,total:number)=>void}
type Scope={kind:'workspace'}|{kind:'collection'|'item';id:string}
export type PlannedItem={entry:Entry;kind:StudyHtmlKind;fileId:string;fileName:string;breadcrumb:readonly string[];linked:readonly Entry[]}
export type Snapshot={title:string;rows:PlannedItem[];locations:StudyHtmlLocation[]}
const MAX_WORKSPACE_RECORDS=25000,MAX_HTML_LEVELS=2000,MAX_ITEMS=5000,MAX_IMAGES=1000,MAX_MEDIA=48*1024*1024,MAX_AUTHORED=8_000_000,MAX_PATH_UNITS=8_000_000,MAX_HTML_BLOB=96*1024*1024
const collectionKind:Record<CollectionKind,StudyHtmlKind>={deck:'terms',notes:'notes',concepts:'concepts',flowcharts:'flowcharts',stickies:'sticky'}
const sorted=(a:Entry,b:Entry)=>a.order-b.order||a.id.localeCompare(b.id)
const noDrafts=()=>!unsaved()&&!getCollectionDraftActionsSnapshot().length
const failure=(why:string)=>Error(why+' Nothing was downloaded or changed.')
const checkScope=(scope:Scope)=>{if(scope.kind!=='workspace'&&!scope.id)throw failure('A saved file or item is required.')}
function kindOf(entry:Entry):StudyHtmlKind{
 switch(entry.type){case 'note':return entry.label===STICKY_LABEL?'sticky':'notes';case 'card':return 'terms';case 'concept':return 'concepts';case 'flowchart':return 'flowcharts';default:throw failure('The workspace contains an unsupported learning item.')}
}
function copy(entry:Entry){return {...entry}}
function safeName(name:string){
 const encoder=new TextEncoder(),clean=name.trim().replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_');let result='',bytes=5
 for(const c of clean){const size=encoder.encode(c).length;if(bytes+size>240)break;result+=c;bytes+=size}
 return (result||'Study Desktop')+'.html'
}
function guard(signal:AbortSignal,workspace:boolean,format='HTML'){
 signal.throwIfAborted()
 if(!noDrafts())throw failure('Save or cancel unsaved changes before exporting '+format+'.')
 const selected=db,pointer=selectionRaw(),active=currentSelection().active.name,themeName=prefs.theme
 if(selected.name!==active)throw failure('The active library changed. Reopen Study Desktop first.')
 const groupScope=workspace?appGroupScope():undefined,groupRaw=groupScope?localStorage.getItem(groupScope):undefined
 let changed=false
 const invalidate=()=>{changed=true}
 const onChange=(event:Event)=>{const detail=(event as CustomEvent<{kind?:string}>).detail;if(!detail||detail.kind!=='progress')invalidate()}
 const onStorage=(event:StorageEvent)=>{if(event.key===null||event.key===groupScope||event.key==='study.desktop.active-library.v1')invalidate()}
 window.addEventListener('study-change',onChange);window.addEventListener('study-library-replaced',invalidate);window.addEventListener('storage',onStorage)
 if(workspace)window.addEventListener(appGroupEvent,invalidate)
 const unsubscribe=subscribeCollectionDraftActions(()=>{if(!noDrafts())invalidate()})
 const stillCurrent=()=>{try{return !signal.aborted&&!changed&&selected===db&&selectionRaw()===pointer&&prefs.theme===themeName&&noDrafts()}catch{return false}}
 const check=()=>{signal.throwIfAborted();if(!stillCurrent()||groupScope&&localStorage.getItem(groupScope)!==groupRaw)throw failure('The saved workspace changed during '+format+' export. Retry using the latest saved content.')}
 const close=()=>{unsubscribe();window.removeEventListener('study-change',onChange);window.removeEventListener('study-library-replaced',invalidate);window.removeEventListener('storage',onStorage);if(workspace)window.removeEventListener(appGroupEvent,invalidate)}
 return {check,stillCurrent,close,groupScope,themeName}
}
/** Iterative ancestry, never recursive; reject malformed live relationships. */
function ancestry(entry:Entry):Entry[]{
 const seen=new Set<string>();const chain:Entry[]=[];let row:Entry|undefined=entry
 while(row){
  if(seen.has(row.id))throw failure('The saved folder hierarchy contains an invalid cycle.')
  if(chain.length>MAX_HTML_LEVELS)throw failure('This standalone HTML export supports up to '+MAX_HTML_LEVELS+' ancestor levels. Your folder nesting was not changed.')
  if(row.trash)throw failure('This saved item is in Trash.')
  chain.push(row);seen.add(row.id)
  if(!row.parentId)break
  const parent=get(row.parentId)
  if(!parent||!allowedParent(row,parent,false))throw failure('The saved hierarchy has a missing or invalid parent.')
  row=parent
 }
 return chain.reverse()
}
function location(entry:Entry,path:readonly string[]):StudyHtmlLocation{
 const kind=entry.type==='folder'?'folder':'file'
 return {id:entry.id,kind,name:displayFileName(entry),path,...(kind==='file'?{type:isCollection(entry.type)?collectionKind[entry.type]:kindOf(entry)}:{})}
}
function savedLinked(entry:Entry){
 if(entry.type!=='note'||entry.label===STICKY_LABEL)return []
 return linkedStickyRows(entry.id).map(copy)
}
function plan(entry:Entry,ancestors:readonly Entry[],linked?:readonly Entry[],cachedBreadcrumb?:readonly string[]):PlannedItem{
 const owner=ancestors.at(-1),collection=owner&&isCollection(owner.type)?owner:undefined
 if(collection&&!isCollectionChild(collection,entry))throw failure('A collection contains an incompatible saved item.')
 const breadcrumb=cachedBreadcrumb??(collection?ancestors.slice(0,-1):ancestors).map(displayFileName)
 return {entry:copy(entry),kind:collection?collectionKind[collection.type as CollectionKind]:kindOf(entry),fileId:collection?.id??entry.id,fileName:displayFileName(collection??entry),breadcrumb,linked:linked??savedLinked(entry)}
}
function measurePlan(snapshot:Snapshot){
 if(snapshot.rows.length>MAX_ITEMS)throw failure('Too many saved learning items for one standalone HTML document. Export smaller collections instead.')
 let authored=0,pathUnits=0
 for(const loc of snapshot.locations){pathUnits+=loc.name.length+loc.path.reduce((n,s)=>n+s.length+1,0)}
 for(const {entry,linked,breadcrumb} of snapshot.rows){
  pathUnits+=breadcrumb.reduce((n,s)=>n+s.length+1,0)
  for(const row of [entry,...linked])authored+=row.name.length+(row.html?.length??0)+(row.answer?.length??0)+(row.trick?.length??0)+(row.label?.length??0)
 }
 if(authored>MAX_AUTHORED||pathUnits>MAX_PATH_UNITS)throw failure('This saved content or hierarchy is too large for one standalone HTML document. Export smaller collections instead.')
 return snapshot
}
async function snapshotWorkspace(check:()=>void,groupScope:string):Promise<Snapshot>{
 if(items.size>MAX_WORKSPACE_RECORDS)throw failure('Too many saved workspace records for one safe HTML document. Export individual collections instead.')
 // Index all rows once, including Trash, so a trashed folder excludes its
 // descendants and orphan/live cycles cannot silently disappear.
 const children=new Map<string,Entry[]>(),all=new Map<string,Entry>(),locations:StudyHtmlLocation[]=[],rows:PlannedItem[]=[]
 for(const row of items.values()){
  all.set(row.id,copy(row))
  const siblings=children.get(row.parentId)??[];siblings.push(row);children.set(row.parentId,siblings)
 }
 for(const siblings of children.values())siblings.sort(sorted)
 const linked=new Map<string,Entry[]>()
 // Build from visible saved rows only, after traversal validates visibility.
 const live=new Set<string>(),visited=new Set<string>(),folderPaths=new Map<string,readonly string[]>([['',[]]])
 const stack:Array<{entry:Entry;ancestor:readonly Entry[];trash:boolean}>=(children.get('')??[]).slice().reverse().map(entry=>({entry,ancestor:[],trash:false}))
 let ticks=0,pathUnits=0
 while(stack.length){
  if(++ticks%64===0){await new Promise<void>(resolve=>setTimeout(resolve,0));check()}
  const {entry,ancestor,trash}=stack.pop()!
  if(visited.has(entry.id))throw failure('The saved workspace hierarchy contains an invalid cycle.')
  visited.add(entry.id)
  const parent=ancestor.at(-1),hidden=trash||!!entry.trash
  if(!allowedParent(entry,parent,!parent)&&!hidden)throw failure('A saved workspace item has an incompatible parent.')
  if(!hidden&&ancestor.length>MAX_HTML_LEVELS)throw failure('This standalone HTML export supports up to '+MAX_HTML_LEVELS+' ancestor levels. Your folder nesting was not changed.')
  const path=hidden?[]:ancestor.map(displayFileName)
  pathUnits+=path.reduce((n,s)=>n+s.length+1,0)
  if(pathUnits>MAX_PATH_UNITS)throw failure('The saved folder hierarchy is too large for a standalone HTML document.')
  if(!hidden&&entry.type!=='tracker'){
   live.add(entry.id)
   if(entry.type==='folder'){locations.push(location(entry,path));folderPaths.set(entry.id,[...path,displayFileName(entry)])}
   else if(isCollection(entry.type))locations.push(location(entry,path))
   else {
    const row=plan(entry,ancestor,[])
    if(!parent||!isCollection(parent.type))locations.push(location(entry,path))
    rows.push(row)
    if(rows.length>MAX_ITEMS)throw failure('Too many saved learning items for one standalone HTML document. Export smaller collections instead.')
    const linkId=stickyLinkedNoteId(entry);if(linkId){const values=linked.get(linkId)??[];values.push(copy(entry));linked.set(linkId,values)}
   }
  }
  const next=children.get(entry.id)??[]
  if(next.length&&entry.type!=='folder'&&!isCollection(entry.type)&&!hidden)throw failure('A saved learning item contains incompatible children.')
  const nextAncestors=hidden?[]:next.length?[...ancestor,entry]:ancestor
  for(let i=next.length-1;i>=0;i--)stack.push({entry:next[i],ancestor:nextAncestors,trash:hidden})
 }
 if(visited.size!==all.size)throw failure('The saved workspace has an unreachable or cyclic record. Repair the hierarchy before exporting.')
 for(const row of rows)if(row.kind==='notes'){
  row.linked=(linked.get(row.entry.id)??[]).sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id))
 }
 // App Groups are local shortcut aliases, not owners of duplicated records.
 // Their active names and valid targets appear separately; never export settings.
 for(const group of readAppGroups(groupScope)){
  const path=folderPaths.get(group.parentId);if(!path)continue // group is not part of the active visible workspace
  const shortcuts=group.shortcuts.flatMap(key=>{
   if(key.startsWith('system:'))return [{label:key.slice(7)}]
   const id=key.slice(5),target=all.get(id)
   if(target?.type==='tracker')return []
   return [target&&live.has(id)?{label:displayFileName(target),targetId:id}:{label:'Unavailable file shortcut'}]
  })
  locations.push({id:'app-group:'+group.id,kind:'app-group',name:group.name,path,shortcuts})
 }
 check()
 return measurePlan({title:'Study Desktop',rows,locations})
}
function snapshotScoped(scope:Exclude<Scope,{kind:'workspace'}>):Snapshot{
 const entry=get(scope.id)
 if(!entry)throw failure('This saved item no longer exists.')
 const chain=ancestry(entry),ancestors=chain.slice(0,-1),locations:StudyHtmlLocation[]=[],rows:PlannedItem[]=[]
 // Bound cumulative paths before allocating duplicates for a pathological
 // deep collection. Share one immutable breadcrumb among its saved children.
 const prefix:string[]=[];let prefixUnits=0,pathUnits=0
 const reservePath=(units:number)=>{pathUnits+=units;if(pathUnits>MAX_PATH_UNITS)throw failure('The saved hierarchy is too large for one standalone HTML document. Export a smaller file instead.')}
 for(const parent of ancestors){
  const name=displayFileName(parent)
  if(parent.type==='folder'||isCollection(parent.type)){reservePath(prefixUnits+name.length);locations.push(location(parent,prefix.slice()))}
  prefix.push(name);prefixUnits+=name.length+1
 }
 if(scope.kind==='collection'){
  if(!isCollection(entry.type))throw failure('Choose a saved learning collection to export.')
  reservePath(prefixUnits+displayFileName(entry).length);locations.push(location(entry,prefix))
  for(const child of kids(entry.id).sort(sorted)){
   if(!isCollectionChild(entry,child))throw failure('The saved collection contains an incompatible item.')
   if(rows.length>=MAX_ITEMS)throw failure('Too many saved learning items for one standalone HTML document.')
   reservePath(prefixUnits);rows.push(plan(child,chain,undefined,prefix))
  }
 }else{
  if(entry.type==='folder'||isCollection(entry.type))throw failure('Choose one saved learning item to export.')
  const row=plan(entry,ancestors)
  reservePath(row.breadcrumb.reduce((n,s)=>n+s.length+1,0))
  if(row.fileId===entry.id){reservePath(prefixUnits+displayFileName(entry).length);locations.push(location(entry,prefix))}
  rows.push(row)
 }
 return measurePlan({title:title(entry),rows,locations})
}
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node}
function field(body:HTMLElement,label:string,value:string,term=false){
 if(!value.length)return
 const section=el('section'),head=el(term?'small':'h3',label),p=el('p',value);p.style.whiteSpace='pre-wrap';if(term){section.className='term-export-field'+(label==='Memory Trick'?' term-export-memory':'');head.className='term-export-label'}section.append(head,p);body.append(section)
}
async function prepareItem(row:PlannedItem,theme:ReturnType<typeof captureReadingNoteTheme>,signal:AbortSignal,check:()=>void){
 const entry=row.entry
 // Prepare the rich body with the same saved-only sanitized image/linked
 // diagram resolver as PDF/PNG. Heading/topic are represented by model fields.
 const prepared=await prepareNoteExport({...entry,label:''},row.linked,signal,theme);check()
 if(prepared.nonVisual)throw failure('A saved attachment or linked diagram is unavailable in '+title(entry)+'. Restore it before exporting HTML.')
 const body=prepared.article.querySelector<HTMLElement>(':scope>section');if(!body)throw failure('A saved learning item could not be prepared.')
 const article=el('article');let extraImages=0,extraMedia=0
 if(row.kind==='terms'){
  const data=await buildTermExportRow(entry,{signal});check()
  article.append(termExportCard(data,body,captureTermExportAppearance()))
 }else if(row.kind==='concepts'){
  const data=await buildConceptExportRow(entry,{signal});check()
  if(data.concept)arrangeConceptPanels(article,body,{...data.concept,topic:''})
  if(body.childNodes.length)article.append(body)
 }else if(row.kind==='flowcharts'){
  const source=entry.answer??''
  const diagram=await renderForExport(source,signal,diagramPalette(theme));check()
  const figure=el('figure'),image=el('img');image.alt=title(entry)+' diagram';image.dataset.exportSource='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(diagram.svg);figure.className='flow-export-diagram';figure.append(image);article.append(figure)
  const code=el('code',source),pre=el('pre'),sourcePanel=el('section');sourcePanel.className='flow-export-code';pre.append(code);sourcePanel.append(el('h3','Mermaid source'),pre);article.append(sourcePanel)
  field(article,'Memory Trick',entry.trick??'');if(body.childNodes.length)article.append(body)
  extraImages=1;extraMedia=new TextEncoder().encode(diagram.svg).length
 }else article.append(body)
 const topic=row.kind==='sticky'||row.kind==='terms'?undefined:row.kind==='flowcharts'?entry.label?.trim()||'Flowchart':entry.label
 const section:StudyHtmlSection={id:entry.id,kind:row.kind,title:title(entry),fileId:row.fileId,fileName:row.fileName,breadcrumb:row.breadcrumb,article,hasLinkedSticky:row.linked.length>0,...(row.kind==='terms'?{hideTitle:true,wide:true}:{}),...(topic?{topic}:{}),...(row.kind==='sticky'?{...(entry.color?{color:entry.color}:{}),hideTitle:!stickySavedTitle(entry),wide:stickyWideBody(body)}:{})}
 return {section,images:prepared.images+extraImages,bytes:prepared.imageBytes+extraMedia}
}
async function buildHtmlBlob(scope:Scope,options:HtmlExportOptions={}):Promise<{blob:Blob;fileName:string;items:number}>{
 checkScope(scope)
 const signal=options.signal??new AbortController().signal,held=guard(signal,scope.kind==='workspace')
 try{
  held.check();const theme=captureReadingNoteTheme()
  const snapshot=scope.kind==='workspace'?await snapshotWorkspace(held.check,held.groupScope!):snapshotScoped(scope)
  held.check();const sections:StudyHtmlSection[]=[]
  let images=0,media=0
  options.onProgress?.(0,snapshot.rows.length)
  for(const row of snapshot.rows){
   held.check()
   const prepared=await prepareItem(row,theme,signal,held.check)
   images+=prepared.images;media+=prepared.bytes
   if(images>MAX_IMAGES||media>MAX_MEDIA)throw failure('Too many image bytes for one standalone HTML document. Export smaller collections instead.')
   sections.push(prepared.section);options.onProgress?.(sections.length,snapshot.rows.length)
   if(sections.length%8===0)await new Promise<void>(resolve=>setTimeout(resolve,0))
  }
  held.check()
  const model:StudyHtmlModel={title:snapshot.title,sections,locations:snapshot.locations,theme:{name:held.themeName,...theme},...(scope.kind!=='workspace'?{scopeMode:scope.kind==='item'?'single' as const:'collection' as const}:{}),...(scope.kind!=='workspace'&&sections.length>0&&sections.every(s=>s.kind==='notes')?{notesMode:scope.kind==='collection'?'book' as const:'single' as const}:{})}
  const blob=await renderStudyHtmlDocument(model,signal,held.stillCurrent);held.check()
  if(blob.type!=='text/html'&&!blob.type.startsWith('text/html;')||!blob.size||blob.size>MAX_HTML_BLOB)throw failure('The standalone HTML is invalid or exceeds the safe download limit.')
  return {blob,fileName:safeName(snapshot.title),items:sections.length}
 }finally{held.close()}
}
async function execute(scope:Scope,options:HtmlExportOptions={}):Promise<{items:number;bytes:number}>{
 const built=await buildHtmlBlob(scope,options)
 downloadVisualBlob(built.blob,built.fileName)
 return {items:built.items,bytes:built.blob.size}
}
export function buildWorkspaceHtmlBlob(options?:HtmlExportOptions){return buildHtmlBlob({kind:'workspace'},options)}
export function exportWorkspaceHtml(options?:HtmlExportOptions){return execute({kind:'workspace'},options)}
export function exportCollectionHtml(ownerId:string,options?:HtmlExportOptions){return execute({kind:'collection',id:ownerId},options)}
export function exportItemHtml(itemId:string,options?:HtmlExportOptions){return execute({kind:'item',id:itemId},options)}

/** Same immutable committed workspace and mutation fence as the HTML reader.
 * Loading the heavier visual renderers remains explicit and cancellable. */
export type WorkspaceVisualFormat='pdf'|'png'
export async function exportWorkspaceVisual(format:WorkspaceVisualFormat,options:HtmlExportOptions={}){
 const signal=options.signal??new AbortController().signal,held=guard(signal,true,format.toUpperCase())
 try{
  held.check();const theme=captureReadingNoteTheme()
  const snapshot=await snapshotWorkspace(held.check,held.groupScope!)
  held.check()
  const valid=()=>{try{held.check();return true}catch{return false}}
  const {exportPreparedWorkspaceVisual}=await import('./workspace-visual-export')
  held.check();return await exportPreparedWorkspaceVisual(snapshot,theme,format,{signal,check:held.check,valid,onProgress:options.onProgress})
 }finally{held.close()}
}
