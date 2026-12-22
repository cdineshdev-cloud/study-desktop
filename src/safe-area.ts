/** Fixed overlays live in the viewport, not the padded mobile window. Resolve
 * the same CSS safe-area insets used by the window/Dock before clamping them. */
export type Insets={top:number;right:number;bottom:number;left:number}
const sides=['top','right','bottom','left'] as const
const px=(value:string)=>{const v=value.trim();return /^\d+(?:\.\d+)?px$/.test(v)?Math.max(0,Number.parseFloat(v)):v==='0'?0:undefined}
export function currentSafeInsets():Insets{
 const root=getComputedStyle(document.documentElement),values=sides.map(side=>px(root.getPropertyValue('--safe-'+side)))
 // Browsers normally resolve env() on the root custom property; fall back to
 // computed physical padding for engines that retain an unresolved token.
 if(values.some(v=>v===undefined)){
  const probe=document.createElement('div');probe.style.cssText='position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)';document.body.append(probe)
  try{const computed=getComputedStyle(probe);for(let i=0;i<sides.length;i++)values[i]??=px(computed.getPropertyValue('padding-'+sides[i]))??0}finally{probe.remove()}
 }
 return {top:values[0]??0,right:values[1]??0,bottom:values[2]??0,left:values[3]??0}
}
export function safeViewport(insets:Insets,width:number,height:number,gap=8){
 const left=Math.min(width,Math.max(0,insets.left+gap)),top=Math.min(height,Math.max(0,insets.top+gap))
 return {left,top,right:Math.max(left,width-insets.right-gap),bottom:Math.max(top,height-insets.bottom-gap)}
}
export function clampOverlay(x:number,y:number,width:number,height:number,bounds:ReturnType<typeof safeViewport>){
 return {x:Math.max(bounds.left,Math.min(x,bounds.right-width)),y:Math.max(bounds.top,Math.min(y,bounds.bottom-height))}
}
export const overlayBounds=()=>safeViewport(currentSafeInsets(),window.innerWidth,window.innerHeight)
