import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft,BookOpen,ChevronLeft,ChevronRight,Copy,Edit3,GitBranch,Plus,Search,Trash2} from 'lucide-react'
import {B} from '../../shared/common'
import {fresh,get,put,title,toast,type Entry} from '../../storage/store'
import {COLLECTION_NEW_ITEM,registerCollectionGuard} from '../../desktop/collection-routing'
import {DEFAULT_FLOW} from './flowchart'
import {useMermaidPreview} from './mermaid-preview'
import {exportDiagramPng,exportDiagramSvg} from './mermaid-export'
import {useStudyCollectionRows,useCollectionPager,useManualStudyDraft,type StudyCollectionProps} from '../../shared/collection-study-shared'

const EXAMPLE='flowchart LR\n subgraph Learn\n A[Read] --> B{Understand?}\n end\n B -->|Yes| C[Review]\n B -->|No| A'
function FlowDocs({useExample}:{useExample?:(code:string)=>void}){
 return <details className="collection-flow-docs"><summary><BookOpen size={17}/> Mermaid documentation (offline)</summary><p>Use Mermaid syntax to describe diagrams. Direction: TD (top down), LR (left to right).</p><pre>{EXAMPLE}</pre><p>Use brackets for steps, braces for decisions, arrows for connections and subgraph/end for groups. Other bundled Mermaid diagram types are also available. External images, scripts, links and config directives are disabled. Large diagrams have safe local limits.</p>{useExample&&<B label="Use Mermaid example" on={()=>useExample(EXAMPLE)}>Use example</B>}</details>
}
async function copySource(source:string){try{await navigator.clipboard.writeText(source);toast('Mermaid code copied.')}catch{toast('Clipboard unavailable. Select the source to copy manually.')}}
function FlowPreview({source,name,active=true,tools=true,compact=false,onValid,paneRef}:{source:string;name:string;active?:boolean;tools?:boolean;compact?:boolean;onValid?:(source:string|null)=>void;paneRef?:React.Ref<HTMLElement>}){
 const {preview,cancel,retry}=useMermaidPreview(source,active),diagram=preview.state==='ready'?preview.diagram:null
 const [image,setImage]=useState<{svg:string;url:string}|null>(null),[zoom,setZoom]=useState(100),[pngBusy,setPngBusy]=useState(false)
 const canvas=useRef<HTMLDivElement>(null),live=useRef(true),latest=useRef(source),pan=useRef<{pointer:number;x:number;y:number;left:number;top:number}|null>(null),position=useRef<{source:string;left:number;top:number}|null>(null)
 latest.current=source
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 useEffect(()=>{if(!diagram){setImage(null);return}const url=URL.createObjectURL(new Blob([diagram.svg],{type:'image/svg+xml;charset=utf-8'}));setImage({svg:diagram.svg,url});return()=>URL.revokeObjectURL(url)},[diagram])
 useEffect(()=>{onValid?.(diagram?source:null)},[diagram,source,onValid])
 useEffect(()=>{if(!active){pan.current=null;return}if(!image||position.current?.source!==source)return;const p=position.current,frame=requestAnimationFrame(()=>canvas.current?.scrollTo({left:p.left,top:p.top}));return()=>cancelAnimationFrame(frame)},[active,image,source])
 const fit=()=>{if(!diagram||!canvas.current)return;setZoom(Math.max(1,Math.min(200,Math.floor((canvas.current.clientWidth-16)/diagram.width*100))));canvas.current.scrollTo({left:0,top:0});position.current={source,left:0,top:0}}
 const png=()=>{if(!diagram||pngBusy)return;const shown=source;setPngBusy(true);void exportDiagramPng(diagram,name,()=>live.current&&latest.current===shown).then(ok=>{if(!ok&&live.current)toast('PNG export cancelled because the diagram changed.')}).catch(e=>toast((e as Error).message)).finally(()=>{if(live.current)setPngBusy(false)})}
 return <section ref={paneRef} tabIndex={paneRef?-1:undefined} className={'flowchart-preview collection-flow-preview'+(compact?' compact':'')} aria-label="Live diagram preview">
  <div className="row flowchart-toolbar"><strong>Preview</strong>{diagram&&tools&&<><B label="Zoom out diagram" disabled={zoom<=1} on={()=>setZoom(n=>Math.max(1,n-15))}>−</B><span className="muted">{zoom}%</span><B label="Zoom in diagram" disabled={zoom>=200} on={()=>setZoom(n=>Math.min(200,n+15))}>+</B><B label="Fit diagram to width" on={fit}>Fit</B></>}
   {(preview.state==='waiting'||preview.state==='rendering')&&<B label="Cancel diagram preview" on={cancel}>Cancel</B>}{(preview.state==='error'||preview.state==='cancelled')&&<B label="Retry diagram preview" on={retry}>Retry</B>}</div>
  {diagram&&tools&&<div className="row flowchart-export-actions"><B label="Export diagram SVG" on={()=>exportDiagramSvg(diagram,name)}>SVG</B><B label="Export diagram PNG" disabled={pngBusy} on={png}>{pngBusy?'Exporting…':'PNG'}</B><span className="muted">Drag or scroll to pan</span></div>}
  <div ref={canvas} className={'flowchart-canvas'+(diagram&&!compact?' pan-ready':'')} tabIndex={diagram?0:undefined} aria-label="Diagram preview"
   onScroll={()=>{if(active&&diagram&&canvas.current)position.current={source,left:canvas.current.scrollLeft,top:canvas.current.scrollTop}}}
   onPointerDown={e=>{if(compact||e.pointerType!=='mouse'||e.button!==0||!diagram||!canvas.current)return;pan.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,left:canvas.current.scrollLeft,top:canvas.current.scrollTop};e.currentTarget.setPointerCapture?.(e.pointerId)}}
   onPointerMove={e=>{const p=pan.current;if(!p||p.pointer!==e.pointerId||!canvas.current)return;canvas.current.scrollLeft=p.left+ p.x-e.clientX;canvas.current.scrollTop=p.top+p.y-e.clientY}}
   onPointerUp={()=>pan.current=null} onPointerCancel={()=>pan.current=null} onLostPointerCapture={()=>pan.current=null}>
   {diagram&&image?.svg===diagram.svg?<img className="flowchart-diagram" src={image.url} alt={'Mermaid '+diagram.diagramType+' diagram'} draggable={false} style={compact?{maxWidth:'100%',maxHeight:'200px',width:'auto',height:'auto'}:{width:Math.max(1,Math.round(diagram.width*zoom/100)),height:Math.max(1,Math.round(diagram.height*zoom/100))}}/>:<p role="status" className="flowchart-error">{preview.state==='error'?preview.error:preview.state==='cancelled'?'Preview cancelled. Your source is retained.':preview.state==='paused'?'Preview paused while this window is inactive.':'Rendering locally…'}</p>}
  </div>
  {diagram&&!compact&&diagram.warnings.length>0&&<details><summary>{diagram.warnings.length} preview warning(s)</summary><ul>{diagram.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
 </section>
}
function FlowEditor({owner,child,active,back,saved}:{owner:string;child?:Entry;active:boolean;back:()=>void;saved:(x:Entry)=>void}){
 const [initial]=useState(()=>child??{...fresh('flowchart',owner,''),answer:DEFAULT_FLOW})
 const d=useManualStudyDraft(owner,initial,child,back),[validSource,setValidSource]=useState<string|null>(null),[showPreview,setShowPreview]=useState(false)
 const source=d.value.answer??'',valid=validSource===source
 const codePane=useRef<HTMLElement>(null),previewPane=useRef<HTMLElement>(null)
 const togglePreview=()=>{const next=!showPreview;setShowPreview(next);requestAnimationFrame(()=>{const pane=next?previewPane.current:codePane.current;if(!pane?.isConnected)return;pane.focus({preventScroll:true});pane.scrollIntoView({block:'start'})})}
 const useExample=(code:string)=>{const current=d.currentValue().answer??'';if(current===code)return;if(current.trim()&&!window.confirm('Replace the current Mermaid code with this example? Your saved flowchart will not change until you select Save.'))return;d.change({answer:code})}
 const saveDraft=async()=>{const value=d.currentValue();if(!value.name.trim()){d.showError('Enter a flowchart title.');return false}if(validSource!==(value.answer??'')){d.showError('Valid preview required to save. Open this flowchart and verify its preview.');return false}return d.commit({name:value.name.trim()},saved)}
 d.saveAction.current=saveDraft
 return <section className="collection-editor scroll study-collection-editor flow-collection-editor">
  <header className="collection-editor-header"><B label="Back to flowcharts" disabled={d.busy} on={d.cancel}><ArrowLeft/></B><h2>{child?'Edit flowchart':'Create flowchart'}</h2><span className="muted" role="status">{d.busy?'Saving…':d.dirty?'Unsaved changes':'Manual save'}</span></header>
  <form className="collection-form" onSubmit={e=>{e.preventDefault();if(!d.busy)void saveDraft()}}>
   <label>Title<input autoFocus aria-label="Flowchart title" maxLength={180} required value={d.value.name} disabled={d.busy} onChange={e=>d.change({name:e.target.value})}/></label>
   <FlowDocs useExample={d.busy?undefined:useExample}/>
   <div className={'collection-flow-columns'+(showPreview?' showing-preview':'')}>
    <section ref={codePane} tabIndex={-1} className="collection-flow-code" aria-label="Mermaid code editor"><label>Mermaid code<textarea className="flowchart-source" aria-label="Flowchart code" spellCheck={false} autoCapitalize="off" rows={9} maxLength={32000} disabled={d.busy} value={source} onChange={e=>d.change({answer:e.target.value})}/></label><B label="Copy Mermaid code" on={()=>void copySource(source)}><Copy/> Copy code</B></section>
    <FlowPreview source={source} name={d.value.name||'flowchart'} active={active} onValid={setValidSource} paneRef={previewPane}/>
   </div>
   <button type="button" className="collection-mobile-preview" aria-pressed={showPreview} onClick={togglePreview}>{showPreview?'Back to code':'Preview'}</button>
   {d.error&&<p className="delete" role="alert">{d.error}</p>}
   <footer className="collection-editor-actions"><small className="muted">{valid?'Preview verified locally.':'Valid preview required to save.'}</small><div className="grow"/><B label="Cancel flowchart edit" disabled={d.busy} on={d.cancel}>Cancel</B><button type="submit" className="primary" disabled={!valid||!d.value.name.trim()||d.busy}>Save</button></footer>
  </form>
 </section>
}
function FlowDetail({owner,entry,active,back,edit}:{owner:string;entry:Entry;active:boolean;back:()=>void;edit:()=>void}){
 const [busy,setBusy]=useState(false),pending=useRef(false),backRef=useRef(back);backRef.current=back
 useEffect(()=>registerCollectionGuard(owner,{canLeave:()=>!pending.current,handleBack:()=>{if(!pending.current)backRef.current();return true}}),[owner])
 const del=async()=>{if(pending.current||!window.confirm('Move this flowchart to Trash?'))return;pending.current=true;setBusy(true);try{if(get(entry.id)!==entry)throw Error('This flowchart changed. Reopen it before deleting.');await put({...entry,trash:Date.now()});pending.current=false;back()}catch(e){toast((e as Error).message)}finally{pending.current=false;setBusy(false)}}
 return <article className="collection-workspace scroll flow-collection-detail"><header className="collection-list-header"><B label="All flowcharts" disabled={busy} on={back}><ArrowLeft/> All flowcharts</B><h2>{title(entry)}</h2></header><FlowPreview source={entry.answer||''} name={title(entry)} active={active}/><div className="collection-list-controls"><B label="Edit flowchart" cls="primary" disabled={busy} on={edit}><Edit3/> Edit</B><B label="Copy Mermaid code" on={()=>void copySource(entry.answer||'')}><Copy/> Code</B><B label="Delete flowchart" cls="delete" disabled={busy} on={()=>void del()}><Trash2/> Delete</B></div><details><summary>Original Mermaid code</summary><pre className="collection-code">{entry.answer||''}</pre></details><FlowDocs/></article>
}
export function FlowchartsCollection({id,childId,onOpenChild,active=true}:StudyCollectionProps){
 const [query,setQuery]=useState(''),[editingId,setEditingId]=useState<string|null>(null),[previewId,setPreviewId]=useState<string|null|undefined>(undefined)
 // Reset before presenting the new detail, so an immediate Edit click cannot be overwritten by a delayed route effect.
 useLayoutEffect(()=>setEditingId(null),[childId])
 const {all,rows,searching}=useStudyCollectionRows(id,'flowchart',query),pager=useCollectionPager(rows,query)
 const shownPreviewId=previewId===undefined?pager.visible[0]?.id:previewId
 if(childId){
  const item=childId===COLLECTION_NEW_ITEM?undefined:get(childId)
  if(childId!==COLLECTION_NEW_ITEM&&(!item||item.parentId!==id||item.type!=='flowchart'||item.trash))return <div className="empty"><b>Flowchart unavailable</b><B label="All flowcharts" on={()=>onOpenChild(undefined)}>Back</B></div>
  if(!item||editingId===childId)return <FlowEditor key={id+':'+childId} owner={id} child={item} active={active} back={()=>{setEditingId(null);if(!item)onOpenChild(undefined)}} saved={entry=>{setEditingId(null);setQuery('');onOpenChild(entry.id)}}/>
  return <FlowDetail key={item.id} owner={id} entry={item} active={active} back={()=>onOpenChild(undefined)} edit={()=>setEditingId(item.id)}/>
 }
 return <section className="collection-workspace scroll flowcharts-collection" aria-label="Flowchart collection"><header className="collection-list-header"><div><h2>Flowcharts</h2><small className="muted">{all.length} {all.length===1?'diagram':'diagrams'}</small></div><B label="Create flowchart" cls="primary" on={()=>onOpenChild(COLLECTION_NEW_ITEM)}><Plus/> Create flowchart</B></header>
  <div className="collection-list-controls"><label className="collection-search"><Search/><input type="search" aria-label="Search flowcharts" placeholder="Search flowcharts" value={query} onChange={e=>{setQuery(e.target.value);setPreviewId(undefined)}}/></label></div><FlowDocs/>
  {searching?<p role="status">Searching flowcharts…</p>:!rows.length?<div className="empty"><GitBranch/><b>{query.trim()?'No matching flowcharts':'Create your first flowchart'}</b><p>Paste Mermaid code to create a diagram, locally.</p></div>:<div className="collection-card-grid">{pager.visible.map(item=><article className="collection-flow-card" key={item.id}><h3>{title(item)}</h3><small className="muted">{new Date(item.updated).toLocaleDateString()}</small>{shownPreviewId===item.id?<FlowPreview source={item.answer||''} name={title(item)} active={active} compact tools={false}/>:<pre className="collection-source-excerpt">{item.answer||'No source'}</pre>}<div className="row"><button type="button" aria-pressed={shownPreviewId===item.id} aria-label={'Preview '+title(item)} onClick={()=>setPreviewId(shownPreviewId===item.id?null:item.id)}>{shownPreviewId===item.id?'Hide preview':'Preview'}</button><B label={'Open '+title(item)} cls="primary" on={()=>onOpenChild(item.id)}>Open</B></div></article>)}</div>}
  {!searching&&pager.last>0&&<footer className="collection-pagination"><B label="Previous flowchart page" disabled={!pager.page} on={()=>{setPreviewId(undefined);pager.previous()}}><ChevronLeft/></B><span>Page {pager.page+1} of {pager.last+1}</span><B label="Next flowchart page" disabled={pager.page===pager.last} on={()=>{setPreviewId(undefined);pager.next()}}><ChevronRight/></B></footer>}
 </section>
}
export default FlowchartsCollection
