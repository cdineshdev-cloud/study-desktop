/** Terms full-file export: no dependence on visible cards, search, pagination,
 * flashcard toggle or flip state. Shared exporter owns committed snapshot,
 * safe local asset resolution and format pagination. */
import {type Entry,title} from '../../storage/store'
import type {CollectionExportRow} from '../../shared/collection-export'

export async function buildTermExportRow(row:Entry,{signal}:{signal:AbortSignal}):Promise<CollectionExportRow>{
 signal.throwIfAborted()
 if(row.type!=='card')throw Error('The Terms file contains an incompatible item.')
 const date=new Date(row.updated)
 const group=Number.isFinite(date.getTime())?date.toLocaleDateString(undefined,{dateStyle:'medium'}):'Unknown date'
 return {id:row.id,title:title(row),group,fields:[{label:'Date',value:group},{label:'Text',value:row.name},{label:'Meaning',value:row.answer??''},{label:'Memory Trick',value:row.trick??''}],richHtml:row.html??''}
}
