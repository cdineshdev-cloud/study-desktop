/** Cooperative, cancellable work on deck ID lists. No DOM, no global store reads here. */
const pause=()=>new Promise<void>(done=>setTimeout(done,0))
type Ranked={id:string,rank:number}
export type Stop=()=>boolean
export async function collectDeckIds(ids:readonly string[],accept:(id:string)=>boolean,stopped:Stop,rank?:(id:string)=>number){
 const out:string[]=[],runs:Ranked[][]=[],chunk:Ranked[]=[]
 let start=performance.now(),processed=0
 const sorted=()=>{if(chunk.length){runs.push(chunk.splice(0).sort((a,b)=>a.rank-b.rank||a.id.localeCompare(b.id)))}}
 for(const id of ids){
  if(stopped())return null
  if(accept(id)){if(rank){chunk.push({id,rank:rank(id)});if(chunk.length>=512)sorted()}else out.push(id)}
  if(++processed%128===0&&performance.now()-start>=5){await pause();start=performance.now()}
 }
 if(!rank)return out
 sorted()
 let work=runs
 while(work.length>1){
  const next:Ranked[][]=[]
  for(let r=0;r<work.length;r+=2){
   const a=work[r],b=work[r+1];if(!b){next.push(a);continue}
   const merged:Ranked[]=[];let i=0,j=0
   while(i<a.length||j<b.length){
    if(stopped())return null
    if(j>=b.length||(i<a.length&&(a[i].rank<b[j].rank||(a[i].rank===b[j].rank&&a[i].id.localeCompare(b[j].id)<=0))))merged.push(a[i++]);else merged.push(b[j++])
    if(++processed%128===0&&performance.now()-start>=5){await pause();start=performance.now()}
   }
   next.push(merged)
  }
  work=next
 }
 for(const record of work[0]||[]){if(stopped())return null;out.push(record.id);if(++processed%128===0&&performance.now()-start>=5){await pause();start=performance.now()}}
 return out
}
export function resolveDeckIndex(pool:readonly string[],wanted:string,previous:number){
 if(!pool.length)return 0
 if(pool[previous]===wanted)return previous
 const i=pool.indexOf(wanted)
 return i>=0?i:Math.max(0,Math.min(previous,pool.length-1))
}
