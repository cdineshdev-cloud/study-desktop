/** Original responsive offline reader style. No remote fonts, assets or app shell. */
export const WORKSPACE_HTML_STYLE=`
*{box-sizing:border-box}
:root{color-scheme:light;--page:#f7f8fa;--paper:#fff;--ink:#1d1d1f;--muted:#6e6e73;--line:#e2e5ea;--soft:#eef0f4;--accent:#0071e3;--link:#0066cc;--shadow:0 1px 2px rgba(15,23,42,.04),0 12px 28px -10px rgba(15,23,42,.08);--text-size:16px}
:root[data-theme=sepia]{color-scheme:light;--page:#f8f3e8;--paper:#fffdf8;--ink:#2c241b;--muted:#756554;--line:#e2d6c3;--soft:#efe7d8;--accent:#9a5b13;--link:#8a4f0e;--shadow:0 6px 22px rgba(84,59,40,.07)}
:root[data-theme=dark]{color-scheme:dark;--page:#161617;--paper:#202022;--ink:#f5f5f7;--muted:#9a9aa0;--line:#38383c;--soft:#2a2a2d;--accent:#f4d365;--link:#7ec8ff;--shadow:0 8px 26px rgba(0,0,0,.2)}
@media(prefers-color-scheme:dark){:root[data-theme=system]{color-scheme:dark;--page:#161617;--paper:#202022;--ink:#f5f5f7;--muted:#9a9aa0;--line:#38383c;--soft:#2a2a2d;--accent:#f4d365;--link:#7ec8ff;--shadow:0 8px 26px rgba(0,0,0,.2)}}
html{scroll-padding-top:9rem;scroll-behavior:auto;background:var(--page);color:var(--ink)}
body{margin:0;background:var(--page);font:400 var(--text-size)/1.64 "Study Desktop Tamil","Study Export Math","Study Export Symbols",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}
button,input,select{font:inherit;color:inherit}button,select{cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
button{border:1px solid var(--line);background:var(--paper);border-radius:12px;min-height:44px;padding:8px 11px;font-weight:650}
button:hover{background:var(--soft)}[hidden]{display:none!important}.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.reader-header{background:var(--paper);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:10;padding:max(10px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) 10px max(14px,env(safe-area-inset-left));box-shadow:var(--shadow)}
.reader-max{max-width:1180px;margin:auto}.reader-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:9px}.reader-title{min-width:0;flex:1}.reader-title h1{font-size:clamp(18px,2.3vw,25px);font-weight:750;letter-spacing:-.025em;line-height:1.25;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.reader-title p{font-size:11px;color:var(--muted);margin:2px 0 0;line-height:1.25}.reader-controls{display:flex;align-items:center;gap:5px;flex-shrink:0}.reader-controls button{font-size:13px;padding:7px 9px;min-width:44px}.reader-controls select{max-width:105px;min-height:44px;padding:5px 7px;border:1px solid var(--line);border-radius:11px;background:var(--paper);font-size:13px}.reader-controls svg{display:block;width:20px;height:20px;margin:auto}
.reader-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;padding:4px;background:var(--soft);border-radius:15px;margin-bottom:8px}.reader-tab{border:0;min-width:0;min-height:44px;display:flex;align-items:center;justify-content:center;gap:7px;background:transparent;padding:7px 5px;color:var(--muted);box-shadow:none;font-size:14px;font-weight:650;white-space:nowrap}.reader-tab svg{width:21px;height:21px;flex:none;stroke:currentColor}.reader-tab[aria-selected=true]{background:var(--paper);color:var(--accent);box-shadow:var(--shadow)}.tab-count{font-size:10px;line-height:18px;min-width:18px;text-align:center;background:var(--soft);border-radius:99px;padding:0 4px;color:var(--muted)}
.reader-search{position:relative;display:flex;align-items:center;width:100%;border:1px solid var(--line);background:var(--page);border-radius:999px;min-height:46px;padding:0 14px;gap:10px}.reader-search:focus-within{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent)}.reader-search svg{height:20px;width:20px;flex:none;color:var(--muted)}.reader-search input{width:100%;min-width:0;min-height:44px;background:transparent;border:0;outline:0!important;padding:9px 0;font-size:14px;box-shadow:none}.reader-search input::placeholder{color:var(--muted)}.reader-search button{border:0;background:transparent;min-width:44px;min-height:44px;padding:0;color:var(--muted)}
.reader-tools{display:flex;align-items:center;gap:10px;margin-top:8px;flex-wrap:wrap}.reader-filter{min-width:0;display:flex;gap:7px;align-items:center;flex:1}.reader-filter label{font-size:12px;color:var(--muted);white-space:nowrap}.reader-filter select{border:1px solid var(--line);border-radius:10px;background:var(--paper);padding:7px 9px;min-width:0;max-width:100%;flex:1;min-height:44px;font-size:13px}.reading-state{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:12px;white-space:nowrap}.reading-state progress{width:72px;height:5px;accent-color:var(--accent)}
.reader-main{max-width:1180px;margin:0 auto;padding:16px max(16px,env(safe-area-inset-right)) max(36px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}.reader-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px;align-items:start}.reader-cards[data-view=notes],.reader-cards[data-view=flowcharts]{grid-template-columns:minmax(0,1fr);max-width:980px;margin:0 auto}.read-card{min-width:0;overflow:hidden;border:1px solid var(--line);border-radius:17px;background:var(--paper);box-shadow:var(--shadow);padding:18px clamp(13px,2.3vw,24px);overflow-wrap:anywhere;scroll-margin-top:13rem}.read-card[data-kind=sticky]{border-top:5px solid var(--sticky,var(--accent))}.read-card[data-kind=sticky][data-color]{background:var(--sticky);color:#302e20;--ink:#302e20;--muted:#655847;--line:#b6a98f;--soft:rgba(255,255,255,.38);--link:#1258b3}.read-card[data-color=yellow]{--sticky:#fff3aa}.read-card[data-color=pink]{--sticky:#ffd6e5}.read-card[data-color=mint]{--sticky:#d0f0d5}.read-card[data-color=blue]{--sticky:#d5e9ff}.read-card[data-color=lavender]{--sticky:#eadcff}.read-card[data-color=peach]{--sticky:#ffe0c2}.read-card[data-color=coral]{--sticky:#ffd1c8}.read-card[data-color=rose]{--sticky:#f5c5d7}.read-card[data-color=lilac]{--sticky:#e5c9f5}.read-card[data-color=periwinkle]{--sticky:#ccd5fa}.read-card[data-color=sky]{--sticky:#cceff9}.read-card[data-color=aqua]{--sticky:#c3eae7}.read-card[data-color=sage]{--sticky:#dfe7c4}.read-card[data-color=lime]{--sticky:#edf4bc}.read-card[data-color=cream]{--sticky:#f9e9d4}
.read-heading{margin:0 0 14px}.read-heading h2{font-size:1.36em;line-height:1.28;letter-spacing:-.018em;font-weight:750;margin:0 0 7px;color:var(--ink)}.read-topic{display:inline-block;border:1px solid var(--line);border-radius:999px;background:var(--soft);padding:3px 10px;color:var(--muted);font-size:.79em;font-weight:650;margin:0 0 4px}.read-breadcrumb{font-size:.72em;color:var(--muted);line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;margin-bottom:5px}.read-breadcrumb summary{list-style:none;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:24px}.read-breadcrumb summary::-webkit-details-marker{display:none}.read-breadcrumb ol{padding:5px 0 0 15px;margin:0;list-style:none;white-space:normal;max-height:220px;overflow:auto;font-size:1.05em}.read-breadcrumb li{margin:2px 0}.read-breadcrumb li::before{content:'› ';color:var(--accent)}
.read-content{min-width:0}.read-content>:first-child,.read-content article>:first-child{margin-top:0}.read-content>:last-child,.read-content article>:last-child{margin-bottom:0}.read-content h1,.read-content h2,.read-content h3,.read-content h4,.read-content h5,.read-content h6{font-weight:720;line-height:1.35;letter-spacing:-.012em;margin:1.1em 0 .4em;color:inherit}.read-content h1{font-size:1.32em}.read-content h2{font-size:1.25em}.read-content h3{font-size:1.12em}.read-content p{margin:.4em 0 .7em;white-space:pre-wrap}.read-content ul,.read-content ol{padding-inline-start:1.4em;margin:.35em 0 .8em}.read-content li{margin:.2em 0}.read-content li>p{margin:.12em 0}.read-content [data-task-list]{list-style:none;padding-inline-start:0}.read-content [data-task-list]>li{display:flex;gap:7px;align-items:baseline}.read-content [data-task-list]>li>div{flex:1;min-width:0}.read-content [data-task-list]>li>label{flex:none}.read-check{font-family:"Study Export Symbols",system-ui,sans-serif;margin-right:6px}.read-content blockquote{margin:.7em 0;padding:.45em .9em;border-inline-start:3px solid var(--accent);background:var(--soft);border-radius:0 8px 8px 0}.read-content hr{border:0;border-top:1px solid var(--line);margin:1.15em 0}.read-content a{color:var(--link);text-decoration:underline;text-underline-offset:2px}.read-content a:hover{text-decoration-thickness:2px}.read-content pre{overflow:auto;max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4;background:var(--soft);border:1px solid var(--line);padding:12px;border-radius:9px;font:400 .86em/1.6 "Study Desktop Tamil","Study Export Math","Study Export Symbols",ui-monospace,monospace}.read-content code{font:inherit;font-family:"Study Desktop Tamil","Study Export Math","Study Export Symbols",ui-monospace,monospace;background:var(--soft);border-radius:4px;padding:.07em .22em}.read-content pre code{padding:0;background:none}.read-content table{display:block;overflow-x:auto;max-width:100%;width:max-content;border-collapse:collapse;font-size:.94em;margin:.8em 0 1em}.read-content th,.read-content td{border:1px solid var(--line);padding:7px 9px;white-space:pre-wrap;text-align:start;vertical-align:top;min-width:3.5em}.read-content th{background:var(--soft);font-weight:650}.read-content figure{margin:1em 0;text-align:center;max-width:100%}.read-content img{display:inline-block;max-width:100%;height:auto!important;vertical-align:top;border-radius:5px}.read-content figcaption{font-size:.78em;color:var(--muted);margin:.4em 0 0}.read-content .term-export-field,.read-content .term-export-memory,.read-content .term-export-extra-block,.read-content .term-study-group,.read-content .concept-export-memory,.read-content .linked-paper{border:1px solid var(--line);border-radius:11px;padding:10px 12px;margin:.55em 0;background:var(--paper)}.read-content .term-export-memory,.read-content .concept-export-memory,.read-content .linked-paper{border-inline-start:3px solid var(--accent);background:var(--soft)}.read-content .term-export-label{font-size:.8em;font-weight:700;color:var(--muted);display:block}.read-content .term-study-group>:first-child,.read-content .term-export-field>:first-child,.read-content .linked-paper>:first-child{margin-top:0}.read-content .term-study-group>:last-child,.read-content .term-export-field>:last-child,.read-content .linked-paper>:last-child{margin-bottom:0}.read-content .term-export-extra-block>.term-study-group{border:0;padding:0;background:transparent;margin:0}.read-content .unavailable-media,.read-content .file-label{display:block;background:var(--soft);border:1px solid var(--line);padding:8px 10px;border-radius:8px;color:var(--muted)}
.empty-view{border:1px dashed var(--line);border-radius:16px;background:var(--paper);padding:24px;text-align:center;color:var(--muted);max-width:640px;margin:24px auto}.library-map{font-size:13px;color:var(--muted);max-width:980px;margin:16px auto 0;border:1px solid var(--line);background:var(--paper);border-radius:13px;padding:10px 13px}.library-map summary{cursor:pointer;font-weight:650;min-height:28px;color:var(--ink)}.library-map ul{list-style:none;margin:7px 0;padding:0;max-height:270px;overflow:auto}.library-map li{border-top:1px solid var(--line);padding:6px 3px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.library-map strong{color:var(--ink)}.library-map a{color:var(--link);text-decoration:underline}.library-map .shortcuts{white-space:normal;color:var(--muted);font-size:12px;margin-left:8px}
@media(max-width:639px){.reader-header{padding:max(7px,env(safe-area-inset-top)) 10px 8px}.reader-heading{gap:5px;margin-bottom:7px}.reader-title h1{font-size:17px;white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}.reader-title p{display:none}.reader-controls{gap:3px}.reader-controls button{min-width:44px;padding:5px 7px;font-size:12px}.reader-controls select{max-width:76px;font-size:12px;padding:5px 2px}.reader-tab{min-height:44px}.tab-label,.tab-count{display:none}.reader-tabs{gap:3px;margin-bottom:7px}.reader-tab svg{width:23px;height:23px}.reader-tools{gap:7px;margin-top:6px}.reader-filter{flex:1;min-width:0}.reader-filter label{display:none}.reader-filter select{min-height:44px;font-size:12px;padding:5px}.reading-state{font-size:11px}.reading-state progress{width:40px}.reader-main{padding:11px 10px 26px}.reader-cards{grid-template-columns:minmax(0,1fr);gap:11px}.read-card{padding:13px}.read-heading h2{font-size:1.25em}.reader-search{padding-left:12px}.read-breadcrumb summary{min-height:44px;display:flex;align-items:center}}
@media(max-height:440px) and (orientation:landscape){.reader-header{position:static}.read-card{scroll-margin-top:12px}}
@media print{html,body{background:#fff!important;color:#182434!important;--paper:#fff;--page:#fff;--ink:#182434;--muted:#53606d;--line:#d7dee5;--soft:#f1f4f6;--accent:#1767ce;--link:#1258b3;--shadow:none;font-size:11pt}.reader-header,.library-map,.empty-view{display:none!important}.reader-main{padding:0;margin:0;max-width:none}.reader-cards{display:block!important;max-width:none!important}.read-card{box-shadow:none;border:0;border-radius:0;padding:0 0 12pt;margin:0 0 16pt;border-bottom:1px solid var(--line);break-inside:auto}.read-heading,h1,h2,h3,h4{break-after:avoid}.read-content table{display:table;width:100%}.read-content tr,.read-content figure{break-inside:avoid}.read-content img{max-height:230mm;object-fit:contain}.read-content a{text-decoration:underline}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}@page{margin:14mm}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}

/* Editorial reader shell, grounded in the supplied standalone design.
   Keep all content read-only, with five real learning tabs, local controls
   and a bounded file-filter pill rail (select fallback for large libraries). */
:root{--on-accent:#fff}
:root[data-theme=dark]{--on-accent:#16212d}
@media(prefers-color-scheme:dark){:root[data-theme=system]{--on-accent:#16212d}}
html,body{max-width:100%;overflow-x:hidden}
body{line-height:1.7;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.reader-header{padding:0;background:var(--soft);border:0;box-shadow:none;backdrop-filter:blur(14px)}
.reader-max{max-width:none;width:100%;padding:max(11px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) 11px max(20px,env(safe-area-inset-left))}
.reader-heading{margin:0;gap:10px;flex-wrap:wrap}
.reader-title{display:flex;align-items:center;gap:8px;flex:1 1 210px;min-width:0}
.reader-dots{display:inline-flex;gap:5px;flex-shrink:0}
.reader-dots i{width:10px;height:10px;border-radius:50%;background:#ff6158}
.reader-dots i:nth-child(2){background:#ffbf2e}.reader-dots i:nth-child(3){background:#29c940}
.reader-title h1{font-size:14.5px;font-weight:700;line-height:1.35;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.reader-badge{flex:none;background:var(--paper);border:1px solid var(--line);border-radius:999px;padding:2px 8px;font-size:10px;font-weight:700;line-height:1.5;letter-spacing:.04em;text-transform:uppercase;color:var(--accent)}
.reader-controls{display:flex;flex-wrap:wrap;gap:8px;max-width:100%;flex-shrink:1}
.reader-segment{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--line);background:var(--paper);border-radius:999px;max-width:100%}
.reader-segment button{border:0;background:transparent;min-height:30px;min-width:36px;border-radius:999px;padding:4px 9px;font-size:12px;font-weight:600;color:var(--muted);white-space:nowrap;box-shadow:none}
.reader-segment button[aria-pressed=true]{background:var(--soft);color:var(--ink)}
#reader-progress{display:block;width:100%;height:2px;border:0;border-radius:0;appearance:none;background:transparent;color:var(--accent)}
#reader-progress::-webkit-progress-bar{background:transparent}
#reader-progress::-webkit-progress-value{background:var(--accent)}
#reader-progress::-moz-progress-bar{background:var(--accent)}
.reader-main{width:100%;max-width:988px;padding:24px 24px 84px}
.reader-nav{display:flex;flex-direction:column;gap:14px;margin-bottom:24px}
.reader-tabs{padding:0;background:transparent;border-radius:0;gap:10px;margin:0;grid-template-columns:repeat(5,minmax(0,1fr))}
.reader-tab{height:46px;border:1px solid var(--line);border-radius:17px;background:var(--soft);color:var(--ink);font-size:13.5px;font-weight:650;padding:0 8px}
.reader-tab[aria-selected=true]{background:var(--accent);border-color:var(--accent);color:var(--on-accent);box-shadow:0 4px 14px -4px rgba(0,0,0,.22)}
.reader-tab[aria-selected=true] .tab-count{background:transparent;color:inherit;opacity:.88}
.tab-count{background:transparent;color:inherit;opacity:.72;font-size:11.5px}
.reader-search{background:var(--paper);box-shadow:0 1px 2px rgba(0,0,0,.03);height:46px;padding:0 16px}
.reader-search input{font-size:14.5px}
.reader-tools{margin:0;align-items:flex-start;gap:8px}
.reader-filter{width:100%;min-width:0}
#reader-file-pills{display:flex;gap:8px;flex-wrap:wrap;align-items:center;max-width:100%;min-width:0}
#reader-file-pills button{font-size:12.5px;font-weight:650;border-radius:999px;min-height:36px;padding:5px 12px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}
#reader-file-pills button[aria-pressed=true]{background:var(--soft);color:var(--ink)}
.reading-state{font-size:12px;min-height:36px}
.reader-cards{grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:18px;align-items:start}
.reader-cards[data-view=notes],.reader-cards[data-view=flowcharts]{grid-template-columns:minmax(0,1fr);max-width:940px}
.reader-file-heading{grid-column:1/-1;border-bottom:1px solid var(--line);padding:4px 0 12px;margin-top:10px;min-width:0}
.reader-file-heading h2{font-size:1.25em;font-weight:700;line-height:1.32;letter-spacing:-.015em;margin:8px 0 0;overflow-wrap:anywhere}.reader-file-path.read-breadcrumb{font-size:inherit;margin:0;white-space:normal;overflow:visible}.reader-file-path summary{white-space:normal;display:block;overflow-wrap:anywhere;min-height:28px}.reader-file-path summary h2{display:inline}.reader-file-path summary::after{content:' ▾';color:var(--accent)}.reader-file-path[open] summary::after{content:' ▴'}.reader-path-depth{font-size:.65em;font-weight:500;color:var(--muted)}.reader-file-path ol{font-size:.8em;overflow-wrap:anywhere}.reader-file-path summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:4px}@media(pointer:coarse){.reader-file-path summary{min-height:44px;padding-block:8px}}
.reader-file-count{display:block;margin-top:4px;font-size:12px;color:var(--muted)}
.read-card{border-radius:20px;padding:24px 26px;box-shadow:0 1px 2px rgba(0,0,0,.04),var(--shadow)}
.read-heading h2{font-size:1.24em;line-height:1.28;font-weight:700}
.read-breadcrumb{margin-bottom:6px}
.read-content pre{border-radius:14px;padding:14px 18px}
.read-content figure img{border-radius:10px}
@media(max-width:679px){.reader-max{padding:max(8px,env(safe-area-inset-top)) 14px 8px}.reader-heading{gap:8px}.reader-title h1{font-size:14px;white-space:nowrap;display:block}.reader-main{padding:16px 14px 64px}.reader-tabs{gap:8px;padding:0}.reader-tab{min-height:48px;height:48px;padding:0;border-radius:16px}.tab-label,.tab-count{display:none}.reader-controls{gap:6px;max-width:100%}.reader-segment button{min-height:44px;min-width:44px;padding:4px 6px}.reader-filter{flex:1 1 100%}#reader-file-pills button{min-height:44px}.reading-state{min-height:20px}.reader-cards{grid-template-columns:minmax(0,1fr);gap:16px}.read-card{border-radius:16px;padding:18px 16px}.reader-search{padding:0 14px}.reader-title h1{min-width:0}}
/* Keep the five labeled tablet tabs within their own hit regions at the
   icon-to-label breakpoint. Large real counts can wrap within a row-sized
   button rather than clipping the label or leaking across neighboring tabs. */
@media(min-width:680px) and (max-width:767px){
 .reader-tab{height:auto;min-height:46px;flex-wrap:wrap;align-content:center;gap:0 2px;padding:1px}
 .reader-tab svg{width:18px;height:18px}
 .reader-tab .tab-label,.reader-tab .tab-count{flex:none;max-width:100%;white-space:normal;overflow-wrap:anywhere}
}
/* Known default bright highlights need dark ink in every reader palette.
   Match only unstyled marks and the serializer’s exact default toolbar
   value; arbitrary authored highlight/text colors remain unchanged. */
.read-content mark:is(:not([style]),[style="color:inherit;background-color:rgb(255, 240, 144)" i],[style="color:inherit;background-color:rgb(255,240,144)" i],[style="color:inherit;background-color:#fff090" i]){color:var(--reader-default-mark-ink,#1d1d1f)!important}
.read-content a[href] mark:is(:not([style]),[style="color:inherit;background-color:rgb(255, 240, 144)" i],[style="color:inherit;background-color:rgb(255,240,144)" i],[style="color:inherit;background-color:#fff090" i]),
.read-content mark:is(:not([style]),[style="color:inherit;background-color:rgb(255, 240, 144)" i],[style="color:inherit;background-color:rgb(255,240,144)" i],[style="color:inherit;background-color:#fff090" i]) a[href]{color:var(--reader-default-mark-link,#0066cc)!important}
@media(forced-colors:active){:root{--reader-default-mark-ink:CanvasText;--reader-default-mark-link:LinkText}}
/* Tablet/convertible touch, not viewport width, determines standalone UI
   target size. Keep desktop compact and authored inline links untouched. */
@media(pointer:coarse){
 .reader-segment button,#reader-file-pills button{min-width:44px;min-height:44px}
 .library-map summary{min-height:44px;padding-block:8px}
 .library-map li{white-space:normal;overflow:visible;overflow-wrap:anywhere}
 .library-map a[data-target-file]{display:inline-flex;align-items:center;min-width:44px;min-height:44px;max-width:100%;white-space:normal;overflow-wrap:anywhere;vertical-align:middle}
}
@media print{.reader-nav,.reader-header{display:none!important}.reader-main{padding:0;max-width:none}.reader-cards{display:block!important;max-width:none!important}.read-card{box-shadow:none;border-radius:0;padding:0 0 12pt}.reader-file-heading{break-after:avoid}}
/* The standalone Notes reader echoes the editorial book/card layout while
   preserving keyboard navigation, its theme selector and offline controls. */
html[data-notes-mode] .reader-cards{display:grid;grid-template-columns:minmax(0,1fr);max-width:860px;margin-inline:auto}
html[data-notes-mode] .read-card,html[data-notes-mode] .notes-html-toc{padding:26px;border-radius:16px;border:1px solid var(--line);background:var(--paper);box-shadow:none}
html[data-notes-mode] .read-heading h2{font-size:1.6em;line-height:1.22;margin:.25em 0 .5em}
html[data-notes-mode] .notes-html-pill{display:inline-block;border-radius:999px;background:var(--soft);color:var(--ink);padding:4px 9px;font-size:.75em;font-weight:700;margin:0 0 .35em}
html[data-notes-mode] .notes-html-toc{max-width:860px;margin:0 auto 16px}
html[data-notes-mode] .notes-html-toc h2{font-size:1.6em;margin:7px 0 5px}
html[data-notes-mode] .notes-html-toc p{color:var(--muted);font-size:.86em;margin:0 0 8px}
html[data-notes-mode] .notes-html-badge{font-size:.72em;font-weight:700;border-radius:999px;background:var(--soft);color:var(--accent);padding:5px 9px}
html[data-notes-mode] .notes-html-toc ol{padding-inline-start:1.6em;margin:.5em 0 0}
html[data-notes-mode] .notes-html-toc li{padding:.3em 0;border-bottom:1px solid var(--line)}
html[data-notes-mode] .notes-html-toc li:last-child{border-bottom:0}
html[data-notes-mode] .notes-html-toc-row{display:contents}
html[data-notes-mode] .notes-html-toc-row > span{float:right;color:var(--muted);font-size:.78em;margin-inline-start:8px}
/* Book navigation links are independent controls, not authored inline links.
   Preserve numbered list and compact desktop layout; on touch give the
   title its own full 44px row area and keep the chapter badge separate. */
@media(pointer:coarse){
 html[data-notes-mode] .notes-html-toc-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px}
 html[data-notes-mode] .notes-html-toc-row > a{display:block;min-width:44px;min-height:44px;padding-block:8px;overflow-wrap:anywhere}
 html[data-notes-mode] .notes-html-toc-row > span{margin-inline-start:0}
}
html[data-notes-mode] .read-content .note-export-diagram{border:1px solid var(--line);border-radius:12px;padding:12px;background:var(--soft)}
html[data-notes-mode] .read-content .linked-paper{border-radius:13px;border-inline-start-width:1px}
html[data-notes-mode] .read-content .note-export-body>pre{background:#101b2b;color:#f5f7fb;border-color:#101b2b;border-radius:10px}
html[data-notes-mode] .read-content .note-export-body>pre code{color:inherit;background:transparent}
html[data-notes-mode] .read-content .note-export-body>h2:has(+.linked-paper){border-top:1px dashed var(--line);padding-top:12px;margin-top:16px;font-size:.82em;letter-spacing:.04em;color:var(--muted)}
html[data-notes-mode][data-theme=light] .notes-html-pill{background:#e8faf1;color:#087654}
html[data-notes-mode=book][data-theme=light] .read-card:nth-of-type(even) .notes-html-pill{background:#f5f3ff;color:#6d28d9}
html[data-notes-mode][data-theme=light] .notes-html-badge{background:#eff6ff;color:#1d4ed8}
@media(max-width:639px){html[data-notes-mode] .read-card,html[data-notes-mode] .notes-html-toc{padding:16px}}

/* Sticky paper workspace and standalone diagram reader, scoped by saved type. */
.reader-cards[data-view=sticky]{padding:14px;background:var(--page);background:color-mix(in srgb,var(--paper) 90%,#f4ecdd 10%);border-radius:20px}
.read-card[data-kind=sticky][data-wide=true]{grid-column:1/-1}
.read-card[data-kind=sticky]{border-radius:16px;border-top-width:1px}
.read-card[data-kind=flowcharts]{background:var(--soft);border-radius:20px;padding:20px clamp(14px,3vw,30px)}
.read-card[data-kind=flowcharts] .flow-export-diagram{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:12px;margin:0 0 14px}
.read-card[data-kind=flowcharts] .flow-export-code{background:#111927;color:#ecf3ff;border:1px solid #37465d;border-radius:14px;padding:12px 14px;margin:0 0 14px}
.read-card[data-kind=flowcharts] .flow-export-code h3{color:#ecf3ff;font-size:.88em;margin:0 0 8px}
.read-card[data-kind=flowcharts] .flow-export-code pre{background:transparent;color:inherit;border:0;padding:0;margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.read-card[data-kind=flowcharts] .flow-export-code pre code{background:none;color:inherit}
@media(max-width:639px){.reader-cards[data-view=sticky]{padding:8px;gap:10px}.read-card[data-kind=flowcharts]{padding:13px}}
@media print{.reader-cards[data-view=sticky]{padding:0}.read-card[data-kind=flowcharts]{padding:12px}.read-card[data-kind=flowcharts] .flow-export-code{break-inside:auto}}
/* Concept reader cards preserve saved appearance, with distinct authored study panels. */
.read-card[data-kind=concepts] .read-topic{background:rgba(124,87,194,.15);color:var(--ink);border-color:rgba(124,87,194,.30)}
.read-card[data-kind=concepts] .concept-export-memory{background:rgba(227,169,66,.15);border-color:rgba(191,132,35,.36);border-inline-start:4px solid #c88b29;color:var(--ink);font-weight:600}
.read-card[data-kind=concepts] :is(.concept-export-explanation,.concept-export-formula){min-width:0;display:flow-root;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--soft)}
.read-card[data-kind=concepts] .concept-export-formula{background:rgba(124,87,194,.10)}
.read-card[data-kind=concepts] .concept-export-formula>:first-child{margin-top:0}
.read-card[data-kind=concepts] .concept-export-formula>:last-child{margin-bottom:0}
.read-card[data-kind=concepts] .concept-export-panels{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin:.6em 0}
.read-card[data-kind=concepts] .concept-export-panels>*{margin:0}
.read-card[data-kind=concepts] .concept-export-label{display:block;font-size:.76em;letter-spacing:.04em;font-weight:700;color:var(--ink);margin:0 0 5px}
.read-card[data-kind=concepts] .concept-export-value{display:block;white-space:pre-wrap}
/* A card can be narrow on a wide multi-column desktop. Keep formula panels
   stacked inside that card rather than shrinking each into an unreadable column. */
.read-card[data-kind=concepts]{container-type:inline-size}
@container (max-width:430px){.read-card[data-kind=concepts] .concept-export-panels{grid-template-columns:minmax(0,1fr)}}
@media(max-width:679px){.read-card[data-kind=concepts] .concept-export-panels{grid-template-columns:minmax(0,1fr)}}
`
