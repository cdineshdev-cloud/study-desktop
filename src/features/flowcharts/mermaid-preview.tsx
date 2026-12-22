import {useEffect,useRef,useState} from 'react'
import {type RawDiagram,type RenderRequest,type RenderResponse,validateDiagramSource,validRawDiagram,RENDER_TIMEOUT_MS} from './mermaid-policy'
import {sanitizeDiagram} from './mermaid-svg'
type Preview={state:'waiting'|'rendering'|'cancelled'|'paused',source:string}|{state:'error',source:string,error:string}|{state:'ready',source:string,diagram:RawDiagram}
export function useMermaidPreview(source:string,active=true){
 const [preview,setPreview]=useState<Preview>({state:'waiting',source}),[retry,setRetry]=useState(0)
 const currentPreview=useRef<Preview>(preview),handledRetry=useRef(-1),enabled=useRef(active)
 const worker=useRef<Worker|null>(null),inFlight=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),delay=useRef<ReturnType<typeof setTimeout>|null>(null),generation=useRef(0),latest=useRef(source)
 latest.current=source;enabled.current=active
 const publish=(value:Preview)=>{currentPreview.current=value;setPreview(value)}
 const clearTimers=()=>{if(timer.current!==null)clearTimeout(timer.current);if(delay.current!==null)clearTimeout(delay.current);timer.current=null;delay.current=null}
 const terminate=()=>{worker.current?.terminate();worker.current=null;inFlight.current=false}
 const invalidate=()=>{generation.current++;clearTimers();if(inFlight.current)terminate()}
 useEffect(()=>()=>{
  generation.current++;clearTimers();terminate()
 },[])
 useEffect(()=>{
  invalidate()
  // Hidden/minimized/background windows keep the completed immutable preview, but not
  // their expensive renderer. An interrupted render restarts only after the window resumes.
  if(!active){terminate();return}
  const previous=currentPreview.current
  if(handledRetry.current===retry&&previous.source===source&&['ready','error','cancelled'].includes(previous.state))return
  handledRetry.current=retry
  const current=++generation.current,blocked=validateDiagramSource(source)
  if(blocked){publish({state:'error',source,error:blocked});return}
  publish({state:'waiting',source})
  delay.current=setTimeout(()=>{
   delay.current=null
   if(current!==generation.current||latest.current!==source||!enabled.current)return
   const fail=(message:string)=>{if(current!==generation.current||latest.current!==source||!enabled.current)return;clearTimers();terminate();publish({state:'error',source,error:message})}
   try{
    if(!worker.current)worker.current=new Worker(new URL('./flow-worker.js',import.meta.url),{type:'module',name:'study-mermaid-preview'})
    const renderer=worker.current
    inFlight.current=true
    publish({state:'rendering',source})
    renderer.onmessage=(e:MessageEvent<RenderResponse>)=>{
     if(current!==generation.current||latest.current!==source||!enabled.current||renderer!==worker.current||e.data?.id!==current)return
     clearTimers();inFlight.current=false
     if(e.data.kind==='error'){publish({state:'error',source,error:String(e.data.message??'Invalid Mermaid diagram.').slice(0,1000)});return}
     if(e.data.kind!=='result'||!validRawDiagram(e.data.diagram)){fail('Invalid diagram renderer response.');return}
     try{publish({state:'ready',source,diagram:sanitizeDiagram(e.data.diagram)})}catch(error){fail((error as Error).message)}
    }
    renderer.onerror=()=>fail('The local Mermaid renderer could not start. Retry the preview.')
    renderer.onmessageerror=()=>fail('The diagram preview response could not be read.')
    timer.current=setTimeout(()=>fail('Preview exceeded the time limit. Source unchanged; simplify the diagram or retry.'),RENDER_TIMEOUT_MS)
    renderer.postMessage({kind:'render',id:current,source} satisfies RenderRequest)
   }catch(error){fail((error as Error).message||'Unable to start local diagram preview.')}
  },350)
  return()=>invalidate()
 },[source,retry,active])
 const current=preview.source===source?preview:{state:'waiting',source} as Preview
 const visible:Preview=!active&&(current.state==='waiting'||current.state==='rendering')?{state:'paused',source}:current
 return {preview:visible,cancel:()=>{invalidate();terminate();handledRetry.current=retry;publish({state:'cancelled',source})},retry:()=>setRetry(n=>n+1)}
}
