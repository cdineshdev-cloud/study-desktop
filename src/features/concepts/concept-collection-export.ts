import {title,type Entry} from '../../storage/store'
import type {CollectionExportRow} from '../../shared/collection-export'

/** Full committed concept, independent of current flashcard view or search. */
export async function buildConceptExportRow(row:Entry,{signal}:{signal:AbortSignal}):Promise<CollectionExportRow>{
 signal.throwIfAborted()
 if(row.type!=='concept')throw Error('Expected a saved concept.')
 return {id:row.id,title:title(row),fields:[{label:'Topic',value:row.label||'No topic'},{label:'Memory Trick',value:row.trick||''},...(row.answer?[{label:'Explanation',value:row.answer}]:[])],richHtml:row.html??''}
}
