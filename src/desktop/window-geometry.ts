import type {Position} from '../storage/store'
export const resizeEdges=['n','ne','e','se','s','sw','w','nw'] as const
export type ResizeEdge=typeof resizeEdges[number]
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))
function bounds(width:number,height:number){const w=Math.max(1,width),h=Math.max(1,height);return {w,h,minW:Math.min(320,w),minH:Math.min(250,h)}}
// Fit displayed geometry, never mutate the saved rectangle merely because the
// browser viewport temporarily shrinks or rotates.
export function fitPosition(p:Position,width:number,height:number):Position{
 const b=bounds(width,height),w=clamp(p.w,b.minW,b.w),h=clamp(p.h,b.minH,b.h)
 return {...p,w,h,x:clamp(p.x,0,b.w-w),y:clamp(p.y,0,b.h-h)}
}
export function transformPosition(original:Position,edge:ResizeEdge|'move',dx:number,dy:number,width:number,height:number):Position{
 const p=fitPosition(original,width,height),b=bounds(width,height)
 if(edge==='move')return {...p,x:clamp(p.x+dx,0,b.w-p.w),y:clamp(p.y+dy,0,b.h-p.h)}
 let left=p.x,right=p.x+p.w,top=p.y,bottom=p.y+p.h
 if(edge.includes('w'))left=clamp(left+dx,0,right-b.minW)
 if(edge.includes('e'))right=clamp(right+dx,left+b.minW,b.w)
 if(edge.includes('n'))top=clamp(top+dy,0,bottom-b.minH)
 if(edge.includes('s'))bottom=clamp(bottom+dy,top+b.minH,b.h)
 return {...p,x:left,y:top,w:right-left,h:bottom-top}
}
export type SnapTarget='left'|'right'|'max'
export function floatingPosition(p:Position):Position{const {snap:_,...rest}=p;return {...rest,max:false}}
export function displayPosition(p:Position,width:number,height:number):Position{
 const w=Math.max(1,width),h=Math.max(1,height)
 if(p.max)return {...p,x:0,y:0,w,h}
 if(p.snap){const half=Math.floor(w/2);return {...p,x:p.snap==='left'?0:half,y:0,w:p.snap==='left'?Math.max(1,half):Math.max(1,w-half),h}}
 return fitPosition(p,width,height)
}
export function snapTarget(x:number,y:number,width:number,height:number):SnapTarget|undefined{
 if(y<=16)return 'max'
 if(x<=16)return 'left'
 if(x>=width-16)return 'right'
}
export function snappedPosition(p:Position,target:SnapTarget):Position{
 const base=floatingPosition(p);return target==='max'?{...base,max:true}:{...base,snap:target}
}
