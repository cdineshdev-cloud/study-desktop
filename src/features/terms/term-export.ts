/** Terms full-file export: no dependence on visible cards, search, pagination,
 * flashcard toggle or flip state. Shared exporter owns committed snapshot,
 * safe local asset resolution and format pagination. */
import {type Entry,title} from '../../storage/store'
import type {CollectionExportRow} from '../../shared/collection-export'

export async function buildTermExportRow(row:Entry,{signal}:{signal:AbortSignal}):Promise<CollectionExportRow>{
 signal.throwIfAborted()
 if(row.type!=='card')throw Error('The Terms file contains an incompatible item.')
 // The title is the actual Text value; never duplicate it or expose
 // generated dates/file metadata in the visual card. Preserve authored
 // Extra exactly, including all dictionary labels and Tamil content.
 return {id:row.id,title:title(row),fields:[{label:'Meaning',value:row.answer??''},{label:'Memory Trick',value:row.trick??''}],richHtml:row.html??''}
}
