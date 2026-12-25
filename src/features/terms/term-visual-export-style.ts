/** Reference-inspired, Terms-only visual layout. Theme palette is resolved
 * into trusted sRGB inline colors before mounting the isolated export article. */
export const TERM_VISUAL_EXPORT_STYLE=`
article.note-export-themed.term-export{padding:32px 40px;font-size:11pt;line-height:1.52}
article.note-export-themed.term-export>.term-export-card{
 display:flow-root;min-width:0;padding:30px 32px;margin:0 0 24px;border:1px solid var(--note-line);border-radius:24px;
 overflow:hidden;overflow-wrap:anywhere
}
article.note-export-themed.term-export>.term-export-card:last-child{margin-bottom:0;border-width:1px;border-style:solid;padding:30px 32px}
.term-export-head{padding:0;margin:0 0 17px;border-radius:0;min-width:0}
.term-export-pill{display:inline-block;max-width:100%;margin:0 0 11px;padding:5px 12px;font-size:10pt;line-height:1.4;font-weight:700;border-radius:999px;overflow-wrap:anywhere}
article.note-export-themed.term-export .term-export-head h3{font-size:24pt;line-height:1.22;font-weight:750;margin:0;color:inherit;letter-spacing:-.025em}
.term-export-subtitle{font-size:13pt;line-height:1.5;margin:6px 0 0;color:var(--note-muted);min-width:0}
.term-export-subtitle .term-study-group>:first-child{margin-top:0}
.term-export-subtitle .term-study-group>:last-child{margin-bottom:0}
.term-export-field,.term-export-extra-block{margin:0 0 12px;padding:13px 15px;border:1px solid var(--note-line);border-radius:15px;min-width:0;overflow-wrap:anywhere}
.term-export-meaning-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:stretch;margin:0 0 12px}
.term-export-meaning-pair>.term-export-field,.term-export-meaning-pair>.term-export-extra-block{margin:0}
.term-export-memory{border-inline-start-width:4px;padding:15px 17px}
.term-export-label{display:block;font-size:10pt;font-weight:700;line-height:1.35;margin-bottom:6px;letter-spacing:.015em}
.term-export-extra-label{margin:0 0 6px}
.term-export-field p{margin:0;white-space:pre-wrap;font-size:11pt;line-height:1.55}
.term-export-extra-block .term-study-group>:first-child{margin-top:0}
.term-export-extra-block .term-study-group>:last-child{margin-bottom:0}
.term-export-meaning-pair .term-study-group{min-width:0}
.term-export-explanation .term-study-group>p:first-child>strong:first-child{display:block;margin:0 0 6px;font-size:10pt;font-weight:700;color:var(--note-muted)}
.term-export-card>:last-child{margin-bottom:0}
.term-export-card figure{break-inside:avoid}
article.note-export-themed.term-export .term-export-card pre{background:var(--term-code-bg);color:var(--term-code-ink);border-color:var(--term-code-bg);border-radius:10px}
article.note-export-themed.term-export .term-export-card pre code{background:transparent;color:inherit}
article.note-export-themed.term-export .term-export-card :not(pre)>code{background:var(--term-code-bg);color:var(--term-code-ink)}
article.note-export-themed.term-export .term-export-formula{color:var(--term-code-ink);font-family:"Study Desktop Tamil","Study Export Math","Study Export Symbols",ui-monospace,monospace}
article.note-export-themed.term-export .term-export-formula :is(h1,h2,h3,h4,h5,h6){color:inherit}
.term-export-formula-pair{display:flex;align-items:center;justify-content:space-between;gap:14px}
.term-export-formula-pair>.term-study-group{min-width:0;overflow-wrap:anywhere}
.term-export-formula-pair>.term-export-unit{flex:0 1 auto;text-align:end;font-weight:650}
article.note-export-themed.term-export .term-export-formula-pair pre{padding:0;border:0;margin:0;background:transparent}
@media print{
 article.note-export-themed.term-export{padding:12px 16px}
 .term-export-card{break-inside:avoid-page;page-break-inside:avoid;box-decoration-break:clone}
 .term-export-head,.term-export-extra-label{break-after:avoid-page;page-break-after:avoid}
 .term-export-field,.term-export-extra-block,.term-export-meaning-pair{break-inside:avoid-page;page-break-inside:avoid}
}
`
