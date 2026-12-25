/** Isolated export equivalent of the interactive card. Safe inline paint
 * captured from the current theme is supplied by the detached builder. */
export const TERM_VISUAL_EXPORT_STYLE=`
article.note-export-themed.term-export{padding:12px;font-size:11pt;line-height:1.45}
article.note-export-themed.term-export>.term-export-card{
 display:flow-root;min-width:0;padding:0;margin:0 0 12px;border:1px solid var(--note-line);border-radius:10px;
 overflow:hidden;overflow-wrap:anywhere
}
article.note-export-themed.term-export>.term-export-card:last-child{margin-bottom:0;border-width:1px;border-style:solid;padding:0}
.term-export-head{padding:8px 10px;margin:0;border-radius:9px 9px 0 0}
article.note-export-themed.term-export .term-export-head h3{font-size:14pt;line-height:1.35;font-weight:700;margin:0;color:inherit}
.term-export-field,.term-export-extra-block{margin:7px 10px;padding:7px 8px;border:1px solid var(--note-line);border-radius:8px;min-width:0;overflow-wrap:anywhere}
.term-export-memory{border-inline-start:3px solid var(--note-accent)}
.term-export-label{display:block;font-size:10pt;font-weight:650;line-height:1.2;margin-bottom:3px}
.term-export-extra-label{margin:7px 10px 0}
.term-export-field p{margin:0;white-space:pre-wrap;font-size:11pt;line-height:1.45}
.term-export-extra-block .term-study-group>:first-child{margin-top:0}
.term-export-extra-block .term-study-group>:last-child{margin-bottom:0}
.term-export-card figure{break-inside:avoid}
@media print{
 article.note-export-themed.term-export{padding:0}
 /* Keep a short study card intact; the browser may fragment genuinely long
    cards at authored blocks rather than orphaning a short final field. */
 .term-export-card{break-inside:avoid-page;page-break-inside:avoid;box-decoration-break:clone}
 .term-export-head,.term-export-extra-label{break-after:avoid-page;page-break-after:avoid}
 .term-export-field,.term-export-extra-block{break-inside:avoid-page;page-break-inside:avoid}
}
`
