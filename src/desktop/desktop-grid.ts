/** Bounded, sparse, deterministic manual desktop slot layout. Legacy entries
 * without usable slots are placed in the first vacant cell. */
export const DESKTOP_SLOT_LIMIT=288
export type DesktopStep='ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown'
export function adjacentDesktopSlot(origin:number,columns:number,key:DesktopStep,limit=DESKTOP_SLOT_LIMIT):number|null{
 if(!Number.isSafeInteger(origin)||origin<0||origin>=limit||!Number.isSafeInteger(columns)||columns<1)return null
 const col=origin%columns
 if((key==='ArrowLeft'&&col===0)||(key==='ArrowRight'&&col===columns-1))return null
 const next=origin+(key==='ArrowLeft'?-1:key==='ArrowRight'?1:key==='ArrowUp'?-columns:columns)
 return next>=0&&next<limit?next:null
}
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
 const padL=length(css.paddingLeft),padR=length(css.paddingRight),innerW=Math.max(0,rect.width-padL-padR)
 const justify=(css.justifyContent||'').trim()
 const left=justify.includes('center')?rect.left+padL+Math.max(0,(innerW-total)/2):(justify.includes('end')||justify.includes('right'))?rect.right-padR-total:rect.left+padL
 const top=rect.top+length(css.paddingTop)
 return {widths,row,gapX,gapY,left,right:rect.right-padR,top,rect}
}
export function desktopSlotAt(shape:NonNullable<ReturnType<typeof desktopGridShape>>,x:number,y:number,limit=DESKTOP_SLOT_LIMIT){
 const {widths,row,gapX,gapY,left,right,top,rect}=shape
 if(x<left||x>=right||y<top||y>=rect.bottom)return null
 let col=0,edge=left
 while(col<widths.length-1&&x>=edge+widths[col]+gapX/2){edge+=widths[col]+gapX;col++}
 const r=Math.max(0,Math.floor((y-top+gapY/2)/(row+gapY))),slot=r*widths.length+col
 return slot<limit?slot:null
}

/** One compatibility click may follow a pointer gesture even after release.
 * Unlike a time-window blockade, a new pointerdown always permits a new tap,
 * keyboard/assistive activation (detail=0) never consumes the token, and a
 * trailing click can be ignored at most once. */
export function createTrailingClickGate(){
 let until:number|null=null
 return {
  reset(){until=null},
  arm(now:number){until=now+1000},
  consume(detail:number,now:number){
   if(detail===0)return false
   const suppress=until!==null&&now<=until;until=null;return suppress
  }
 }
}
type GridKey='ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown'|'Home'|'End'
/** Sparse grids navigate actual occupied cells, not the number of items in
 * the first row. Pick nearest directional cell by squared cell distance,
 * then cross-axis alignment and finally slot index for stable ties. */
export function sparseDesktopTarget(slots:ReadonlyMap<string,number>,id:string,columns:number,key:GridKey){
 const origin=slots.get(id);if(origin===undefined||!Number.isSafeInteger(columns)||columns<1)return id
 const row=Math.floor(origin/columns),col=origin%columns
 if(key==='Home'||key==='End'){let best=id,bestSlot=origin;for(const [candidate,slot] of slots)if(key==='Home'?slot<bestSlot:slot>bestSlot){best=candidate;bestSlot=slot}return best}
 const vertical=key==='ArrowUp'||key==='ArrowDown',sign=key==='ArrowUp'||key==='ArrowLeft'?-1:1
 let best=id,bestScore=Infinity,bestCross=Infinity,bestSlot=Infinity
 for(const [candidate,slot] of slots){
  if(candidate===id)continue
  const dr=Math.floor(slot/columns)-row,dc=slot%columns-col,forward=(vertical?dr:dc)*sign,cross=Math.abs(vertical?dc:dr)
  if(forward<=0)continue
  const score=forward*forward+cross*cross
  if(score<bestScore||score===bestScore&&(cross<bestCross||cross===bestCross&&slot<bestSlot)){best=candidate;bestScore=score;bestCross=cross;bestSlot=slot}
 }
 return best
}
