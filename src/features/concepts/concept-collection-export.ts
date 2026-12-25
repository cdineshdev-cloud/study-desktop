import {title,type Entry} from '../../storage/store'
import type {CollectionExportRow} from '../../shared/collection-export'
export type ConceptExportContent={topic:string;memory:string;explanation:string}

/** Full committed concept, independent of current flashcard view or search. */
export async function buildConceptExportRow(row:Entry,{signal}:{signal:AbortSignal}):Promise<CollectionExportRow>{
 signal.throwIfAborted()
 if(row.type!=='concept')throw Error('Expected a saved concept.')
 return {id:row.id,title:title(row),concept:{topic:row.label??'',memory:row.trick??'',explanation:row.answer??''},richHtml:row.html??''}
}

/** Authored values only; create text nodes rather than interpolating HTML. */
export function appendConceptExportDetails(parent:HTMLElement,content:ConceptExportContent){
 for(const [value,style] of [[content.topic,'concept-export-topic'],[content.memory,'concept-export-memory'],[content.explanation,'concept-export-explanation']]){
  if(!value.trim())continue
  const p=document.createElement('p');p.className=style;p.textContent=value
  if(style==='concept-export-topic')p.setAttribute('data-pdf-keep-next','')
  if(style==='concept-export-memory')p.setAttribute('data-pdf-keep-together','')
  parent.append(p)
 }
}
export const CONCEPT_EXPORT_STYLE=`
article.concept-export>.collection-export-row>h1{font-size:18pt;line-height:1.2;margin:0 0 8px;color:inherit;letter-spacing:-.015em}
article.concept-export>.collection-export-row{padding-bottom:20px;margin-bottom:24px;border-color:var(--note-line,#d6dde4)}
article.concept-export>.collection-export-row:last-child{padding-bottom:0;margin-bottom:0;border-bottom:0}
article.concept-export .concept-export-topic{display:table;max-width:100%;font-size:10pt;line-height:1.4;padding:4px 10px;margin:0 0 12px;border-radius:12px;background:var(--note-soft,#eef2f6);color:var(--note-ink,#20232a);border:1px solid var(--note-line,#d5dce3);white-space:pre-wrap;overflow-wrap:anywhere;break-after:avoid}
article.concept-export .concept-export-memory{border:1px solid var(--note-line,#d5dce3);border-inline-start:4px solid var(--note-accent,#587c9e);border-radius:6px;background:var(--note-soft,#f5f6f8);color:inherit;padding:12px 15px;margin:0 0 16px;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid}
article.concept-export .concept-export-explanation{margin:0 0 12px;white-space:pre-wrap}
article.concept-export>.collection-export-heading{margin-bottom:23px}
article.concept-export>h1{margin-bottom:13px}
@media print{
 article.concept-export>.collection-export-row{break-inside:avoid-page;page-break-inside:avoid;box-decoration-break:clone}
 article.concept-export>.collection-export-row>h1,article.concept-export .concept-export-topic{break-after:avoid-page;page-break-after:avoid}
}
`
