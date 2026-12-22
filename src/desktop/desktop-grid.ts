/** Bounded, sparse, deterministic manual desktop slot layout. Legacy entries
 * without usable slots are placed in the first vacant cell. */
export const DESKTOP_SLOT_LIMIT=288
type SlotEntry={id:string;slot?:number}
export function desktopSlotPlan(entries:readonly SlotEntry[],limit=DESKTOP_SLOT_LIMIT){
 const plan=new Map<string,number>(),used=new Set<number>()
 for(const entry of entries){const s=entry.slot;if(s!==undefined&&Number.isInteger(s)&&s>=0&&s<limit&&!used.has(s)){plan.set(entry.id,s);used.add(s)}}
 let slot=0
 for(const entry of entries)if(!plan.has(entry.id)){
  while(used.has(slot)&&slot<limit)slot++
  if(slot>=limit)break
  plan.set(entry.id,slot);used.add(slot)
 }
 return plan
}
export function movedDesktopSlots(entries:readonly SlotEntry[],id:string,destination:number,limit=DESKTOP_SLOT_LIMIT){
 const plan=desktopSlotPlan(entries,limit),from=plan.get(id)
 if(from===undefined||!Number.isInteger(destination)||destination<0||destination>=limit||from===destination)return null
 const occupied=[...plan].find(([,slot])=>slot===destination)?.[0]
 plan.set(id,destination);if(occupied)plan.set(occupied,from)
 return plan
}
export function desktopGridShape(el:HTMLElement){
 const css=getComputedStyle(el),rect=el.getBoundingClientRect(),length=(s:string)=>Number.parseFloat(s)||0
 const widths=css.gridTemplateColumns.split(/\s+/).map(Number.parseFloat).filter(n=>Number.isFinite(n)&&n>0)
 const row=Number.parseFloat(css.gridTemplateRows)||Number.parseFloat(css.gridAutoRows)
 const gapX=length(css.columnGap),gapY=length(css.rowGap),total=widths.reduce((s,n)=>s+n,0)+Math.max(0,widths.length-1)*gapX
 if(!widths.length||!Number.isFinite(row)||row<=0)return null
 const left=rect.right-length(css.paddingRight)-total,top=rect.top+length(css.paddingTop)
 return {widths,row,gapX,gapY,left,top,rect}
}
export function desktopSlotAt(shape:NonNullable<ReturnType<typeof desktopGridShape>>,x:number,y:number,limit=DESKTOP_SLOT_LIMIT){
 const {widths,row,gapX,gapY,left,top,rect}=shape
 if(x<rect.left||x>=rect.right||y<top||y>=rect.bottom)return null
 let col=0,edge=left
 while(col<widths.length-1&&x>=edge+widths[col]+gapX/2){edge+=widths[col]+gapX;col++}
 const r=Math.max(0,Math.floor((y-top+gapY/2)/(row+gapY))),slot=r*widths.length+col
 return slot<limit?slot:null
}
