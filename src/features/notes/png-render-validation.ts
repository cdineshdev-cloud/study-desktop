/** A browser can add small privacy-preserving noise to canvas readback.
 * Validate a deliberately painted marker over many pixels, never require a
 * single exact RGBA value. Empty/incorrect/transparent markers still fail. */
export const PNG_MARKER_SIZE=8
const markerColor=[17,137,211] as const
export function visiblePngMarker(data:Uint8ClampedArray){
 if(data.length!==PNG_MARKER_SIZE*PNG_MARKER_SIZE*4)return false
 let matching=0
 for(let i=0;i<data.length;i+=4){
  if(data[i+3]>=240&&markerColor.every((value,channel)=>Math.abs(data[i+channel]-value)<=12))matching++
 }
 return matching>=PNG_MARKER_SIZE*PNG_MARKER_SIZE*.75
}
/** Additional anti-blank check in the heading area, separate from the marker.
 * Ignore small white-background perturbations and near-transparent pixels. */
export function visiblePngInk(data:Uint8ClampedArray){
 let ink=0
 for(let i=0;i+3<data.length;i+=4){
  if(data[i+3]>=224&&Math.min(data[i],data[i+1],data[i+2])<175&&Math.max(data[i],data[i+1],data[i+2])<225&&++ink>=12)return true
 }
 return false
}

/** Preserve actual foreground detail as well as the average opaque pixels.
 * Sparse diagram strokes must not disappear behind a matching paper colour.
 * Compare nearby samples to tolerate a one-pixel resampling displacement. */
export function preservesVisualImagePixels(source:Uint8ClampedArray,rendered:Uint8ClampedArray,width:number,height:number){
 if(source.length!==width*height*4||rendered.length!==source.length||width<1||height<1)return false
 const distance=(a:ArrayLike<number>,ai:number,b:ArrayLike<number>,bi:number)=>Math.max(Math.abs(a[ai]-b[bi]),Math.abs(a[ai+1]-b[bi+1]),Math.abs(a[ai+2]-b[bi+2]))
 // Quantized mode identifies a dominant *opaque* paper-like background.
 const histogram=new Map<number,{count:number;rgb:[number,number,number]}>()
 let opaque=0,matches=0,sum=0
 for(let i=0;i<source.length;i+=4)if(source[i+3]>=240){
  const delta=distance(source,i,rendered,i);opaque++;sum+=delta;if(delta<=45&&rendered[i+3]>=224)matches++
  const key=(source[i]>>4)*256+(source[i+1]>>4)*16+(source[i+2]>>4),old=histogram.get(key)
  if(old){old.count++;old.rgb[0]+=source[i];old.rgb[1]+=source[i+1];old.rgb[2]+=source[i+2]}
  else histogram.set(key,{count:1,rgb:[source[i],source[i+1],source[i+2]]})
 }
 if(opaque&&(matches/opaque<.70||sum/opaque>32))return false
 const mode=[...histogram.values()].reduce<{count:number;rgb:[number,number,number]}|undefined>((a,b)=>!a||b.count>a.count?b:a,undefined)
 if(!mode||mode.count<opaque*.6)return true
 const background=mode.rgb.map(value=>value/mode.count)
 let foreground=0,foregroundMatches=0,backgroundMatches=0,backgroundCount=0
 for(let i=0;i<source.length;i+=4)if(source[i+3]>=240){
  const contrast=distance(source,i,background,0)
  if(contrast<=6){backgroundCount++;if(rendered[i+3]>=224&&distance(source,i,rendered,i)<=8)backgroundMatches++;continue}
  if(contrast<12)continue
  foreground++;const tolerance=Math.max(6,Math.min(30,contrast*.45)),pixel=i/4,x=pixel%width,y=Math.floor(pixel/width)
  let found=false
  for(let dy=-1;dy<=1&&!found;dy++)for(let dx=-1;dx<=1&&!found;dx++){
   if(x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue
   const j=((y+dy)*width+x+dx)*4
   if(rendered[j+3]>=224&&distance(source,i,rendered,j)<=tolerance)found=true
  }
  if(found)foregroundMatches++
 }
 // If a meaningful sparse detail exists, both it and its background must be
 // visible; an empty crop or a uniform fill cannot satisfy the detail gate.
 return foreground<3||foregroundMatches/foreground>=.6&&(!backgroundCount||backgroundMatches/backgroundCount>=.7)
}
