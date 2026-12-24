import {type RenderRequest,type RenderResponse,diagramError,validateDiagramSource} from '../features/flowcharts/mermaid-policy'
const scope=globalThis as typeof globalThis&{onmessage:((e:MessageEvent<RenderRequest>)=>void)|null;postMessage:(response:RenderResponse)=>void}
// No application data, network clients or resource loading in this worker. The local,
// build-time static module imports are distinct from source-driven fetches.
scope.fetch=async()=>{throw new Error('Diagram rendering is offline-only.')}
scope.onmessage=async(event)=>{
 const data=event.data
 if(data?.kind!=='render'||!Number.isSafeInteger(data.id)||data.id<1||typeof data.source!=='string')return
 try{
  const blocked=validateDiagramSource(data.source)
  if(blocked)throw new Error(blocked)
  const {renderMermaid}=await import('../features/flowcharts/mermaid-engine')
  const diagram=await renderMermaid(data.source,data.id,data.palette)
  scope.postMessage({kind:'result',id:data.id,diagram})
 }catch(error){scope.postMessage({kind:'error',id:data.id,message:diagramError(error)})}
}
