import {VisualExportSheet} from '../../shared/visual-export-sheet'
import CollectionSearch from '../../shared/collection-search'
import {useCollectionRecovery,CollectionRecoveryBanner,type RestoredCollectionDraft} from '../../recovery/collection-recovery'
import {releaseRecoveryReservation} from '../../recovery/notes-recovery'
import {useCollectionCardMenu} from '../../shared/collection-card-menu'
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft,BookOpen,ChevronLeft,ChevronRight,Copy,Edit3,GitBranch,Plus,Trash2,Download,Eye} from 'lucide-react'
import {runHtmlExport,openItemHtmlExport} from '../../shared/html-export-action'
import {B,modal} from '../../shared/common'
import {fresh,get,put,patch,transfer,trashed,unsaved,title,toast,type Entry} from '../../storage/store'
import {copyText,registerManualPasteTarget,notifyClipboardTarget} from '../../desktop/clipboard'
import {COLLECTION_NEW_ITEM,registerCollectionGuard} from '../../desktop/collection-routing'
import {DEFAULT_FLOW} from './flowchart'
import {useMermaidPreview} from './mermaid-preview'
import {exportDiagramPng,exportDiagramSvg} from './mermaid-export'
import {useStudyCollectionRows,useCollectionPager,useManualStudyDraft,type StudyCollectionProps} from '../../shared/collection-study-shared'

import {diagramExamples} from './mermaid-docs-catalog'
type DocsOrigin={ownerId:string,childId?:string,mode:'collection'|'editor',token:string}
function useFlowDocumentation(ownerId:string,childId:string|undefined,mode:DocsOrigin['mode'],useExample?: (source:string)=>void){
 const [token]=useState(()=>crypto.randomUUID()),action=useRef(useExample);action.current=useExample
 useEffect(()=>{
  const receive=(e:Event)=>{
   const detail=(e as CustomEvent<DocsOrigin&{source?:string}>).detail
   if(!detail||detail.token!==token||detail.ownerId!==ownerId||detail.childId!==childId||detail.mode!==mode||typeof detail.source!=='string'||!diagramExamples.some(x=>x.source===detail.source))return
   action.current?.(detail.source)
  }
  window.addEventListener('study-use-flowchart-example',receive);return()=>window.removeEventListener('study-use-flowchart-example',receive)
 },[ownerId,childId,mode,token])
 return ()=>window.dispatchEvent(new CustomEvent<DocsOrigin>('study-open-flowchart-documentation',{detail:{ownerId,childId,mode,token}}))
}
function DocumentationButton({open,disabled=false}:{open:()=>void,disabled?:boolean}){
 return <B label="Flowchart Documentation" disabled={disabled} on={open}><BookOpen size={17}/> Flowchart Documentation</B>
}
/** Standalone normal system window content. No inline expanded documentation
 * takes space away from the editor. Copy-only when opened from the desktop. */
