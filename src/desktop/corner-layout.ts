/** Original compact quarter-circle geometry. Coordinates are measured from
 * the bottom corner and mirrored by CSS; only actual windows use this arc. */
export const RECENT_ARC_LIMIT=4
const angles:ReadonlyArray<readonly number[]>=[[],[45],[25,65],[15,45,75],[12,34,56,78]]
export function recentArc(count:number){
 const n=Math.max(0,Math.min(RECENT_ARC_LIMIT,Math.floor(count)))
 return angles[n].map(angle=>{
  const radians=angle*Math.PI/180
  return {x:Math.round(79*Math.cos(radians)*100)/100,y:Math.round(79*Math.sin(radians)*100)/100}
 })
}
export const CORNER_UTILITIES=[{x:37,y:16},{x:16,y:37}] as const
