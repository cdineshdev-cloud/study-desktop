/** Scoped, original rendered document style. No change to linked Note
 * flowchart previews or to the interactive Flowchart editor. */
export const FLOWCHART_VISUAL_EXPORT_STYLE=`
article.note-export-themed.flowchart-export{padding:28px;font-size:11pt;line-height:1.52}
article.note-export-themed.flowchart-export>.flow-export-card{display:flow-root;background:var(--note-soft);border:1px solid var(--note-line);border-radius:20px;padding:22px;margin:0 0 18px;overflow-wrap:anywhere}
article.note-export-themed.flowchart-export>.flow-export-card:last-child{border:1px solid var(--note-line);padding:22px;margin:0}
article.flowchart-export .flow-export-card>h1,article.note-export-themed.flowchart-export>h1{margin:0 0 8px;font-size:23pt;line-height:1.2;letter-spacing:-.025em}
article.flowchart-export .flow-export-card>.note-export-topic{margin:0 0 12px}
article.flowchart-export .flow-export-diagram{margin:0 0 14px;padding:13px;background:var(--note-paper);border:1px solid var(--note-line);border-radius:14px;break-inside:avoid}
article.flowchart-export .flow-export-diagram img{display:block;width:100%;max-width:100%;height:auto;object-fit:contain}
article.flowchart-export .flow-export-code{background:#111927;color:#ecf3ff;border:1px solid #37465d;border-radius:14px;padding:14px 16px;margin:0 0 12px;overflow-wrap:anywhere}
article.flowchart-export .flow-export-code h2{color:#ecf3ff;font-size:11pt;margin:0 0 9px;line-height:1.3;letter-spacing:.01em}
article.note-export-themed.flowchart-export .flow-export-code pre{background:transparent;color:#ecf3ff;border:0;padding:0;margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:10pt;line-height:1.5}
article.note-export-themed.flowchart-export .flow-export-code pre code{background:none;color:inherit;padding:0}
article.flowchart-export .flow-export-card>.note-export-body>:last-child{margin-bottom:0}
`