export function FlowchartDocumentation({onUseExample,active=true}:{onUseExample?:(source:string)=>void,active?:boolean}){
 const [query,setQuery]=useState(''),[previewName,setPreviewName]=useState('')
 const needle=query.trim().toLowerCase(),filtered=diagramExamples.filter(example=>(example.name+' '+example.syntax+' '+example.description+' '+example.source).toLowerCase().includes(needle))
 return <section className="collection-workspace scroll flowchart-documentation collection-flow-docs" aria-label="Diagram examples" style={{padding:16}}>
  <header className="collection-list-header"><div><h2><BookOpen size={18} aria-hidden="true"/> Flowchart Documentation</h2><small className="muted">30 local Mermaid diagram examples</small></div></header>
  <p>Start with a diagram keyword, use descriptive identifiers, and preview before saving. Examples are bundled offline. External images, scripts, links and configuration directives are disabled.</p>
  <CollectionSearch label="Search flowchart documentation" placeholder="Search diagram types and syntax" size="large" value={query} onChange={value=>{setQuery(value);setPreviewName('')}}/>
  <small role="status" className="muted">{filtered.length} diagram types</small>
  {!filtered.length&&<p>No matching diagram types.</p>}
  <div className="collection-groups">{filtered.map(example=><section className="collection-group" key={example.name}><h3>{example.name}</h3><p>{example.description}</p><pre className="collection-code">{example.source}</pre><div className="row flex-wrap">
   <B label={'Copy example: '+example.name} on={()=>void copySource(example.source,true)}><Copy/> Copy</B>
   {onUseExample&&<B label={'Use example: '+example.name} on={()=>{onUseExample(example.source);setPreviewName('')}}>Use example</B>}
   <button type="button" aria-label={(previewName===example.name?'Hide preview example: ':'Preview example: ')+example.name} aria-expanded={previewName===example.name} onClick={()=>setPreviewName(old=>old===example.name?'':example.name)}>{previewName===example.name?'Hide preview':'Preview'}</button>
   </div>{previewName===example.name&&<FlowPreview source={example.source} name={example.name} compact tools={false} active={active}/>}</section>)}</div>
 </section>
}
async function copySource(source:string,session=false){const copied=session&&copyText(source);try{await navigator.clipboard.writeText(source);toast(session&&!copied?'Mermaid code copied to system clipboard; too large for the temporary tray.':'Mermaid code copied.')}catch{toast(copied?'Mermaid code copied to temporary Study Clipboard.':'Clipboard unavailable. Select the source to copy manually.')}}
function FlowExportButton({owner,entry,label,disabled=false,compact=false}:{owner:string;entry?:Entry;label:string;disabled?:boolean;compact?:boolean}){
 const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),request=useRef<AbortController|null>(null),active=useRef(true),route=owner+'\0'+(entry?.id??''),routeRef=useRef(route);routeRef.current=route
 useEffect(()=>{active.current=true;setBusy(false);setStatus('');return()=>{active.current=false;request.current?.abort();request.current=null}},[owner,entry?.id])
 const run=async(format:'pdf'|'png'|'html')=>{if(request.current||disabled||!active.current||routeRef.current!==route)return;const controller=new AbortController();request.current=controller;setBusy(true);setStatus('Preparing saved diagram preview…');try{if(format==='html'){await runHtmlExport(entry?{kind:'item',row:entry}:{kind:'collection',ownerId:owner},{signal:controller.signal,onProgress:(done,total)=>{if(request.current===controller)setStatus('Preparing HTML '+done+' of '+total+'…')}})}else{const {exportFlowchartVisual}=await import('./flowchart-visual-export');await exportFlowchartVisual(owner,format,entry,controller.signal);}if(!controller.signal.aborted)setStatus(format.toUpperCase()+' download prepared.')}catch(e){if(request.current===controller)setStatus(controller.signal.aborted?'Export cancelled.':(e as Error).message)}finally{if(request.current===controller){request.current=null;setBusy(false)}}}
 const choose=()=>modal(entry?'Download diagram preview':'Export collection',close=><VisualExportSheet scope={entry?'This saved diagram and title.':'Every saved diagram in this file, including items outside search.'} details="Rendered diagrams and saved Mermaid source are included." close={close} start={format=>{if(format!=='print')void run(format)}}/>,undefined,undefined,false,'notes-export-dialog')
 return <div className={'row flex-wrap'+(compact?' collection-export-compact-wrap':'')}><B label={label} cls={compact?'collection-export-icon':''} disabled={disabled||busy} on={choose}><Download size={compact?18:16} aria-hidden="true"/>{!compact&&(entry?'Download preview':' Export')}</B>{busy&&<B label="Cancel export" on={()=>request.current?.abort()}>Cancel</B>}{status&&<small role="status" className="muted">{status}</small>}</div>
}
function FlowPreview({source,name,active=true,tools=true,compact=false,onValid,savedExport}:{source:string;name:string;active?:boolean;tools?:boolean;compact?:boolean;savedExport?:{owner:string;entry:Entry};onValid?:(source:string|null)=>void}){
 const {preview,cancel,retry}=useMermaidPreview(source,active),diagram=preview.state==='ready'?preview.diagram:null
 const [image,setImage]=useState<{svg:string;url:string}|null>(null),[zoom,setZoom]=useState(100),[pngBusy,setPngBusy]=useState(false)
 const canvas=useRef<HTMLDivElement>(null),live=useRef(true),pngRequest=useRef<AbortController|null>(null),latest=useRef(source),pan=useRef<{pointer:number;x:number;y:number;left:number;top:number}|null>(null),position=useRef<{source:string;left:number;top:number}|null>(null)
 latest.current=source
 useEffect(()=>{live.current=true;return()=>{live.current=false;pngRequest.current?.abort()}},[])
 useEffect(()=>{pngRequest.current?.abort()},[source,diagram])
 useEffect(()=>{if(!diagram){setImage(null);return}const url=URL.createObjectURL(new Blob([diagram.svg],{type:'image/svg+xml;charset=utf-8'}));setImage({svg:diagram.svg,url});return()=>URL.revokeObjectURL(url)},[diagram])
 useEffect(()=>{onValid?.(diagram?source:null)},[diagram,source,onValid])
 useEffect(()=>{if(!active){pan.current=null;return}if(!image||position.current?.source!==source)return;const p=position.current,frame=requestAnimationFrame(()=>canvas.current?.scrollTo({left:p.left,top:p.top}));return()=>cancelAnimationFrame(frame)},[active,image,source])
 const fit=()=>{if(!diagram||!canvas.current)return;setZoom(Math.max(1,Math.min(200,Math.floor((canvas.current.clientWidth-16)/diagram.width*100))));canvas.current.scrollTo({left:0,top:0});position.current={source,left:0,top:0}}
 const png=()=>{if(!diagram||pngBusy)return;const shown=source,controller=new AbortController();pngRequest.current=controller;setPngBusy(true);void (savedExport?import('./flowchart-visual-export').then(async({exportFlowchartVisual})=>{await exportFlowchartVisual(savedExport.owner,'png',savedExport.entry,controller.signal);return true}):exportDiagramPng(diagram,name,()=>live.current&&latest.current===shown&&!controller.signal.aborted)).then(ok=>{if(!ok&&live.current)toast('PNG export cancelled because the diagram changed.')}).catch(e=>{if(!controller.signal.aborted)toast((e as Error).message)}).finally(()=>{if(pngRequest.current===controller)pngRequest.current=null;if(live.current)setPngBusy(false)})}

 return <section className={'flowchart-preview collection-flow-preview'+(compact?' compact':'')} aria-label="Live diagram preview">
  <div className="row flowchart-toolbar"><strong>Preview</strong>{diagram&&tools&&<><B label="Zoom out diagram" disabled={zoom<=1} on={()=>setZoom(n=>Math.max(1,n-15))}>−</B><B cls="flowchart-zoom-reset" label="Reset diagram zoom to 100%" disabled={zoom===100} on={()=>setZoom(100)}>{zoom}%</B><B label="Zoom in diagram" disabled={zoom>=200} on={()=>setZoom(n=>Math.min(200,n+15))}>+</B><B label="Fit diagram to width" on={fit}>Fit</B></>}
   {(preview.state==='waiting'||preview.state==='rendering')&&<B label="Cancel diagram preview" on={cancel}>Cancel</B>}{(preview.state==='error'||preview.state==='cancelled')&&<B label="Retry diagram preview" on={retry}>Retry</B>}</div>
  {diagram&&compact&&savedExport&&<div className="flowchart-export-actions"><FlowExportButton owner={savedExport.owner} entry={savedExport.entry} label={'Download preview '+name}/></div>}
  {diagram&&tools&&<div className="row flowchart-export-actions"><B label="Export diagram SVG" on={()=>exportDiagramSvg(diagram,name)}>SVG</B><B label="Export diagram PNG" disabled={pngBusy} on={png}>{pngBusy?'Exporting…':'PNG'}</B><span className="muted">Drag or scroll to pan</span></div>}
  <div ref={canvas} className={'flowchart-canvas'+(diagram&&!compact?' pan-ready':'')} tabIndex={diagram?0:undefined} aria-label="Diagram preview" aria-keyshortcuts={diagram&&tools&&!compact?'+ - 0 f':undefined}
   onKeyDown={e=>{if(!diagram||!tools||compact||e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='+'||e.key==='='){e.preventDefault();setZoom(n=>Math.min(200,n+15))}else if(e.key==='-'){e.preventDefault();setZoom(n=>Math.max(1,n-15))}else if(e.key==='0'){e.preventDefault();setZoom(100)}else if(e.key.toLowerCase()==='f'){e.preventDefault();fit()}}}
   onScroll={()=>{if(active&&diagram&&canvas.current)position.current={source,left:canvas.current.scrollLeft,top:canvas.current.scrollTop}}}
   onPointerDown={e=>{if(compact||e.pointerType!=='mouse'||e.button!==0||!diagram||!canvas.current)return;pan.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,left:canvas.current.scrollLeft,top:canvas.current.scrollTop};e.currentTarget.setPointerCapture?.(e.pointerId)}}
   onPointerMove={e=>{const p=pan.current;if(!p||p.pointer!==e.pointerId||!canvas.current)return;canvas.current.scrollLeft=p.left+ p.x-e.clientX;canvas.current.scrollTop=p.top+p.y-e.clientY}}
   onPointerUp={()=>pan.current=null} onPointerCancel={()=>pan.current=null} onLostPointerCapture={()=>pan.current=null}>
   {diagram&&image?.svg===diagram.svg?<img className="flowchart-diagram" src={image.url} alt={'Mermaid '+diagram.diagramType+' diagram'} draggable={false} style={compact?{maxWidth:'100%',maxHeight:'200px',width:'auto',height:'auto'}:{width:Math.max(1,Math.round(diagram.width*zoom/100)),height:Math.max(1,Math.round(diagram.height*zoom/100))}}/>:<p role="status" className="flowchart-error">{preview.state==='error'?preview.error:preview.state==='cancelled'?'Preview cancelled. Your source is retained.':preview.state==='paused'?'Preview paused while this window is inactive.':'Rendering locally…'}</p>}
  </div>
  {diagram&&!compact&&diagram.warnings.length>0&&<details><summary>{diagram.warnings.length} preview warning(s)</summary><ul>{diagram.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
 </section>
}
function FlowEditor({owner,child,active,initialSource,back,saved,recovered,onEditorOpened,onEditorClosed}:{owner:string;child?:Entry;active:boolean;initialSource?:string;back:()=>void;saved:(x:Entry)=>void;recovered?:RestoredCollectionDraft;onEditorOpened?:()=>void;onEditorClosed?:()=>void}){
 const [initial]=useState(()=>recovered?recovered.edit.row:child??{...fresh('flowchart',owner,''),answer:initialSource??DEFAULT_FLOW})
 const d=useManualStudyDraft(owner,initial,child,back,recovered,onEditorOpened,onEditorClosed),[validSource,setValidSource]=useState<string|null>(null),[showPreview,setShowPreview]=useState(false)
 const source=d.value.answer??'',valid=validSource===source,columns=useRef<HTMLDivElement>(null)
 const openDocumentation=useFlowDocumentation(owner,child?.id??COLLECTION_NEW_ITEM,'editor',code=>{
  if(d.busy)return;const current=d.currentValue().answer??''
  if(current.trim()&&current!==code&&!window.confirm('Replace the current Mermaid draft with this example?'))return
  d.change({answer:code})
 })
 const formRoot=useRef<HTMLFormElement>(null),titleInput=useRef<HTMLInputElement>(null),sourceInput=useRef<HTMLTextAreaElement>(null),draftRef=useRef(d),activeRef=useRef(active);draftRef.current=d;activeRef.current=active
 useEffect(()=>{const element=sourceInput.current;if(!element)return
  return registerManualPasteTarget({element,accepts:['text'],label:()=>element.closest('.window')?.getAttribute('aria-label')||'Flowchart editor',available:()=>activeRef.current&&!draftRef.current.busy&&!element.disabled,insert:async(clip,guard)=>{
   if(clip.kind!=='text')return false;guard();const draft=draftRef.current,current=draft.currentValue().answer??''
   if(element.value!==current)throw Error('The flowchart draft changed. Retry paste.')
   const start=element.selectionStart,end=element.selectionEnd,next=current.slice(0,start)+clip.text+current.slice(end)
   if(next.length>32000)throw Error('This flowchart would exceed the 32,000-character source limit.')
   draft.change({answer:next});if(draft.currentValue().answer!==next)return false
   // Match ordinary textarea paste: replace a selection and leave the caret
   // immediately after the inserted text, without committing the draft.
   const caret=start+clip.text.length
   requestAnimationFrame(()=>{if(element.isConnected&&element.value===next&&draftRef.current.currentValue().answer===next)element.setSelectionRange(caret,caret)})
   return true
  }})
 },[owner,initial.id])
 useEffect(()=>{notifyClipboardTarget()},[active,d.busy,showPreview])

 const saveDraft=async()=>{
  if(d.busy)return false
  // A final composition can change source on blur. Never save it under the
  // previous preview's validation. Capture it, then require a fresh preview.
  if(document.activeElement instanceof HTMLElement&&formRoot.current?.contains(document.activeElement))document.activeElement.blur()
  const before=d.currentValue(),fields:Partial<Entry>={},name=titleInput.current?.value??before.name,answer=sourceInput.current?.value??before.answer??''
  if(name!==before.name)fields.name=name;if(answer!==(before.answer??''))fields.answer=answer;if(Object.keys(fields).length)d.change(fields)
  const value=d.currentValue();if(!value.name.trim()){d.showError('Enter a flowchart title.');return false}if(validSource!==(value.answer??'')){d.showError('Valid preview required to save. Open this flowchart and verify its preview.');return false}return d.commit({name:value.name.trim()},saved)
 }
 d.saveAction.current=saveDraft
 return <section className="collection-editor scroll study-collection-editor flow-collection-editor">
  <header className="collection-editor-header"><B label="Back to flowcharts" disabled={d.busy} on={d.cancel}><ArrowLeft/></B><h2>{child?'Edit flowchart':'Create flowchart'}</h2><span className="muted" role="status">{d.busy?'Saving…':d.dirty?'Unsaved changes':'Manual save'}</span></header>
  <form ref={formRoot} className="collection-form" onSubmit={e=>{e.preventDefault();if(!d.busy)void saveDraft()}} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(!d.busy)void saveDraft()}}}>
   <label>Title<input ref={titleInput} autoFocus aria-label="Flowchart title" maxLength={180} required value={d.value.name} disabled={d.busy} onChange={e=>d.change({name:e.target.value})}/></label>
   <DocumentationButton open={openDocumentation} disabled={d.busy}/>
   <div ref={columns} className={'collection-flow-columns'+(showPreview?' showing-preview':'')}>
    <section className="collection-flow-code"><label>Mermaid code<textarea ref={sourceInput} className="flowchart-source" aria-label="Flowchart code" spellCheck={false} autoCapitalize="off" rows={9} maxLength={32000} disabled={d.busy} value={source} onChange={e=>d.change({answer:e.target.value})}/></label><B label="Copy Mermaid code" on={()=>void copySource(source,true)}><Copy/> Copy code</B></section>
    <FlowPreview source={source} name={d.value.name||'flowchart'} active={active} onValid={setValidSource}/>
   </div>
   <button type="button" className="collection-mobile-preview" aria-pressed={showPreview} onClick={()=>{const next=!showPreview;setShowPreview(next);requestAnimationFrame(()=>columns.current?.querySelector(next?'.collection-flow-preview':'.collection-flow-code')?.scrollIntoView({block:'nearest'}))}}>{showPreview?'Back to code':'Preview'}</button>
   {d.error&&<p className="delete" role="alert">{d.error}</p>}
   {d.recoveryStatus&&<small className="muted" role="status">{d.recoveryStatus}</small>}
   <footer className="collection-editor-actions"><small className="muted">{valid?'Preview verified locally.':'Valid preview required to save.'}</small><div className="grow"/><B label="Cancel flowchart edit" disabled={d.busy} on={d.cancel}>Cancel</B><button type="submit" className="primary" disabled={!valid||!d.value.name.trim()||d.busy}>Save</button></footer>
  </form>
 </section>
}
function FlowDetail({owner,entry,active,back,edit,openDocumentation}:{owner:string;entry:Entry;active:boolean;back:()=>void;edit:()=>void;openDocumentation:()=>void}){
 const [busy,setBusy]=useState(false),pending=useRef(false),backRef=useRef(back);backRef.current=back
 useEffect(()=>registerCollectionGuard(owner,{canLeave:()=>!pending.current,handleBack:()=>{if(!pending.current)backRef.current();return true}}),[owner])
 const del=async()=>{if(pending.current||!window.confirm('Move this flowchart to Trash?'))return;pending.current=true;setBusy(true);try{if(get(entry.id)!==entry)throw Error('This flowchart changed. Reopen it before deleting.');await put({...entry,trash:Date.now()});pending.current=false;back()}catch(e){toast((e as Error).message)}finally{pending.current=false;setBusy(false)}}
 return <article className="collection-workspace scroll flow-collection-detail"><header className="collection-list-header"><B label="All flowcharts" disabled={busy} on={back}><ArrowLeft/> All flowcharts</B><div><h2>{title(entry)}</h2><small className="muted">{Number.isFinite(new Date(entry.updated).getTime())?new Date(entry.updated).toLocaleDateString():""}</small></div><FlowExportButton owner={owner} entry={entry} label="Export flowchart"/></header><FlowPreview source={entry.answer||''} name={title(entry)} active={active} savedExport={{owner,entry}}/><div className="collection-list-controls"><B label="Edit flowchart" cls="primary" disabled={busy} on={edit}><Edit3/> Edit</B><B label="Copy Mermaid code" on={()=>void copySource(entry.answer||'',true)}><Copy/> Code</B><B label="Delete flowchart" cls="delete" disabled={busy} on={()=>void del()}><Trash2/> Delete</B></div><details><summary>Original Mermaid code</summary><pre className="collection-code">{entry.answer||''}</pre></details><DocumentationButton open={openDocumentation} disabled={busy}/></article>
}
export function FlowchartsCollection({id,childId,onOpenChild,active=true}:StudyCollectionProps){
 const newSource=useRef<string|undefined>(undefined)
 const recovery=useCollectionRecovery(id),[restored,setRestored]=useState<RestoredCollectionDraft>()
 const restoredRoute=restored?(restored.edit.base?.id??COLLECTION_NEW_ITEM):undefined,pendingRestore=!!restored&&childId!==restoredRoute
 const blockedRecovery=!recovery.ready||!!recovery.offer||recovery.busy||pendingRestore
 const restoreFlow=(draft:RestoredCollectionDraft)=>{setRestored(draft);recovery.acknowledgeRestore();onOpenChild(draft.edit.base?.id??COLLECTION_NEW_ITEM)}
 const closeRecovery=()=>{if(restored)releaseRecoveryReservation(restored.edit);setRestored(undefined);recovery.editorClosed()}
 useEffect(()=>()=>{if(restored)releaseRecoveryReservation(restored.edit)},[restored])

 const createExample=(source:string)=>{if(blockedRecovery)return;newSource.current=source;onOpenChild(COLLECTION_NEW_ITEM)}
 const [query,setQuery]=useState(''),[editingId,setEditingId]=useState<string|null>(null),[previewId,setPreviewId]=useState<string|null|undefined>(undefined)
 useLayoutEffect(()=>setEditingId(null),[childId])
 const {all,rows,searching}=useStudyCollectionRows(id,'flowchart',query),pager=useCollectionPager(rows,query)
 const shownPreviewId=previewId===undefined?pager.visible[0]?.id:previewId
 const showingEditor=!!childId&&(childId===COLLECTION_NEW_ITEM||editingId===childId||restoredRoute===childId&&!!restored)
 const openDocumentation=useFlowDocumentation(id,childId,'collection',blockedRecovery||showingEditor?undefined:createExample)
 const cardsBlocked=useRef(false);cardsBlocked.current=blockedRecovery||!!childId
 const requireSaved=(entry:Entry,checkPending=true)=>{
  if(cardsBlocked.current||checkPending&&unsaved())throw Error('Save or cancel open work before changing or exporting a flowchart.')
  const row=get(entry.id);if(row!==entry||row.parentId!==id||row.type!=='flowchart'||trashed(row.id))throw Error('This flowchart changed. Reopen it and try again.');return row
 }
 const duplicate=(entry:Entry)=>modal('Duplicate flowchart',<p>Make an independent copy of the saved source and formatting in this file?</p>,'Duplicate',async()=>{const row=requireSaved(entry);await transfer([row.id],id,true,()=>{requireSaved(row,false)});toast('Flowchart duplicated.')})
 const trash=(entry:Entry)=>modal('Move flowchart to Trash?',<p>“{title(entry)}” will stay in Trash until you restore or permanently delete it.</p>,'Move to Trash',async()=>{const row=requireSaved(entry,false);await patch(row.id,{trash:Date.now()});toast('Flowchart moved to Trash.')},true)
 const exportCard=async(entry:Entry,format:'pdf'|'png')=>{const row=requireSaved(entry),{exportFlowchartVisual}=await import('./flowchart-visual-export');requireSaved(row);await exportFlowchartVisual(id,format,row)}
 const context=useCollectionCardMenu<Entry>(title,entry=>[
  {label:'Open details',icon:<Edit3/>,disabled:cardsBlocked.current,run:()=>{requireSaved(entry,false);onOpenChild(entry.id)}},
  {label:shownPreviewId===entry.id?'Hide preview':'Preview',icon:<Eye/>,disabled:cardsBlocked.current,run:()=>{requireSaved(entry,false);setPreviewId(shownPreviewId===entry.id?null:entry.id)}},
  {label:'Copy Mermaid code',icon:<Copy/>,disabled:cardsBlocked.current,run:()=>copySource(requireSaved(entry,false).answer||'',true)},
  {label:'Duplicate',icon:<Copy/>,disabled:cardsBlocked.current,run:()=>{requireSaved(entry);duplicate(entry)}},
  {label:'Save PDF',icon:<Download/>,disabled:cardsBlocked.current,run:()=>exportCard(entry,'pdf')},
  {label:'Save PNG',icon:<Download/>,disabled:cardsBlocked.current,run:()=>exportCard(entry,'png')},
  {label:'Save as HTML',icon:<Download/>,disabled:cardsBlocked.current,run:()=>openItemHtmlExport(requireSaved(entry))},
  {label:'Delete',icon:<Trash2/>,danger:true,disabled:cardsBlocked.current,run:()=>{requireSaved(entry,false);trash(entry)}}
 ],active&&(!childId||blockedRecovery))

 if(childId&&!blockedRecovery){
  const item=childId===COLLECTION_NEW_ITEM?undefined:get(childId)
  if(childId!==COLLECTION_NEW_ITEM&&(!item||item.parentId!==id||item.type!=='flowchart'||item.trash))return <div className="empty"><b>Flowchart unavailable</b><B label="All flowcharts" on={()=>onOpenChild(undefined)}>Back</B></div>
  if(!item||editingId===childId||restoredRoute===childId&&!!restored)return <FlowEditor key={id+':'+childId} owner={id} child={item} active={active} initialSource={item?undefined:newSource.current} recovered={restoredRoute===childId?restored:undefined} onEditorOpened={recovery.editorOpened} onEditorClosed={closeRecovery} back={()=>{closeRecovery();setEditingId(null);if(!item){newSource.current=undefined;onOpenChild(undefined)}}} saved={entry=>{closeRecovery();setEditingId(null);newSource.current=undefined;setQuery('');onOpenChild(entry.id)}}/>
  return <FlowDetail key={item.id} owner={id} entry={item} active={active} back={()=>onOpenChild(undefined)} edit={()=>setEditingId(item.id)} openDocumentation={openDocumentation}/>
 }
 return <section className="collection-workspace scroll flowcharts-collection" aria-label="Flowchart collection"><header className="collection-list-header"><div><h2>Flowcharts</h2><small className="muted">{all.length} {all.length===1?'diagram':'diagrams'}</small></div><div className="collection-toolbar-actions"><FlowExportButton owner={id} label="Export" disabled={blockedRecovery} compact/><B label="Create flowchart" cls="primary" disabled={blockedRecovery} on={()=>{newSource.current=undefined;onOpenChild(COLLECTION_NEW_ITEM)}}><Plus/> Create flowchart</B></div></header>
  <CollectionRecoveryBanner recovery={recovery} onRestore={restoreFlow}/>
  {pendingRestore&&<B label="Cancel recovery opening" on={()=>{closeRecovery();onOpenChild(undefined)}}>Cancel recovery opening</B>}
  <div className="collection-list-controls flowchart-search-controls"><CollectionSearch label="Search flowcharts" value={query} onChange={value=>{setQuery(value);setPreviewId(undefined)}}/><DocumentationButton open={openDocumentation} disabled={blockedRecovery}/></div>
  {searching?<p role="status">Searching flowcharts…</p>:!rows.length?<div className="empty"><GitBranch/><b>{query.trim()?'No matching flowcharts':'Create your first flowchart'}</b><p>Paste Mermaid code to create a diagram, locally.</p></div>:<div className="collection-card-grid">{pager.visible.map(item=><article className="collection-flow-card" key={item.id} tabIndex={0} aria-label={title(item)} {...context.cardProps(item)}><h3>{title(item)}</h3><small className="muted">{Number.isFinite(new Date(item.updated).getTime())?new Date(item.updated).toLocaleDateString():''}</small>{shownPreviewId===item.id?<FlowPreview source={item.answer||''} name={title(item)} active={active} compact tools={false} savedExport={{owner:id,entry:item}}/>:<pre className="collection-source-excerpt">{item.answer||'No source'}</pre>}<div className="row"><button type="button" aria-pressed={shownPreviewId===item.id} aria-label={(shownPreviewId===item.id?'Hide preview ':'Preview ')+title(item)} onClick={()=>setPreviewId(shownPreviewId===item.id?null:item.id)}>{shownPreviewId===item.id?'Hide preview':'Preview'}</button><B label={'Open '+title(item)} cls="primary" disabled={blockedRecovery} on={()=>onOpenChild(item.id)}>Open</B></div></article>)}</div>}
  {!searching&&pager.last>0&&<footer className="collection-pagination"><B label="Previous flowchart page" disabled={!pager.page} on={()=>{setPreviewId(undefined);pager.previous()}}><ChevronLeft/></B><span>Page {pager.page+1} of {pager.last+1}</span><B label="Next flowchart page" disabled={pager.page===pager.last} on={()=>{setPreviewId(undefined);pager.next()}}><ChevronRight/></B></footer>}{context.menu}
 </section>
}
export default FlowchartsCollection
