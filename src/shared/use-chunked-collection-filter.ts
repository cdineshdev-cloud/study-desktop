import {useEffect,useState} from 'react'
import {norm,type Entry} from '../storage/store'
const EMPTY:Entry[]=[]
/** Preserve caller order, hide stale results while the next filter runs. */
export function useChunkedCollectionFilter(all:Entry[],query:string,matcher:(row:Entry,q:string)=>boolean){
 const q=norm(query),[result,setResult]=useState<{all:Entry[];q:string;rows:Entry[];matcher:typeof matcher}|null>(null)
 useEffect(()=>{
  if(!q){setResult(null);return}
  let stopped=false,i=0,timer=0;const rows:Entry[]=[]
  const step=()=>{if(stopped)return;const end=performance.now()+6,limit=Math.min(all.length,i+128)
   if(i<limit){do{const row=all[i++];if(matcher(row,q))rows.push(row)}while(i<limit&&performance.now()<end)}
   if(i>=all.length){if(!stopped)setResult({all,q,rows,matcher})}else timer=window.setTimeout(step,0)
  }
  timer=window.setTimeout(step,75);return()=>{stopped=true;clearTimeout(timer)}
 },[q,all,matcher])
 const searching=!!q&&!(result?.all===all&&result.q===q&&result.matcher===matcher)
 return {filtered:q?(searching?EMPTY:result!.rows):all,searching}
}
