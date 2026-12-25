import {type RawDiagram} from './mermaid-policy'
import {pngDimensions,safeDiagramFilename,sanitizeDiagram} from './mermaid-svg'
function saveBlob(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
export function exportDiagramSvg(diagram:RawDiagram,name:string){saveBlob(new Blob([sanitizeDiagram(diagram).svg],{type:'image/svg+xml;charset=utf-8'}),safeDiagramFilename(name,'svg'))}
export function diagramBlobDataUrl(blob:Blob):Promise<string>{return new Promise((resolve,reject)=>{const reader=new FileReader(),timer=setTimeout(()=>{reader.abort();reject(Error('Diagram image preparation timed out.'))},12000);reader.onload=()=>{clearTimeout(timer);resolve(String(reader.result))};reader.onerror=()=>{clearTimeout(timer);reject(Error('Unable to read local diagram image.'))};reader.readAsDataURL(blob)})}
async function decode(src:string){const img=new Image();await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Diagram image decoding timed out.')),12000);img.onload=()=>{clearTimeout(timer);resolve()};img.onerror=()=>{clearTimeout(timer);reject(Error('Unable to rasterize the saved diagram.'))};img.src=src});if(!img.naturalWidth||!img.naturalHeight)throw Error('The saved diagram decoded without visible dimensions.');return img}
/** Validate actual raster content, not only title/PNG magic. Small readback
 * perturbations do not count as visible variation. No source-derived markup
 * reaches the page DOM. */
function visibleDiagram(canvas:HTMLCanvasElement){
 const sample=document.createElement('canvas');sample.width=sample.height=96;const g=sample.getContext('2d');if(!g)return false
 try{g.drawImage(canvas,0,0,96,96);const data=g.getImageData(0,0,96,96).data;let opaque=0,other=0,reference:number[]|undefined,transparent=0
  for(let i=0;i<data.length;i+=4){if(data[i+3]<32){transparent++;continue}if(data[i+3]<160)continue;opaque++;const p=[data[i],data[i+1],data[i+2]];if(!reference)reference=p;else if(Math.max(...p.map((v,n)=>Math.abs(v-reference![n])))>=36)other++}
  return opaque>=8&&(other>=8||transparent>=8)
 }finally{sample.width=sample.height=0}
}
export async function rasterizeDiagramPng(raw:RawDiagram,stillCurrent:()=>boolean=()=>true,paper?:string,targetWidth=0){
 const diagram=sanitizeDiagram(raw),scale=Math.max(1,Number.isFinite(targetWidth)?Math.min(2112,targetWidth)/diagram.width:1),{width,height}=pngDimensions(diagram.width*scale,diagram.height*scale),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
 const context=canvas.getContext('2d');if(!context)throw Error('PNG export is not available in this browser.')
 const svg=new Blob([diagram.svg],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(svg)
 try{
  let img:HTMLImageElement;try{img=await decode(url)}catch{if(!stillCurrent())return null;img=await decode(await diagramBlobDataUrl(svg))}
  if(!stillCurrent())return null
  context.drawImage(img,0,0,width,height)
  if(!visibleDiagram(canvas))throw Error('The saved diagram produced no verifiable visible preview. Nothing was downloaded.')
  if(paper&&/^#[0-9a-f]{6}$/i.test(paper)){context.globalCompositeOperation='destination-over';context.fillStyle=paper;context.fillRect(0,0,width,height);context.globalCompositeOperation='source-over'}
  const blob=await new Promise<Blob>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Diagram PNG encoding timed out.')),12000);canvas.toBlob(b=>{clearTimeout(timer);b?resolve(b):reject(Error('Unable to create PNG image.'))},'image/png')});return stillCurrent()?blob:null
 }finally{URL.revokeObjectURL(url);canvas.width=canvas.height=0}
}
export async function exportDiagramPng(diagram:RawDiagram,name:string,stillCurrent:()=>boolean=()=>true){const blob=await rasterizeDiagramPng(diagram,stillCurrent);if(!blob)return false;saveBlob(blob,safeDiagramFilename(name,'png'));return true}
