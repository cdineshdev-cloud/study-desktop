// Offline Mermaid-style subset. No HTML evaluation, URL loading or dynamic scripts.
export type Direction='TD'|'LR'|'TB'|'RL'|'BT'
export type Shape='box'|'round'|'diamond'
export type FlowNode={id:string,label:string,shape:Shape}
export type FlowEdge={from:string,to:string}
export type Graph={direction:Direction,nodes:FlowNode[],edges:FlowEdge[]}
export const DEFAULT_FLOW='flowchart TD\n  A[Start] --> B[Learn]\n  B --> C[Review]'
const MAX_LENGTH=16000,MAX_NODES=100,MAX_EDGES=200
const nodePattern=/^([A-Za-z_][\w-]*)(?:\[([^\]\n]*)\]|\(([^)\n]*)\)|\{([^}\n]*)\})?$/
function readNode(s:string):FlowNode|null{
 const match=s.trim().match(nodePattern)
 if(!match)return null
 const [,id,box,round,diamond]=match
 return {id,label:(box??round??diamond??id).slice(0,240),shape:round!==undefined?'round':diamond!==undefined?'diamond':'box'}
}
export function parseFlowchart(src:string):{graph?:Graph,error?:string}{
 if(src.length>MAX_LENGTH)return {error:'Flowchart source exceeds 16,000 characters.'}
 const lines=src.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('%%'))
 if(!lines.length)return {error:'Start with flowchart TD or flowchart LR.'}
 const header=lines.shift()!.match(/^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\s*;?$/i)
 if(!header)return {error:'Start with flowchart TD, LR, TB, RL or BT.'}
 const direction=header[1].toUpperCase() as Direction
 const nodes=new Map<string,FlowNode>(),edges:FlowEdge[]=[],edgeKeys=new Set<string>()
 const put=(node:FlowNode)=>{
  if(!nodes.has(node.id)||node.label!==node.id||node.shape!=='box')nodes.set(node.id,node)
 }
 for(let index=0;index<lines.length;index++){
  const line=lines[index].replace(/;\s*$/,'')
  const parts=line.split(/\s*-->\s*/),read=parts.map(readNode)
  if(read.some(node=>!node))return {error:`Unsupported statement ${index+1}: use A[Label], B(Label), C{Label}, or A --> B.`}
  const sequence=read as FlowNode[]
  for(let i=0;i<sequence.length;i++){
   put(sequence[i])
   if(i>0){const from=sequence[i-1].id,to=sequence[i].id,key=from+'\0'+to;if(!edgeKeys.has(key)){edgeKeys.add(key);edges.push({from,to})}}
  }
  if(nodes.size>MAX_NODES||edges.length>MAX_EDGES)return {error:'Use at most 100 nodes and 200 arrows per diagram.'}
 }
 if(!nodes.size)return {error:'Add a node or an arrow, for example A[Start] --> B[Finish].'}
 return {graph:{direction,nodes:[...nodes.values()],edges}}
}
export type LayoutNode=FlowNode&{x:number,y:number,width:number,height:number}
export type Layout={width:number,height:number,nodes:LayoutNode[],edges:FlowEdge[],horizontal:boolean}
export function layoutFlowchart(graph:Graph):Layout{
 const level=new Map<string,number>(),incoming=new Map(graph.nodes.map(n=>[n.id,0])),outgoing=new Map<string,string[]>()
 for(const e of graph.edges){if(e.from===e.to)continue;incoming.set(e.to,(incoming.get(e.to)??0)+1);outgoing.set(e.from,[...(outgoing.get(e.from)??[]),e.to])}
 const queue=graph.nodes.filter(n=>incoming.get(n.id)===0).map(n=>n.id)
 for(const id of queue)level.set(id,0)
 for(let i=0;i<queue.length;i++){
  const id=queue[i];for(const next of outgoing.get(id)??[]){level.set(next,Math.max(level.get(next)??0,(level.get(id)??0)+1));const left=(incoming.get(next)??1)-1;incoming.set(next,left);if(!left)queue.push(next)}
 }
 // Cycles are assigned a stable row/column without unbounded traversal.
 let fallback=Math.max(0,...[...level.values()])+1
 for(const n of graph.nodes)if(!level.has(n.id))level.set(n.id,fallback++)
 const rows=new Map<number,FlowNode[]>()
 for(const n of graph.nodes){let l=level.get(n.id)??0;const row=rows.get(l)??[];row.push(n);rows.set(l,row)}
 const horizontal=graph.direction==='LR'||graph.direction==='RL',reversed=graph.direction==='RL'||graph.direction==='BT'
 const span=Math.max(...rows.keys())+1,across=Math.max(1,...[...rows.values()].map(r=>r.length))
 const primary=horizontal?254:142,cross=horizontal?142:254,padding=30,nodeW=210,nodeH=98
 const width=horizontal?span*primary+2*padding:across*cross+2*padding,height=horizontal?across*cross+2*padding:span*primary+2*padding
 const nodes:LayoutNode[]=[]
 for(const [l,row] of rows){const primaryCenter=(reversed?span-l-1:l)*primary+primary/2+padding;row.forEach((node,i)=>{const crossCenter=(i+(across-row.length)/2)*cross+cross/2+padding;nodes.push({...node,x:(horizontal?primaryCenter:crossCenter)-nodeW/2,y:(horizontal?crossCenter:primaryCenter)-nodeH/2,width:nodeW,height:nodeH})})}
 return {width,height,nodes,edges:graph.edges,horizontal}
}
export function labelLines(label:string):string[]{
 // Keep combining marks attached for Tamil and other scripts.
 const chars=Array.from(label);const units:string[]=[]
 for(const char of chars){if(/\p{Mark}/u.test(char)&&units.length)units[units.length-1]+=char;else units.push(char)}
 const lines:string[]=[];let line='',size=0
 for(const unit of units){if(unit==='\n'||size>=23){lines.push(line);line='';size=0;if(lines.length>=4){lines[3]+='…';return lines}}if(unit!=='\n'){line+=unit;size++}}
 if(line||!lines.length)lines.push(line);return lines
}
