import React,{lazy,Suspense,useEffect,useRef,useState} from 'react'
import {B} from '../../shared/common'
import {get,toast} from '../../storage/store'
import {draft,schedule,saveDraft} from '../../shared/editor/drafts'
import SaveStatus from '../../shared/editor/save-status'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
import {DEFAULT_FLOW} from '../flowcharts/flowchart'
import {useMermaidPreview} from '../flowcharts/mermaid-preview'
import {exportDiagramPng,exportDiagramSvg} from '../flowcharts/mermaid-export'

const Editor=lazy(()=>import('../../shared/editor/editor'))
function persist(id:string){void saveDraft(id).catch(()=>toast('Local save failed. Keep this window open and retry.'))}
export function ConceptDocument({id}:{id:string}){
 const x=get(id)!,d=draft.get(id),[name,setName]=useState(d?.name??x.name),[topic,setTopic]=useState(d?.label??x.label??'')
 const persistedName=useRef(x.name),persistedTopic=useRef(x.label??'')
 useEffect(()=>{const prev=persistedName.current;persistedName.current=x.name;setName(current=>current===prev&&draft.get(id)?.name===undefined?x.name:current)},[x.name,id])
 useEffect(()=>{const topic=x.label??'',prev=persistedTopic.current;persistedTopic.current=topic;setTopic(current=>current===prev&&draft.get(id)?.label===undefined?topic:current)},[x.label,id])
 return <article className="scroll document study-file concept-document" key={id}>
  <div className="study-file-fields"><label>Concept title<input aria-label="Concept title" value={name} placeholder="Concept name" onChange={e=>{setName(e.target.value);schedule(id,{name:e.target.value})}} onBlur={()=>persist(id)}/></label><label>Topic<input aria-label="Concept topic" value={topic} placeholder="e.g. Networking" onChange={e=>{setTopic(e.target.value);schedule(id,{label:e.target.value})}} onBlur={()=>persist(id)}/></label></div>
  <p className="study-file-caption">Explanation, examples & extra details</p>
  <LazyOutletBoundary label="Concept editor"><Suspense fallback={<p className="muted">Opening editor…</p>}><Editor initial={d?.html??x.html??''} onChange={html=>schedule(id,{html})}/></Suspense></LazyOutletBoundary>
  <SaveStatus id={id} className="muted study-file-caption"/>
 </article>
}
export function FlowchartDocument({id,active=true}:{id:string,active?:boolean}){
 const x=get(id)!,d=draft.get(id),[name,setName]=useState(d?.name??x.name),[source,setSource]=useState(d?.answer??x.answer??DEFAULT_FLOW),[zoom,setZoom]=useState(100),[pngBusy,setPngBusy]=useState(false)
 const {preview,cancel,retry}=useMermaidPreview(source,active),canvas=useRef<HTMLDivElement>(null)
 const diagram=preview.state==='ready'?preview.diagram:null
 const [image,setImage]=useState<{svg:string,url:string}|null>(null)
 const sourceRef=useRef(source),live=useRef(true);sourceRef.current=source
 const persistedName=useRef(x.name)
 const pan=useRef<{id:number,x:number,y:number,left:number,top:number}|null>(null)
 const savedPan=useRef<{source:string,left:number,top:number}|null>(null)
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 useEffect(()=>{const previous=persistedName.current;persistedName.current=x.name;setName(value=>value===previous&&draft.get(id)?.name===undefined?x.name:value)},[id,x.name])
 useEffect(()=>{
  if(!diagram){setImage(null);return}
  const url=URL.createObjectURL(new Blob([diagram.svg],{type:'image/svg+xml;charset=utf-8'}));setImage({svg:diagram.svg,url})
  return()=>URL.revokeObjectURL(url)
 },[diagram])
 const rememberPan=()=>{if(active&&diagram&&image?.svg===diagram.svg&&canvas.current)savedPan.current={source,left:canvas.current.scrollLeft,top:canvas.current.scrollTop}}
 useEffect(()=>{
  if(!active){pan.current=null;return}
  if(!image||savedPan.current?.source!==source)return
  const position=savedPan.current,frame=requestAnimationFrame(()=>{if(canvas.current){canvas.current.scrollLeft=position.left;canvas.current.scrollTop=position.top}})
  return()=>cancelAnimationFrame(frame)
 },[active,image,source])
 const fit=()=>{if(!diagram||!canvas.current)return;const availableWidth=Math.max(1,canvas.current.clientWidth-16);setZoom(Math.max(1,Math.min(200,Math.floor(availableWidth/diagram.width*100))));canvas.current.scrollTo({left:0,top:0});savedPan.current={source,left:0,top:0}}
 const exportPng=()=>{if(!diagram||pngBusy)return;const rendered=source;setPngBusy(true);void exportDiagramPng(diagram,name,()=>live.current&&sourceRef.current===rendered).then(ok=>{if(!ok&&live.current)toast('PNG export cancelled because the diagram changed.')}).catch(e=>{if(live.current)toast((e as Error).message)}).finally(()=>{if(live.current)setPngBusy(false)})}
 const startPan=(e:React.PointerEvent<HTMLDivElement>)=>{if(e.pointerType!=='mouse'||e.button!==0||!diagram||!canvas.current)return;pan.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:canvas.current.scrollLeft,top:canvas.current.scrollTop};e.currentTarget.setPointerCapture?.(e.pointerId)}
 const movePan=(e:React.PointerEvent<HTMLDivElement>)=>{const p=pan.current;if(!p||p.id!==e.pointerId)return;e.currentTarget.scrollLeft=p.left+p.x-e.clientX;e.currentTarget.scrollTop=p.top+p.y-e.clientY}
 const stopPan=()=>{pan.current=null}
 return <article className="scroll document study-file flowchart-document" key={id}>
  <div className="study-file-fields"><label>Flowchart title<input aria-label="Flowchart title" value={name} placeholder="Flowchart name" onChange={e=>{setName(e.target.value);schedule(id,{name:e.target.value})}} onBlur={()=>persist(id)}/></label></div>
  <label className="flowchart-source-label">Mermaid source<textarea className="flowchart-source" aria-label="Flowchart code" spellCheck={false} autoCapitalize="off" rows={7} value={source} onChange={e=>{sourceRef.current=e.target.value;setSource(e.target.value);schedule(id,{answer:e.target.value})}} onBlur={()=>persist(id)}/></label>
  <details className="flowchart-help"><summary>Mermaid syntax and offline limits</summary><p>Use Mermaid flowchart syntax including directions, labeled arrows, decision shapes, subgraphs and styles. Other bundled Mermaid diagram types are also available. Config directives, external images/icons, interactive links and scripts are disabled. Large diagrams are bounded to keep this workspace responsive; original source always stays saved.</p><pre>flowchart LR{"\n  subgraph Learn\n    A[Read] --> B{Understand?}\n  end\n  B -->|Yes| C[Review]\n  B -->|No| A"}</pre></details>
  <section className="flowchart-preview"><div className="row flowchart-toolbar"><strong>Preview</strong>{diagram&&<><B label="Zoom out diagram" disabled={zoom<=1} on={()=>setZoom(n=>Math.max(1,n-15))}>−</B><span className="muted">{zoom}%</span><B label="Zoom in diagram" disabled={zoom>=200} on={()=>setZoom(n=>Math.min(200,n+15))}>+</B><B label="Fit diagram to width" on={fit}>Fit</B></>}{(preview.state==='waiting'||preview.state==='rendering')&&<B label="Cancel diagram preview" on={cancel}>Cancel</B>}{(preview.state==='error'||preview.state==='cancelled')&&<B label="Retry diagram preview" on={retry}>Retry</B>}</div>
  {diagram&&<div className="row flowchart-export-actions"><B label="Export diagram SVG" on={()=>exportDiagramSvg(diagram,name)}>SVG</B><B label="Export diagram PNG" disabled={pngBusy} on={exportPng}>{pngBusy?'Exporting…':'PNG'}</B><span className="muted">Drag or scroll to pan</span></div>}
  <div ref={canvas} className={'flowchart-canvas'+(diagram?' pan-ready':'')} tabIndex={diagram?0:undefined} aria-label="Diagram preview" onScroll={rememberPan} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={stopPan} onPointerCancel={stopPan} onLostPointerCapture={stopPan}>
   {diagram&&image?.svg===diagram.svg?<img className="flowchart-diagram" src={image.url} alt={'Mermaid '+diagram.diagramType+' diagram'} draggable={false} style={{width:Math.max(1,Math.round(diagram.width*zoom/100)),height:Math.max(1,Math.round(diagram.height*zoom/100))}}/>:<p role="status" className="flowchart-error">{preview.state==='error'?preview.error:preview.state==='cancelled'?'Preview cancelled. Your source is still saved.':preview.state==='paused'?'Preview paused while this window is inactive.':'Rendering locally…'}</p>}
  </div>{diagram&&diagram.warnings.length>0&&<details className="flowchart-help"><summary>{diagram.warnings.length} diagram {diagram.warnings.length===1?'warning':'warnings'}</summary><ul>{diagram.warnings.map((warning,i)=><li key={i}>{warning}</li>)}</ul></details>}</section>
  <SaveStatus id={id} className="muted study-file-caption" detail="Source is preserved even if preview fails."/>
 </article>
}
