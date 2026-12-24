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
