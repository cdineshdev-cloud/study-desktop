import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {rasterMime} from '../../shared/common'
import {inspectRaster,OPTIMIZE_MAX_BYTES} from './raster-inspect'

export type ImageQuality='compressed'|'hd'
export type ChosenImage={file:File;quality:ImageQuality}
export type CropRect={x:number;y:number;width:number;height:number}
export function boundedCrop(rect:CropRect,w:number,h:number):CropRect{
 const integer=(v:number,fallback:number)=>Number.isFinite(v)?Math.round(v):fallback
 const x=Math.min(w-1,Math.max(0,integer(rect.x,0))),y=Math.min(h-1,Math.max(0,integer(rect.y,0)))
 return {x,y,width:Math.min(w-x,Math.max(1,integer(rect.width,w))),height:Math.min(h-y,Math.max(1,integer(rect.height,h)))}
}
function cropFull(w:number,h:number):CropRect{return {x:0,y:0,width:w,height:h}}
async function readCropSource(file:File){
 if(!file.size||file.size>OPTIMIZE_MAX_BYTES)throw Error('Choose an intact image smaller than 16 MB.')
 const mime=await rasterMime(file),header=inspectRaster(new Uint8Array(await file.arrayBuffer()),mime,true)
 if(!header.eligible)throw Error('This image cannot be cropped safely ('+header.reason+'). Choose a supported still raster without unsupported metadata.')
 return {url:URL.createObjectURL(file.slice(0,file.size,mime)),width:header.width,height:header.height}
}
export async function cropImageFile(file:File,image:CanvasImageSource,rect:CropRect,w:number,h:number):Promise<File>{
 const area=boundedCrop(rect,w,h)
 if(area.x===0&&area.y===0&&area.width===w&&area.height===h)return file
 const canvas=document.createElement('canvas');canvas.width=area.width;canvas.height=area.height
 let timeout:ReturnType<typeof setTimeout>|undefined
 try{
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Crop is unavailable in this browser.')
  ctx.imageSmoothingEnabled=false
  ctx.drawImage(image,area.x,area.y,area.width,area.height,0,0,area.width,area.height)
  const output=await Promise.race([new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not encode the selected crop. Nothing was saved.')),'image/png')),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(Error('Crop encoding timed out. Select a smaller rectangle or use the original image.')),8000)})])
  if(output.type!=='image/png'||output.size>OPTIMIZE_MAX_BYTES)throw Error('Selected crop is too large or cannot be encoded safely. Select a smaller rectangle.')
  return new File([output],file.name,{type:'image/png',lastModified:file.lastModified})
 }finally{clearTimeout(timeout);canvas.width=canvas.height=0}
}
type Source=Awaited<ReturnType<typeof readCropSource>>
function formatBytes(bytes:number){return bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(1)+' KB':(bytes/1048576).toFixed(2)+' MB'}
function ImageChoice({file,allowHd,finish,onCancelRef}:{file:File;allowHd:boolean;finish:(value?:ChosenImage)=>void;onCancelRef:{current:()=>boolean}}){
 const [quality,setQuality]=useState<ImageQuality>('compressed')
 const [source,setSource]=useState<Source>(),[open,setOpen]=useState(false),[ready,setReady]=useState(false),[working,setWorking]=useState(false),[error,setError]=useState('')
 const [previewChecked,setPreviewChecked]=useState(false)
 const [rect,setRect]=useState<CropRect>(),[confirmed,setConfirmed]=useState<CropRect>()
 onCancelRef.current=()=>{if(!open)return false;drag.current=null;setOpen(false);setError('');return true}
 const image=useRef<HTMLImageElement>(null),drag=useRef<{x:number;y:number;id:number}|null>(null),alive=useRef(true),sourceRef=useRef<Source|undefined>(undefined)
 // Keep the original pixels until the user explicitly commits a crop.
 useEffect(()=>{alive.current=true;let disposed=false
  document.querySelector<HTMLButtonElement>('.image-choice-dialog .actions button:last-child')?.focus()
  void readCropSource(file).then(loaded=>{if(disposed||!alive.current){URL.revokeObjectURL(loaded.url);return}sourceRef.current=loaded;setSource(loaded)}).catch(()=>{/* Normal compression validation gives exact failure on Insert. */}).finally(()=>{if(alive.current)setPreviewChecked(true)})
  return()=>{disposed=true;alive.current=false;if(sourceRef.current)URL.revokeObjectURL(sourceRef.current.url);sourceRef.current=undefined}
 },[])
 async function start(){
  if(working)return
  setError('');setWorking(true)
  try{
   let loaded=sourceRef.current
   if(!loaded){loaded=await readCropSource(file);if(!alive.current){URL.revokeObjectURL(loaded.url);return}sourceRef.current=loaded;setSource(loaded)}
   setRect(confirmed??cropFull(loaded.width,loaded.height));setOpen(true)
  }catch(e){if(alive.current)setError((e as Error).message)}finally{if(alive.current)setWorking(false)}
 }
 const setArea=(value:CropRect)=>{if(source)setRect(boundedCrop(value,source.width,source.height))}
 const shownCrop=!open?confirmed:undefined
 const shownWidth=shownCrop?.width??source?.width??1,shownHeight=shownCrop?.height??source?.height??1
 const point=(e:React.PointerEvent<HTMLDivElement>)=>{
  const r=e.currentTarget.getBoundingClientRect();return {x:Math.max(0,Math.min(source!.width,Math.round((e.clientX-r.left)*source!.width/r.width))),y:Math.max(0,Math.min(source!.height,Math.round((e.clientY-r.top)*source!.height/r.height)))}
 }
 const select=(e:React.PointerEvent<HTMLDivElement>)=>{const first=drag.current;if(!open||!first||first.id!==e.pointerId)return;const p=point(e);setArea({x:Math.min(first.x,p.x),y:Math.min(first.y,p.y),width:Math.abs(first.x-p.x),height:Math.abs(first.y-p.y)})}
 async function insert(){
  if(working)return
  if(!confirmed){finish({file,quality});return}
  // The preview stays mounted (hidden when collapsed) to hold a decoded local image.
  const img=image.current
  if(!source||!img||!ready||img.naturalWidth!==source.width||img.naturalHeight!==source.height){setError('Could not read the confirmed crop. Reset or select a valid image.');return}
  setWorking(true);setError('')
  try{const transformed=await cropImageFile(file,img,confirmed,source.width,source.height);if(alive.current)finish({file:transformed,quality})}
  catch(e){if(alive.current)setError((e as Error).message)}finally{if(alive.current)setWorking(false)}
 }
 return <div className="image-choice-body">
  <h2 id="image-choice-title">Insert image</h2><p className="image-choice-filename">{file.name}<span className="image-choice-meta"> · {formatBytes(file.size)}{source?' · '+source.width+' × '+source.height:''}</span></p>
  {!open&&<div className="row flex-wrap"><button type="button" onClick={start} disabled={working||!previewChecked}>{confirmed?'Edit crop':'Crop image'}</button>{confirmed?<><span>Crop confirmed: {confirmed.width} × {confirmed.height}</span><button type="button" onClick={()=>{setConfirmed(undefined);setError('')}}>Use original image</button></>:<span className="muted">Whole image · no crop</span>}</div>}
  {source&&<section className="image-crop-tool" aria-label={open?'Crop tool':'Image preview'}>
   {open&&<p>Drag a selection or enter pixel coordinates. Confirm crop to apply it.</p>}
   <div className="image-crop-preview" style={{aspectRatio:shownWidth+'/'+shownHeight,maxWidth:'min(100%, '+Math.max(1,Math.round(shownWidth/shownHeight*(open?280:150)))+'px)'}} onPointerDown={e=>{
    if(!open||!ready||e.button!==0)return;e.preventDefault();const p=point(e);drag.current={...p,id:e.pointerId};e.currentTarget.setPointerCapture(e.pointerId);setArea({...p,width:1,height:1})
   }} onPointerMove={select} onPointerUp={e=>{select(e);drag.current=null}} onPointerCancel={()=>{drag.current=null}}>
    <img ref={image} alt={shownCrop?'Confirmed crop preview':'Original image preview'} style={shownCrop?{position:'absolute',width:source.width/shownCrop.width*100+'%',height:source.height/shownCrop.height*100+'%',left:-shownCrop.x/shownCrop.width*100+'%',top:-shownCrop.y/shownCrop.height*100+'%',maxWidth:'none'}:{}} src={source.url} draggable={false} onLoad={e=>{const valid=e.currentTarget.naturalWidth===source.width&&e.currentTarget.naturalHeight===source.height;setReady(valid);if(!valid)setError('Image dimensions do not match the source. Crop is unavailable.')}} onError={()=>{setReady(false);setError('Could not decode the image. Crop is unavailable.')}}/>
    {open&&ready&&rect&&<div aria-hidden="true" className="image-crop-rect" style={{left:100*rect.x/source.width+'%',top:100*rect.y/source.height+'%',width:100*rect.width/source.width+'%',height:100*rect.height/source.height+'%'}}/>}
   </div>
   {open&&rect&&<div className="image-crop-fields">{(['x','y','width','height'] as const).map(k=><label key={k}>{({x:'Left',y:'Top',width:'Width',height:'Height'})[k]}<input type="number" step={1} min={k==='width'||k==='height'?1:0} max={k==='x'?source.width-1:k==='y'?source.height-1:k==='width'?source.width-rect.x:source.height-rect.y} value={rect[k]} onChange={e=>setArea({...rect,[k]:Number(e.target.value)})}/></label>)}</div>}
   {open&&<div className="row flex-wrap"><button type="button" onClick={()=>setRect(cropFull(source.width,source.height))}>Reset selection</button><button type="button" onClick={()=>{drag.current=null;setOpen(false);setError('')}}>Discard crop changes</button><button type="button" className="primary" disabled={!ready||!rect} onClick={()=>{setConfirmed(rect);setOpen(false);drag.current=null}}>Confirm crop</button></div>}
  </section>}
  <label className="image-hd-toggle"><input type="checkbox" role="switch" aria-label="HD image" checked={quality==='hd'} disabled={!allowHd} onChange={e=>setQuality(e.target.checked?'hd':'compressed')}/><strong>HD</strong><small>{quality==='hd'?'Full-resolution lossless WebP. HD images may increase your backup file size.':'Compressed WebP · maximum 300 KB.'}</small></label>
  <fieldset><legend>Storage</legend><label><input type="radio" name="image-destination" checked readOnly/>Save in File <small>Included in local backup.</small></label><label><input type="radio" name="image-destination" disabled/>Save to Cloud <small>Secure cloud storage is unavailable.</small></label></fieldset>
  <p className="muted">Save adds the image to the editor. Save the file to keep it permanently.</p><p role="alert">{error}</p><div className="actions"><button type="button" onClick={()=>finish()}>Cancel</button><button type="button" className="primary" disabled={working||open} onClick={insert}>{working?'Working…':'Save'}</button></div>
 </div>
}
let activeClose:(()=>void)|undefined
/** Lazy, explicit local image chooser. Null/undefined means no insertion. No
 * attachment creation or persistence occurs inside this dialog. */
export function chooseImageFile(file:File,signal:AbortSignal,allowHd:boolean):Promise<ChosenImage|undefined>{
 if(signal.aborted)return Promise.resolve(undefined)
 if(activeClose)return Promise.reject(Error('Finish the current image choice first.'))
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='image-choice-dialog';dialog.setAttribute('aria-labelledby','image-choice-title')
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null
  const root=createRoot(dialog);let settled=false
  const finish=(value?:ChosenImage)=>{if(settled)return;settled=true;activeClose=undefined;signal.removeEventListener('abort',cancel);dialog.removeEventListener('cancel',onCancel);dialog.removeEventListener('close',cancel);if(dialog.open)dialog.close();dialog.remove();queueMicrotask(()=>root.unmount());if(previous?.isConnected)previous.focus({preventScroll:true});resolve(value)}
  const onCancelRef={current:()=>false}
  const cancel=()=>finish(),onCancel=(e:Event)=>{e.preventDefault();if(!onCancelRef.current())finish()}
  activeClose=cancel;signal.addEventListener('abort',cancel,{once:true});dialog.addEventListener('cancel',onCancel);dialog.addEventListener('close',cancel);document.body.append(dialog)
  root.render(<ImageChoice file={file} allowHd={allowHd} finish={finish} onCancelRef={onCancelRef}/>)
  try{dialog.showModal()}catch{finish()}
 })
}
