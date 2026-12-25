/** Export-only Notes book layout; no persisted chapters or invented study content. */
const element=(tag:string,cls?:string,text?:string)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el}
export function applyNotesBookLayout(article:HTMLElement,mode:'single'|'book'){
 article.classList.add('note-export-book-layout','note-export-'+mode)
 const paper=article.style.getPropertyValue('--note-paper'),soft=article.style.getPropertyValue('--note-soft'),ink=article.style.getPropertyValue('--note-ink'),line=article.style.getPropertyValue('--note-line')
 // Use the selected theme's opaque surface/secondary surface, including dark
 // themes. If both match, use a modest line-token mix to retain the card edge.
 const mix=(a:string,b:string,n:number)=>/^#[0-9a-f]{6}$/i.test(a)&&/^#[0-9a-f]{6}$/i.test(b)?'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-n)+parseInt(b.slice(i,i+2),16)*n).toString(16).padStart(2,'0')).join(''):a
 const dark=/^#[0-9a-f]{6}$/i.test(paper)&&[1,3,5].map(i=>parseInt(paper.slice(i,i+2),16)).reduce((a,b)=>a+b,0)<360
 const neutralLight=/^#[a-f0-9]{6}$/i.test(paper)&&[1,3,5].every(i=>parseInt(paper.slice(i,i+2),16)>244)&&Math.max(...[1,3,5].map(i=>parseInt(paper.slice(i,i+2),16)))-Math.min(...[1,3,5].map(i=>parseInt(paper.slice(i,i+2),16)))<=5
 const notebook=paper==='#fffdf4'&&soft==='#e5eef3'
 article.style.setProperty('--note-outer',notebook?paper:neutralLight?(mode==='book'?'#fffdf4':'#f3f6fb'):paper===soft?mix(paper,line,.28):soft)
 if(neutralLight||notebook){
  for(const [key,value] of Object.entries({paper:'#ffffff',soft:'#f8fafc',line:'#e2e8f0',ink:'#0f172a',muted:'#64748b',accent:'#1d4ed8'}))article.style.setProperty('--note-'+key,value)
 }
 article.style.setProperty('--note-pill-bg',dark?'#173a34':'#e8faf1');article.style.setProperty('--note-pill-ink',dark?'#a8f1d5':'#087654');article.style.setProperty('--note-pill-alt-bg',dark?'#392f54':'#f3edff');article.style.setProperty('--note-pill-alt-ink',dark?'#e0caff':'#6030b9')
 article.style.setProperty('--note-code-bg',dark?mix(paper,'#000000',.24):mix(ink,'#0b1523',.28))
 article.style.setProperty('--note-code-ink','#f5f7fb')
 return article
}
export function notesBookCard(children:readonly Element[],index?:number){
 const card=element('section','note-export-entry note-export-card')
 const heading=children.find(x=>x.tagName==='H1'),topic=children.find(x=>x.classList.contains('note-export-topic')),body=children.find(x=>x.classList.contains('note-export-body'))
 const pill=element('p','note-export-topic note-export-book-pill',index===undefined?(topic?.textContent?.trim()?topic.textContent.trim()+' · SINGLE NOTE':'SINGLE NOTE'):'CHAPTER '+(index+1)+(topic?.textContent?.trim()?' · '+topic.textContent.trim():''));if(index!==undefined&&index%2) pill.classList.add('note-export-book-pill-alt');pill.dataset.noteTopic=topic?.textContent??'';card.append(pill);topic?.remove()
 if(heading){if(index!==undefined)heading.setAttribute('data-pdf-bookmark',heading.textContent??'');card.append(heading)}
 if(body){
  for(const sticky of body.querySelectorAll<HTMLElement>('.linked-paper')){sticky.style.borderRadius='13px';sticky.style.borderInlineStartWidth='1px'}
  const linked=Array.from(body.children).find(x=>x.tagName==='H2'&&x.nextElementSibling?.classList.contains('linked-paper'))
  if(linked){const divider=element('div','note-export-dashed-divider');divider.setAttribute('aria-hidden','true');for(let i=0;i<20;i++)divider.append(element('span'));linked.before(divider);linked.classList.add('note-export-linked-heading');linked.textContent='Linked Sticky Notes'}
  card.append(body)
 }
 for(const child of children)if(child!==heading&&child!==topic&&child!==body)card.append(child)
 return card
}
export function wrapSingleNote(article:HTMLElement){applyNotesBookLayout(article,'single');article.append(notesBookCard(Array.from(article.children)));return article}
export function notesBookContents(title:string,rows:readonly {name:string;label?:string;hasLinkedSticky?:boolean}[]){
 const section=element('section','note-export-toc');section.append(element('p','note-export-book-badge','STUDY DESKTOP · ALL NOTES BOOK'),element('h1',undefined,title),element('p','note-export-book-intro','All saved notes in their current order, with linked sticky notes at each note’s end.'))
 const list=element('ol','note-export-toc-list');for(const [i,row] of rows.entries()){const item=element('li');item.append(element('span','note-export-toc-title',row.name+(row.hasLinkedSticky?' + Linked Sticky':'')),element('span','note-export-toc-topic','Chapter '+(i+1)));list.append(item)}section.append(list);return section
}
export const NOTES_BOOK_EXPORT_STYLE=`
article.note-export-themed.note-export-book-layout{background:var(--note-outer);padding:35px 37px 36px;color:var(--note-ink)}
article.note-export-book-layout>.note-export-card,article.note-export-book-layout>.note-export-toc{display:flow-root;min-width:0;background:var(--note-paper);color:var(--note-ink);border:1px solid var(--note-line);border-radius:16px;padding:25px 32px;margin:0 0 18px}
article.note-export-book-layout>.note-export-card:last-child,article.note-export-book-layout>.note-export-toc:last-child{border:1px solid var(--note-line);margin:0;padding:25px 32px}
article.note-export-book-layout .note-export-number{display:inline-block;font-size:10pt;font-weight:700;color:var(--note-muted);margin:0 9px 8px 0}
article.note-export-book-layout .note-export-topic{display:inline-block;border-radius:999px;background:var(--note-soft);color:var(--note-ink);padding:4px 10px;margin:0 0 9px;font-weight:650}
article.note-export-book-layout .note-export-book-pill{background:var(--note-pill-bg);color:var(--note-pill-ink);font-size:9pt;letter-spacing:.03em;margin:0 0 8px}
article.note-export-book-layout .note-export-book-pill-alt{background:var(--note-pill-alt-bg);color:var(--note-pill-alt-ink)}
article.note-export-book-layout .note-export-book-badge{display:inline-block;color:var(--note-accent);background:var(--note-soft);font-size:9pt;font-weight:700;letter-spacing:.03em;border-radius:999px;padding:4px 10px;margin:0 0 8px}
article.note-export-book-layout .note-export-book-intro{color:var(--note-muted);font-size:10pt;margin:0 0 10px}
article.note-export-book-layout .note-export-card>h1,article.note-export-book-layout .note-export-toc>h1{font-weight:750;font-size:21pt;line-height:1.18;margin:0 0 9px;color:var(--note-ink)}
article.note-export-book-layout .note-export-toc-label{font-size:13pt;margin:0 0 8px;color:var(--note-muted)}
article.note-export-book-layout .note-export-toc-list{margin:0;padding-inline-start:1.7em;line-height:1.5}
article.note-export-book-layout .note-export-toc-list>li{padding:5px 0;margin:0;border-bottom:1px solid var(--note-line)}
article.note-export-book-layout .note-export-toc-list>li:last-child{border-bottom:0}
article.note-export-book-layout .note-export-toc-title{font-weight:650}
article.note-export-book-layout .note-export-toc-topic{float:right;color:var(--note-muted);font-size:9.5pt;margin:1px 0 0 10px}
article.note-export-book-layout .note-export-body{font-size:11.5pt;line-height:1.65}
article.note-export-book-layout .note-export-body h2{font-size:15pt;line-height:1.3;margin:1.05em 0 .42em}
article.note-export-book-layout .note-export-body h3{font-size:12.5pt;margin:.85em 0 .35em}
article.note-export-book-layout .note-export-body>pre{background:var(--note-code-bg);color:var(--note-code-ink);border-color:var(--note-code-bg);border-radius:10px;padding:12px 14px}
article.note-export-book-layout .note-export-body>pre code{background:transparent;color:inherit}
article.note-export-book-layout .note-export-diagram{border:1px solid var(--note-line);border-radius:12px;padding:12px;background:var(--note-soft);margin:1em 0}
article.note-export-book-layout .note-export-diagram figcaption{color:var(--note-muted);font-weight:550;margin-top:8px}
article.note-export-book-layout .note-export-dashed-divider{display:flex;justify-content:space-between;gap:5px;margin:16px 0 12px}
article.note-export-book-layout .note-export-dashed-divider>span{display:block;height:1px;flex:1;background:var(--note-line)}
article.note-export-book-layout .note-export-body .note-export-linked-heading{margin:0 0 8px;font-size:10pt;letter-spacing:.05em;color:var(--note-muted)}
article.note-export-book-layout .linked-paper{border-radius:11px;padding:12px 14px;margin:0 0 8px}
@media print{article.note-export-themed.note-export-book-layout{padding:0}article.note-export-book-layout>.note-export-card{box-decoration-break:clone;break-inside:auto}article.note-export-book-layout>.note-export-toc{break-inside:auto}}
`
