/**
 * Scan a bounded slice of one folder's already-loaded records. A fixed
 * 128-record cap created many unnecessary nested timers for cheap entries;
 * permit larger slices but never intentionally exceed the existing 6ms budget.
 * A single expensive predicate remains indivisible.
 */
const maxRecords=2048
const budgetMs=6
export function scanFinderChunk<T>(source:readonly T[],offset:number,matches:T[],accept:(entry:T)=>boolean,clock:()=>number=()=>performance.now()){
 const end=clock()+budgetMs,stop=Math.min(offset+maxRecords,source.length)
 while(offset<stop){
  const entry=source[offset++]
  if(accept(entry))matches.push(entry)
  if(clock()>=end)break
 }
 return offset
}
