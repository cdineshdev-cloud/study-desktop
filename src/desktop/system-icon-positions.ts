const STORAGE_KEY='study-desktop-system-icon-positions-v1'
export type SystemIconPos={x:number;y:number}
export type SystemIconPosMap=Record<string,SystemIconPos>

export function loadSystemIconPositions():SystemIconPosMap{
 try{
  const raw=window.localStorage.getItem(STORAGE_KEY)
  if(!raw)return {}
  const parsed=JSON.parse(raw)
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return {}
  const out:SystemIconPosMap={}
  for(const [k,v] of Object.entries(parsed)){
   if(typeof k==='string'&&v&&typeof v==='object'&&typeof (v as SystemIconPos).x==='number'&&Number.isFinite((v as SystemIconPos).x)&&typeof (v as SystemIconPos).y==='number'&&Number.isFinite((v as SystemIconPos).y)){
    out[k]={x:(v as SystemIconPos).x,y:(v as SystemIconPos).y}
   }
  }
  return out
 }catch{return {}}
}

export function saveSystemIconPositions(map:SystemIconPosMap){
 try{
  if(!Object.keys(map).length)window.localStorage.removeItem(STORAGE_KEY)
  else window.localStorage.setItem(STORAGE_KEY,JSON.stringify(map))
 }catch{/* ignore private storage errors */}
}

export function clampSystemIconPos(pos:SystemIconPos,width=72,height=74):SystemIconPos{
 const maxX=Math.max(8,(typeof window!=='undefined'?window.innerWidth:1280)-width-8)
 const maxY=Math.max(8,(typeof window!=='undefined'?window.innerHeight:720)-height-8)
 return {x:Math.round(Math.min(maxX,Math.max(8,pos.x))),y:Math.round(Math.min(maxY,Math.max(8,pos.y)))}
}
