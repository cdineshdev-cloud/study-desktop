/** Derived, session-only search text. Never writes to a record or backup.
 * Keep the historical literal projection as a compatibility lane, and add
 * a reading-text lane: inline marks are transparent, block breaks are spaces.
 * The worker uses the same functions but declares undecodable entity/markup
 * rows uncovered, so the durable browser decoder remains authoritative. */
import {collectionFilename} from './entry-model'
// Session protocol only: mixed cached worker generations must fail closed.
export const SEARCH_PROJECTION_VERSION=2
type SearchFields={name:string;type:string;label?:string;answer?:string;trick?:string;html?:string}
export type SearchProjections={legacy:string;visible?:string|null}
const inlineTags=/^(?:a|b|i|strong|em|u|s|strike|span|mark|code|label|small|sub|sup|wbr)$/i
const legacyNorm=(s:string)=>s.normalize().trim().toLowerCase()
const visibleNorm=(s:string)=>s.replace(/\s+/gu,' ').trim().toLowerCase().normalize()
/** One forward scan. Quoted attribute values may legally contain >; ignore
 * them rather than indexing the attributes. Unexpected/truncated markup
 * declines the extra projection, retaining the old compatibility lane. */
function visibleHtml(html:string):string|null{
 let from=0,start=html.indexOf('<'),parts:string[]=[]
 if(start<0)return html
 while(start>=0){
  parts.push(html.slice(from,start))
  if(html.startsWith('<!--',start)){
   const end=html.indexOf('-->',start+4);if(end<0)return null;from=end+3
  }else{
   let nameStart=start+1;if(html[nameStart]==='/')nameStart++
   if(!/^[a-z]$/i.test(html[nameStart]??''))return null
   let endName=nameStart+1;while(endName<html.length&&/[\w:-]/.test(html[endName]))endName++
   if(endName<html.length&&!/[\s/>]/.test(html[endName]))return null
   const name=html.slice(nameStart,endName)
   let quote='',end=endName
   for(;end<html.length;end++){
    const c=html[end]
    if(quote){if(c===quote)quote=''}
    else if(c==='"'||c==="'")quote=c
    else if(c==='>')break
    else if(c==='<')return null
   }
   if(end===html.length)return null
   if(!inlineTags.test(name))parts.push(' ')
   from=end+1
  }
  start=html.indexOf('<',from)
 }
 parts.push(html.slice(from));return parts.join('')
}
export function visibleSearchQuery(query:string):string|undefined{
 // Preserve exact raw control-character semantics of existing API callers.
 return /[\r\n\0]/.test(query)?undefined:visibleNorm(query)
}
export function projectSearchTexts(row:SearchFields,decode:(text:string)=>string):SearchProjections
export function projectSearchTexts(row:SearchFields):SearchProjections|null
export function projectSearchTexts(row:SearchFields,decode?:(text:string)=>string):SearchProjections|null{
 const html=row.html??'',legacyRaw=html.replace(/<[^>]*>/g,' '),visibleRaw=visibleHtml(html)
 if(!decode&&(/[&<\0]/.test(legacyRaw)||visibleRaw===null||/[&<\0]/.test(visibleRaw)))return null
 // Browser textarea decoding historically canonicalizes HTML CR/LF. The
 // worker treats these as spaces; raw CR/LF queries always fall back.
 const decoded=decode??((text:string)=>text.replace(/[\r\n]+/g,' '))
 const prefix=[row.name,collectionFilename(row.name,row.type),row.type==='folder'?undefined:row.label,row.answer,row.trick].join(' ')+' '
 const legacy=legacyNorm(prefix+decoded(legacyRaw))
 if(visibleRaw===null)return {legacy,visible:null}
 const visible=visibleRaw===legacyRaw?visibleNorm(legacy):visibleNorm(prefix+decoded(visibleRaw))
 return visible===legacy?{legacy}:{legacy,visible}
}
export const searchProjectionSize=(text:SearchProjections)=>text.legacy.length+(text.visible?.length??0)
export function searchProjectionIncludes(text:SearchProjections,query:string,visibleQuery=visibleSearchQuery(query)){
 return text.legacy.includes(query)||(text.visible!==null&&visibleQuery!==undefined&&(text.visible??text.legacy).includes(visibleQuery))
}
