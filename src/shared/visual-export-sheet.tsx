import React,{useState} from 'react'
import {Printer} from 'lucide-react'
import {B} from './common'
type Format='pdf'|'png'|'html'
/** A compact format picker separates a direct local download from native Print. */
export function VisualExportSheet({scope,details,canPrint=false,close,start}:{scope:string;details?:string;canPrint?:boolean;close:()=>void;start:(format:Format|'print')=>void}){
 const [format,setFormat]=useState<Format>('pdf')
 return <div className="notes-export-sheet">
  <p className="notes-export-hint">{scope}</p>
  <label className="notes-export-field"><span>Format</span><select aria-label="Export format" value={format} onChange={e=>setFormat(e.currentTarget.value as Format)}><option value="pdf">PDF</option><option value="png">PNG</option><option value="html">HTML</option></select></label>
  <p className="notes-export-hint">{format==='pdf'?'Selectable text and clickable links.':format==='png'?'Crisp image; very long exports use numbered sheets.':'Offline, read-only document.'}</p>
  {details&&<p className="notes-export-hint">{details}</p>}
  <div className="notes-export-footer">{canPrint&&<B label="Print" cls="notes-export-print" on={()=>{close();start('print')}}><Printer size={16} aria-hidden="true"/> Print…</B>}<div className="notes-export-actions"><B label="Cancel" on={close}>Cancel</B><B label="Save export" cls="primary" on={()=>{close();start(format)}}>Export</B></div></div>
 </div>
}
