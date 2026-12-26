import {get,trashed,unsaved,title,type Entry} from '../../storage/store'
import {displayFileName,getCollectionDraftActionsSnapshot} from '../../desktop/collection-routing'
import {beginOperationProgress} from '../../shared/operation-progress'
import {snapshotCollectionExportRows,exportReadingCollectionArticle} from '../../shared/collection-export'
import {prepareNoteExport} from '../notes/note-export'
import {captureReadingNoteTheme,applyReadingNoteTheme,type ReadingNoteTheme} from '../notes/note-export-theme'
import {diagramPalette} from './diagram-theme'
import {renderForExport} from './flowchart-collection-export'
import {rasterizeDiagramPng,diagramBlobDataUrl} from './mermaid-export'

/** Saved flowchart visual export. Real diagram pixels are prepared independently
 * of the open preview; include exact committed Mermaid source beneath each
 * diagram only in standalone Flowchart exports. No generated dates or races. */
export async function prepareFlowchart(row:Entry,theme:ReadingNoteTheme,signal:AbortSignal,check:()=>void,format:'pdf'|'png',diagramCount:number){
 check();const titleText=title(row);let diagram
 try{diagram=await renderForExport(row.answer??'',signal,diagramPalette(theme))}catch(e){signal.throwIfAborted();throw Error('Diagram unavailable: '+titleText+'. '+(e instanceof Error?e.message:String(e))+' Nothing was downloaded.')}
 check();let source:string,diagramBytes:number
 if(format==='pdf'){source='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(diagram.svg);diagramBytes=new TextEncoder().encode(diagram.svg).length}
 else{
  // The themed article has 704 CSS px of useful width. Render the actual
  // SVG at 3x for short exports, rather than scaling a 2x bitmap afterward.
  // Avoid increasing the existing decoded-image burden on long collections.
  const targetWidth=Math.max(1408,Math.min(2112,Math.floor(Math.sqrt(24_000_000/Math.max(1,diagramCount)*diagram.width/diagram.height))))
  const blob=await rasterizeDiagramPng(diagram,()=>{try{check();return true}catch{return false}},theme.paper,targetWidth);check();if(!blob)throw Error('Diagram export cancelled or changed.');source=await diagramBlobDataUrl(blob);diagramBytes=blob.size}
 const prepared=await prepareNoteExport({...row,label:row.label?.trim()||'Flowchart'},[],signal,theme);check();if(prepared.nonVisual)throw Error('A saved flowchart attachment or linked diagram is unavailable. Nothing was downloaded.')
 const section=prepared.article.querySelector('section');if(!section)throw Error('Flowchart export content is unavailable.')
 if(row.trick?.trim()){const p=document.createElement('p');p.textContent=row.trick;section.prepend(p)}
 const figure=document.createElement('figure'),img=document.createElement('img');img.alt=titleText+' diagram';img.dataset.exportSource=source;check();img.style.cssText='display:block;width:100%;height:auto;max-width:100%;object-fit:contain';figure.className='flow-export-diagram';figure.append(img);section.prepend(figure)
 // A standalone Flowchart is an authored diagram plus its source, not a
 // preview-only attachment. Never interpolate source as HTML or run the code
 // a second time. The linked Notes preview uses a different export path.
 const sourcePanel=document.createElement('section'),sourceHeading=document.createElement('h2'),sourceBlock=document.createElement('pre'),sourceCode=document.createElement('code');sourcePanel.className='flow-export-code'
 sourceHeading.textContent='Mermaid source'
 sourceCode.textContent=row.answer??'';sourceBlock.append(sourceCode);sourcePanel.append(sourceHeading,sourceBlock);figure.after(sourcePanel)
 const wrapper=document.createElement('section');wrapper.className='note-export-entry flow-export-card';wrapper.append(...Array.from(prepared.article.children));return {wrapper,bytes:diagramBytes+prepared.imageBytes,images:prepared.images+1,wide:diagram.width/diagram.height>=2.2&&(row.answer?.length??0)<=700&&(row.html?.length??0)<=300&&!row.trick?.trim()}
}
function individual(ownerId:string,row:Entry){const owner=get(ownerId);if(!owner||owner.type!=='flowcharts'||trashed(ownerId)||get(row.id)!==row||row.parentId!==ownerId||row.type!=='flowchart'||trashed(row.id))throw Error('This saved flowchart changed or is unavailable.');return {owner,name:title(row),rows:[{...row}],valid:()=>get(ownerId)===owner&&get(row.id)===row&&!trashed(row.id)&&!trashed(ownerId)&&!unsaved()&&!getCollectionDraftActionsSnapshot().some(x=>x.ownerId===ownerId)}}
export async function exportFlowchartVisual(ownerId:string,format:'pdf'|'png',row?:Entry,signal=new AbortController().signal){
 const selected=row?individual(ownerId,row):undefined,snap=selected?null:snapshotCollectionExportRows(ownerId),owner=selected?.owner??snap!.owner,rows=selected?.rows??snap!.rows,name=selected?.name??displayFileName(owner),valid=selected?.valid??snap!.stillCurrent
 const check=()=>{signal.throwIfAborted();if(!valid())throw Error('Save or cancel changes before exporting the saved flowchart. Nothing was downloaded.')}
 check();if(owner.type!=='flowcharts'||!rows.length)throw Error('This file has no saved flowcharts to export.');if(rows.length>150)throw Error('Too many diagrams for a single visual export. Split the file.')
 const progress=beginOperationProgress('export','Preparing diagram preview',name),theme=captureReadingNoteTheme(),article=applyReadingNoteTheme(document.createElement('article'),theme);article.classList.add('flowchart-export');let bytes=0,allWide=true
 try{for(const saved of rows){check();const prepared=await prepareFlowchart(saved,theme,signal,check,format,rows.length);allWide&&=prepared.wide;bytes+=prepared.bytes;if(bytes>48*1024*1024)throw Error('Too many diagram image bytes. Split the flowchart file; nothing was downloaded.');article.append(prepared.wrapper)}
  check();if(format==='pdf'&&allWide)article.dataset.exportLandscape='true';await exportReadingCollectionArticle(article,name,format,signal,valid)
 }catch(e){if(e instanceof Error&&/Notes file|note pages|Print \/ Save as PDF/i.test(e.message))throw Error('The complete diagram preview could not be exported safely. Split large diagrams or retry. Nothing was downloaded.');throw e}finally{progress.end()}
}
