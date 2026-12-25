/** Terms full-file export: no dependence on visible cards, search, pagination,
 * flashcard toggle or flip state. Shared exporter owns committed snapshot,
 * safe local asset resolution and format pagination. */
import {type Entry,title,get} from '../../storage/store'
import type {CollectionExportRow} from '../../shared/collection-export'

export type TermExportRow=CollectionExportRow&{termCategory?:true}
export async function buildTermExportRow(row:Entry,{signal}:{signal:AbortSignal}):Promise<TermExportRow>{
 signal.throwIfAborted()
 if(row.type!=='card')throw Error('The Terms file contains an incompatible item.')
 // The title is the actual Text value; never duplicate it or expose
 // generated dates/file metadata in the visual card. Preserve authored
 // Extra exactly, including all dictionary labels and Tamil content.
 const name=title(row),savedTopic=(row.label?.trim()||get(row.parentId)?.name?.trim()||'').replace(/\.terms$/i,'').trim()
 const group=savedTopic&&savedTopic.toLocaleLowerCase()!==name.trim().toLocaleLowerCase()?savedTopic:undefined
 return {id:row.id,title:name,...(group?{group,termCategory:true as const}:{}),fields:[{label:'Meaning',value:row.answer??''},{label:'Memory Trick',value:row.trick??''}],richHtml:row.html??''}
}
