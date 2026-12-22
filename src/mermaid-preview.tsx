import {useEffect,useRef,useState} from 'react'
import {type RawDiagram,type RenderRequest,type RenderResponse,validateDiagramSource,validRawDiagram,RENDER_TIMEOUT_MS} from './mermaid-policy'
import {sanitizeDiagram} from './mermaid-svg'
type Preview={state:'waiting'|'rendering'|'cancelled',source:string}|{state:'error',source:string,error:string}|{state:'ready',source:string,diagram:RawDiagram}
export function useMermaidPreview(source:string){
 const [preview,setPreview]=useState<Preview>({state:'waiting',source}),[retry,setRetry]=useState(0)
 const worker=useRef<Worker|null>(null),inFlight=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),delay=useRef<ReturnType<typeof setTimeout>|null>(null),generation=useRef(0),latest=useRef(source)
 latest.current=source
 const clearTimers=()=>{if(timer.current!==null)clearTimeout(timer.current);if(delay.current!==null)clearTimeout(delay.current);timer.current=null;delay.current=null}
 const terminate=()=>{worker.current?.terminate();worker.current=null;inFlight.current=false}
 const invalidate=()=>{generation.current++;clearTimers();if(inFlight.current)terminate()}
 useEffect(()=>()=>{
  generation.current++;clearTimers();terminate()
 },[])
 useEffect(()=>{
  invalidate()
  const current=++generation.current,blocked=validateDiagramSource(source)
  if(blocked){setPreview({state:'error',source,error:blocked});return}
  setPreview({state:'waiting',source})
  delay.current=setTimeout(()=>{
   delay.current=null
   if(current!==generation.current||latest.current!==source)return
   const fail=(message:string)=>{if(current!==generation.current||latest.current!==source)return;clearTimers();terminate();setPreview({state:'error',source,error:message})}
   try{
    if(!worker.current)worker.current=new Worker(new URL('./flow-worker.js',import.meta.url),{type:'module',name:'study-mermaid-preview'})
    const active=worker.current
    inFlight.current=true
    setPreview({state:'rendering',source})
    active.onmessage=(e:MessageEvent<RenderResponse>)=>{
     if(current!==generation.current||latest.current!==source||active!==worker.current||e.data?.id!==current)return
     clearTimers();inFlight.current=false
     if(e.data.kind==='error'){setPreview({state:'error',source,error:String(e.data.message??'Invalid Mermaid diagram.').slice(0,1000)});return}
     if(e.data.kind!=='result'||!validRawDiagram(e.data.diagram)){fail('Invalid diagram renderer response.');return}
     try{setPreview({state:'ready',source,diagram:sanitizeDiagram(e.data.diagram)})}catch(error){fail((error as Error).message)}
    }
    active.onerror=()=>fail('The local Mermaid renderer could not start. Retry the preview.')
    active.onmessageerror=()=>fail('The diagram preview response could not be read.')
    timer.current=setTimeout(()=>fail('Preview exceeded the time limit. Source saved; simplify the diagram or retry.'),RENDER_TIMEOUT_MS)
    active.postMessage({kind:'render',id:current,source} satisfies RenderRequest)
   }catch(error){fail((error as Error).message||'Unable to start local diagram preview.')}
  },350)
  return()=>invalidate()
 },[source,retry])
 const current=preview.source===source?preview:{state:'waiting',source} as Preview
 return {preview:current,cancel:()=>{invalidate();terminate();setPreview({state:'cancelled',source})},retry:()=>setRetry(n=>n+1)}
}
