/** Responsive HTML reader equivalent of the same detached Terms card. Saved
 * theme colors come from the same pure palette as PDF/PNG; reader Light,
 * Sepia, Dark and System remain independently switchable. */
import type {ReadingNoteTheme} from '../notes/note-export-theme'
import {termExportPalette} from './term-export-palette'
type SavedTheme=ReadingNoteTheme&{name:string}
function vars(appearance:ReturnType<typeof termExportPalette>){
 const {canvas,card,detail,memory,memoryLabel,pill,code,label}=appearance
 return '--term-html-canvas:'+canvas+';--term-html-card:'+card.backgroundColor+';--term-html-ink:'+card.color+';--term-html-line:'+card.borderColor+';--term-html-panel:'+detail.backgroundColor+';--term-html-panel-border:'+detail.borderColor+';--term-html-panel-ink:'+detail.color+';--term-html-label:'+label+';--term-html-memory:'+memory.backgroundColor+';--term-html-memory-ink:'+memory.color+';--term-html-memory-label:'+memoryLabel+';--term-html-memory-border:'+memory.borderColor+';--term-html-memory-left:'+memory.borderLeftColor+';--term-html-pill:'+pill.backgroundColor+';--term-html-pill-ink:'+pill.color+';--term-html-code:'+code.backgroundColor+';--term-html-code-ink:'+code.color
}
const light={paper:'#ffffff',ink:'#17243a',muted:'#59677a',soft:'#e9eff6',line:'#c4ceda',accent:'#1463cd',link:'#1458a9'}
const dark={paper:'#202b3c',ink:'#f1f5fa',muted:'#b5c1d0',soft:'#303f54',line:'#435166',accent:'#a1caff',link:'#adceff'}
const sepia={paper:'#fff8e8',ink:'#382b20',muted:'#6d5b49',soft:'#f2e5cf',line:'#d8c7b1',accent:'#8a5326',link:'#1458a9'}
export function termHtmlSavedPaletteCss(theme:SavedTheme|undefined){
 if(!theme)return ''
 const keys=['paper','ink','muted','soft','line','accent','link'] as const
 for(const key of keys)if(!/^#[0-9a-f]{6}$/i.test(theme[key]))throw Error('Invalid saved Terms palette.')
 return ':root[data-theme=saved]{'+vars(termExportPalette(theme,theme.name))+'}'
}
export const TERM_HTML_VISUAL_STYLE=`
:root{ ${vars(termExportPalette(light,'Light'))} }
:root[data-theme=sepia]{ ${vars(termExportPalette(sepia,'Sepia'))} }
:root[data-theme=dark]{ ${vars(termExportPalette(dark,'Dark'))} }
@media(prefers-color-scheme:dark){:root[data-theme=system]{ ${vars(termExportPalette(dark,'Dark'))} }}
.reader-cards[data-view=terms]{grid-template-columns:minmax(0,1fr);max-width:980px;margin:auto}
.read-card[data-kind=terms][data-wide=true]{background:var(--term-html-card);color:var(--term-html-ink);border:1px solid var(--term-html-line);border-radius:24px;padding:clamp(16px,4vw,36px);box-shadow:none}
.read-card[data-kind=terms][data-wide=true] .read-heading{margin:0 0 7px}
.read-card[data-kind=terms][data-wide=true] .term-export-card{padding:0;margin:0;color:var(--term-html-ink)}
.read-card[data-kind=terms] .term-export-head{margin:0 0 18px}
.read-card[data-kind=terms] .term-export-pill{display:inline-block;max-width:100%;margin:0 0 10px;padding:5px 12px;font-size:.82em;line-height:1.4;font-weight:700;border-radius:999px;background:var(--term-html-pill);color:var(--term-html-pill-ink)}
.read-card[data-kind=terms] .term-export-head h3{font-size:1.95em;line-height:1.22;font-weight:750;margin:0;color:var(--term-html-ink)}
.read-card[data-kind=terms] .term-export-subtitle{font-size:1.12em;margin:7px 0 0;color:var(--muted)}
.read-card[data-kind=terms] .term-export-subtitle .term-study-group{border:0;padding:0;margin:0;background:transparent}
.read-card[data-kind=terms] .term-export-field,.read-card[data-kind=terms] .term-export-extra-block{margin:0 0 12px;padding:13px 15px;border:1px solid var(--term-html-panel-border);border-radius:15px;background:var(--term-html-panel);color:var(--term-html-panel-ink)}
.read-card[data-kind=terms] .term-export-meaning-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;margin:0 0 12px}
.read-card[data-kind=terms] .term-export-meaning-pair>.term-export-field,.read-card[data-kind=terms] .term-export-meaning-pair>.term-export-extra-block{margin:0}
.read-card[data-kind=terms] .term-export-memory{padding:15px 17px;border:1px solid var(--term-html-memory-border);border-inline-start:4px solid var(--term-html-memory-left);background:var(--term-html-memory);color:var(--term-html-memory-ink)}
.read-card[data-kind=terms] .term-export-label{font-size:.84em;font-weight:700;line-height:1.35;color:var(--term-html-label);margin:0 0 6px}
.read-card[data-kind=terms] .term-export-memory .term-export-label{color:var(--term-html-memory-label)}
.read-card[data-kind=terms] .term-export-explanation .term-study-group>p:first-child>strong:first-child{display:block;margin:0 0 6px;font-size:.84em;color:var(--term-html-label)}
.read-card[data-kind=terms] .term-export-extra-block>.term-study-group{border:0;padding:0;margin:0;background:transparent;color:inherit}
.read-card[data-kind=terms] .term-export-formula,.read-card[data-kind=terms] pre,.read-card[data-kind=terms] :not(pre)>code{background:var(--term-html-code);color:var(--term-html-code-ink);border-color:var(--term-html-code)}
.read-card[data-kind=terms] .term-export-formula{font-family:"Study Desktop Tamil","Study Export Math","Study Export Symbols",ui-monospace,monospace}
.read-card[data-kind=terms] pre code{background:transparent;color:inherit}
.read-card[data-kind=terms] .term-export-formula-pair{display:flex;align-items:center;justify-content:space-between;gap:14px}
.read-card[data-kind=terms] .term-export-formula-pair>.term-study-group{min-width:0}
.read-card[data-kind=terms] .term-export-formula-pair>.term-export-unit{text-align:end;font-weight:650}
.read-card[data-kind=terms] .term-export-formula-pair pre{padding:0;border:0;margin:0;background:transparent}
.read-card[data-kind=terms] .term-export-card>:last-child{margin-bottom:0}
@media(max-width:639px){.read-card[data-kind=terms] .term-export-meaning-pair{grid-template-columns:minmax(0,1fr);gap:10px}.read-card[data-kind=terms] .term-export-formula-pair{flex-wrap:wrap}.read-card[data-kind=terms] .term-export-formula-pair>.term-export-unit{text-align:start}.read-card[data-kind=terms] .term-export-head h3{font-size:1.65em}}
@media print{.read-card[data-kind=terms][data-wide=true]{padding:18px 22px;border:1px solid var(--term-html-line);border-radius:16px;margin:0 0 18px;break-inside:auto}}
`
