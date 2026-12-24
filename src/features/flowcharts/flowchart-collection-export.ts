import {title,type Entry} from '../../storage/store'
import type {CollectionExportRow} from '../../shared/collection-export'
import {validateDiagramSource,validRawDiagram,RENDER_TIMEOUT_MS,type RawDiagram,type DiagramPalette,type RenderRequest,type RenderResponse} from './mermaid-policy'
import {sanitizeDiagram} from './mermaid-svg'

/** Independent local renderer for committed exports. No dependency on visible
 * preview state, and never more than one worker per sequential row. */
export async function renderForExport(source:string,signal:AbortSignal,palette?:DiagramPalette):Promise<RawDiagram>{
 signal.throwIfAborted()
 const blocked=validateDiagramSource(source);if(blocked)throw Error(blocked)
 return new Promise((resolve,reject)=>{
  let worker:Worker|undefined,timer:ReturnType<typeof setTimeout>|undefined,settled=false
  const finish=(error?:unknown,diagram?:RawDiagram)=>{
   if(settled)return;settled=true;if(timer)clearTimeout(timer);signal.removeEventListener('abort',aborted);worker?.terminate()
   if(error)reject(error);else resolve(diagram!)
  }
  const aborted=()=>finish(signal.reason??new DOMException('Export cancelled','AbortError'))
  signal.addEventListener('abort',aborted,{once:true})
  if(signal.aborted){aborted();return}
  try{
   worker=new Worker(new URL('./flow-worker.js',import.meta.url),{type:'module',name:'study-mermaid-export'})
   worker.onmessage=(event:MessageEvent<RenderResponse>)=>{
    const result=event.data;if(result?.id!==1)return
    if(result.kind==='error'){finish(Error(String(result.message).slice(0,1000)));return}
    if(result.kind!=='result'||!validRawDiagram(result.diagram)){finish(Error('Invalid local diagram response.'));return}
    try{finish(undefined,sanitizeDiagram(result.diagram))}catch(e){finish(e)}
   }
   worker.onerror=()=>finish(Error('Unable to start the local diagram renderer.'))
   worker.onmessageerror=()=>finish(Error('Unable to read the local diagram response.'))
   timer=setTimeout(()=>finish(Error('Local diagram rendering exceeded its safe time limit.')),RENDER_TIMEOUT_MS)
   worker.postMessage({kind:'render',id:1,source,palette} satisfies RenderRequest)
  }catch(e){finish(e)}
 })
}
export async function buildFlowExportRow(row:Entry,{signal}:{signal:AbortSignal}):Promise<CollectionExportRow>{
 signal.throwIfAborted()
 if(row.type!=='flowchart')throw Error('Expected a saved flowchart.')
 const source=row.answer??'',fields=[...(row.label?[{label:'Topic',value:row.label}]:[]),...(row.trick?[{label:'Memory Trick',value:row.trick}]:[])]
 const base={id:row.id,title:title(row),fields,richHtml:row.html??''}
 try{return {...base,diagram:{source,raw:await renderForExport(source,signal)}}}
 catch(e){
  signal.throwIfAborted()
  // Preserve exact source and an explicit, named reason; never omit an
  // unrenderable imported legacy diagram or fabricate a valid preview.
  return {...base,diagram:{source,warning:'Diagram unavailable: '+(e instanceof Error?e.message:String(e))}}
 }
}
