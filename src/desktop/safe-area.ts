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
export const overlayBounds=()=>safeViewport(currentSafeInsets(),Math.min(window.innerWidth,window.visualViewport?.width??window.innerWidth),Math.min(window.innerHeight,window.visualViewport?.height??window.innerHeight))

/** The requested point is in viewport coordinates. CSS clamps it relative
 * to the safe origin using percentage translation (100% is the overlay's
 * own measured border-box). This stays valid immediately when safe insets,
 * viewport dimensions or intrinsic menu sizes change, BEFORE JS receives
 * resize. No animated geometry or stale pixel max-size is involved. */
const safeLeft='calc(var(--safe-left, 0px) + 8px)',safeTop='calc(var(--safe-top, 0px) + 8px)'
const safeWidth='calc(100vw - 16px - var(--safe-left, 0px) - var(--safe-right, 0px))'
const safeHeight='calc(100dvh - 16px - var(--safe-top, 0px) - var(--safe-bottom, 0px))'
const livePosition='translate(clamp(0px, calc(var(--overlay-request-x, 0px) - var(--safe-left, 0px) - 8px), calc(100vw - 16px - var(--safe-left, 0px) - var(--safe-right, 0px) - 100%)), clamp(0px, calc(var(--overlay-request-y, 0px) - var(--safe-top, 0px) - 8px), calc(100dvh - 16px - var(--safe-top, 0px) - var(--safe-bottom, 0px) - 100%)))'
export const initialOverlayStyle={left:safeLeft,top:safeTop,maxWidth:safeWidth,maxHeight:safeHeight,transform:livePosition,transformBox:'border-box',transition:'none',animation:'none',visibility:'hidden'} as const
export function placeFixedOverlay(element:HTMLElement,desired:(rect:{width:number;height:number},bounds:ReturnType<typeof safeViewport>)=>{x:number;y:number}){
 element.style.visibility='hidden';delete element.dataset.overlayPositioned
 const bounds=overlayBounds()
 // Apply live constraints before measuring; translation leaves width/height
 // unchanged. Keep authored request, not a frozen clamped pixel rectangle.
 Object.assign(element.style,initialOverlayStyle)
 const r=element.getBoundingClientRect(),rect={width:r.width||element.offsetWidth,height:r.height||element.offsetHeight}
 const requested=desired(rect,bounds)
 element.style.setProperty('--overlay-request-x',(Number.isFinite(requested.x)?requested.x:bounds.left)+'px')
 element.style.setProperty('--overlay-request-y',(Number.isFinite(requested.y)?requested.y:bounds.top)+'px')
 element.dataset.overlayPositioned='true';element.style.visibility='visible'
}
