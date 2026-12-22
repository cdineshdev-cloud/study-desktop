import {type RawDiagram} from './mermaid-policy'
import {pngDimensions,safeDiagramFilename} from './mermaid-svg'
function saveBlob(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
export function exportDiagramSvg(diagram:RawDiagram,name:string){saveBlob(new Blob([diagram.svg],{type:'image/svg+xml;charset=utf-8'}),safeDiagramFilename(name,'svg'))}
export async function exportDiagramPng(diagram:RawDiagram,name:string,stillCurrent:()=>boolean=()=>true){
 const {width,height}=pngDimensions(diagram.width,diagram.height),canvas=document.createElement('canvas')
 canvas.width=width;canvas.height=height
 const context=canvas.getContext('2d')
 if(!context)throw new Error('PNG export is not available in this browser.')
 const url=URL.createObjectURL(new Blob([diagram.svg],{type:'image/svg+xml;charset=utf-8'}))
 try{
  const img=new Image()
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('PNG export timed out.')),12000);img.onload=()=>{clearTimeout(timer);resolve()};img.onerror=()=>{clearTimeout(timer);reject(new Error('Unable to rasterize this diagram.'))};img.src=url})
  if(!stillCurrent())return false
  context.drawImage(img,0,0,width,height)
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Unable to create PNG image.')),'image/png'))
  if(!stillCurrent())return false
  saveBlob(blob,safeDiagramFilename(name,'png'));return true
 }finally{URL.revokeObjectURL(url)}
}
