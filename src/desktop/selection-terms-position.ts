/** Position the transient action without stealing active editor controls. */
export type ActionRect={left:number;top:number;right:number;bottom:number}
export const actionWidth=140,actionHeight=44
export function selectionActionPosition(selection:ActionRect,viewport:ActionRect,obstacles:ActionRect[],contextPoint?:{x:number;y:number}){
 const {left:L,top:T,right:R,bottom:B}=viewport
 if(R-L<actionWidth||B-T<actionHeight)return null
 const clamp=(x:number,y:number)=>({left:Math.max(L,Math.min(R-actionWidth,x)),top:Math.max(T,Math.min(B-actionHeight,y))})
 const available=(p:{left:number;top:number})=>obstacles.every(r=>p.left+actionWidth<=r.left-4||p.left>=r.right+4||p.top+actionHeight<=r.top-4||p.top>=r.bottom+4)
 const center=(selection.left+selection.right-actionWidth)/2
 const middle=(selection.top+selection.bottom-actionHeight)/2
 // Preserve explicit menu positioning; automatic placement is allowed to
 // move below or alongside the selection instead of covering formatting.
 if(contextPoint)return clamp(contextPoint.x-actionWidth/2,contextPoint.y)
 const candidates=[
  [center,selection.top-actionHeight-4],
  [center,selection.bottom+4],
  [selection.right+4,middle],
  [selection.left-actionWidth-4,middle],
  ...obstacles.flatMap(r=>[[center,r.bottom+4],[center,r.top-actionHeight-4],[r.right+4,middle],[r.left-actionWidth-4,middle]]),
 ]
 for(const [x,y] of candidates){const p=clamp(x,y);if(available(p))return p}
 // If the screen is too crowded, do not obstruct editing. The explicit
 // keyboard/right-click command remains available.
 return null
}
