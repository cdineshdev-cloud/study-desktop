import mermaid from 'mermaid'
import {MERMAID_LIMITS,validateDiagramSource,validRawDiagram,diagramError,type RawDiagram} from './mermaid-policy'
let ready=false
function initialize(){
 if(ready)return
 mermaid.initialize({startOnLoad:false,securityLevel:'stricter',imageLabels:false,linkSchemes:[],deterministic:true,output:{cssVariables:false},limits:{...MERMAID_LIMITS},suppressErrorRendering:true,logLevel:'fatal'})
 ready=true
}
/** Mermaid v13 pure SVG renderer, usable without DOM in a dedicated Worker. No mounting. */
export async function renderMermaid(source:string,id:number):Promise<RawDiagram>{
 const blocked=validateDiagramSource(source)
 if(blocked)throw new Error(blocked)
 initialize()
 try{
  const result=await mermaid.render('studyDiagram'+id,source)
  const diagram:RawDiagram={svg:result.svg,width:result.width,height:result.height,diagramType:result.diagramType,warnings:result.warnings.slice(0,20).map(w=>{const warning=w as unknown as {message?:unknown,code?:unknown};return String(warning.message??warning.code??'Diagram warning').slice(0,300)})}
  if(!validRawDiagram(diagram))throw new Error('Diagram exceeds the safe preview output or dimensions.')
  return diagram
 }catch(error){throw new Error(diagramError(error))}
}
