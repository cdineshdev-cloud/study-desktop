import type {Pixels} from './image-codecs'
/** Conservative PNG-only candidate for a scan whose exact output is too large.
 * Do not resize; keep all detected ink, color, strong edges and 2px halo
 * unchanged. Bright, almost-neutral, textured paper alone may move by one
 * common RGB offset of at most 2, preserving channel differences. This is
 * bounded visual optimization, not exact original RGBA or universal OCR. */
export function compactScanPaper(p:Pixels):Pixels|undefined{
 const {data:d,width:w,height:h}=p,N=w*h,mask=new Uint8Array(N)
 if(N<64*64||d.length!==N*4)return
 let paper=0,ink=0,texture=0,pairs=0
 const bright=(i:number)=>Math.min(d[i],d[i+1],d[i+2])>=205&&Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2])<=20
 const delta=(i:number,j:number)=>Math.max(Math.abs(d[i]-d[j]),Math.abs(d[i+1]-d[j+1]),Math.abs(d[i+2]-d[j+2]))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const pos=y*w+x,i=4*pos
  if(d[i+3]!==255)return
  const isPaper=bright(i)
  if(isPaper)paper++;else{mask[pos]=1;if(Math.max(d[i],d[i+1],d[i+2])<180)ink++}
  for(let axis=0;axis<2;axis++){
   if(axis===0?x+1===w:y+1===h)continue
   const q=pos+(axis===0?1:w),v=delta(i,4*q)
   if(v>=18){mask[pos]=mask[q]=1}
   if(isPaper&&bright(q*4)){pairs++;if(v>=3&&v<=14)texture++}
  }
 }
 // Reject plain screenshots, diagrams, color photos, alpha and random noise.
 if(paper/N<.85||ink/N<.001||ink/N>.15||texture/(pairs||1)<.4)return
 const protectedPixels=new Uint8Array(N)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x])for(let yy=Math.max(0,y-2);yy<Math.min(h,y+3);yy++)for(let xx=Math.max(0,x-2);xx<Math.min(w,x+3);xx++)protectedPixels[yy*w+xx]=1
 const altered=new Uint8ClampedArray(d)
 let changed=0,absolute=0,squared=0
 for(let pos=0;pos<N;pos++){
  if(protectedPixels[pos])continue
  const i=4*pos,shift=Math.round(d[i+1]/4)*4-d[i+1]
  if(!shift||d[i]+shift>255||d[i+2]+shift>255||d[i+1]+shift>255)continue
  altered[i]=d[i]+shift;altered[i+1]=d[i+1]+shift;altered[i+2]=d[i+2]+shift;changed++;absolute+=Math.abs(shift);squared+=shift*shift
 }
 if(absolute/N>1.2||squared/N>255*255/10**4.5)return
 return changed?{width:w,height:h,data:altered}:undefined
}
