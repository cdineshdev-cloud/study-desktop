import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
/** Native actual Terms and Flowcharts toolbars: compact leading search, trailing actions,
 * separate right-aligned Flashcard toggle, normal/maximized/split and touch. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),baseline=process.env.STUDY_TERMS_TOOLBAR_BASELINE==='1'
const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
const fixture=[row('terms','','deck','QA Terms'),row('alpha','terms','card','Tamil Alpha தமிழ்',{trick:'First memory',answer:'Meaning one',html:'<p>Extra தமிழ்</p>'}),row('beta','terms','card','Beta',{trick:'Second memory',answer:'Meaning two',html:'<p>Second</p>'}),row('other','','folder','Split companion'),row('flows','','flowcharts','QA Flowcharts'),row('flow-a','flows','flowchart','Alpha diagram',{answer:'flowchart LR\n A[தமிழ்] --> B[Study]'}),row('flow-b','flows','flowchart','Beta diagram',{answer:'flowchart LR\n A[Beta] --> B[Review]'}),row('concepts','','concepts','QA Concepts'),row('concept-a','concepts','concept','Alpha concept',{trick:'Alpha memory தமிழ்',html:'<p>Alpha details</p>'}),row('concept-b','concepts','concept','Beta concept',{trick:'Beta memory',html:'<p>Beta details</p>'}),row('notes','','notes','QA Notes'),row('note-a','notes','note','Alpha note',{html:'<p>Alpha note தமிழ்</p>'}),row('note-b','notes','note','Beta note',{html:'<p>Beta note</p>'}),row('stickies','','stickies','QA Stickies'),row('sticky-a','stickies','note','Alpha sticky',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>Alpha sticky தமிழ்</p>'}),row('sticky-b','stickies','note','Beta sticky',{label:'Study Desktop Sticky Note v1',color:'pink',html:'<p>Beta sticky</p>'})]
const ready=page=>page.locator('#desktop .finder-desktop[role="region"]').waitFor()
const screenshot=async(page,label)=>{const dir=process.env.STUDY_TERMS_TOOLBAR_SCREENSHOTS;if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:resolve(dir,label+'.png')})}}
async function snapshot(page){return page.evaluate(async()=>{
 const raw=localStorage.getItem('study.desktop.active-library.v1'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(raw?JSON.parse(raw).active.name:'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected existing disposable DB'))}})
 try{const rows=await new Promise((ok,bad)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});return {raw,rows:rows.sort((a,b)=>a.id.localeCompare(b.id))}}finally{db.close()}
})}
async function seed(page){
 assert.equal((await snapshot(page)).rows.length,0)
 await page.evaluate(async rows=>{const raw=localStorage.getItem('study.desktop.active-library.v1'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(raw?JSON.parse(raw).active.name:'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected existing disposable DB'))}});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').put(row);tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(tx.error)})}finally{db.close()}},fixture)
 await page.reload();await ready(page)
}
const openTerms=async(page,touch)=>{
 const tile=btn(page.locator('#desktop'),'QA Terms.terms — Terms File');if(touch)await tile.tap();else await tile.dblclick()
 const win=page.locator('.window[data-entry-id="terms"]:not([hidden])');await win.waitFor();await win.locator('.term-toolbar').waitFor();await page.waitForFunction(()=>document.querySelector('.window[data-entry-id="terms"] .term-status-row small')?.textContent==='2 terms');return win
}
const intersect=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1
async function geometry(win,phase,touch,{expanded=false,withStatus=false}={}){
 const g=await win.evaluate(w=>{
  const toolbar=w.querySelector('.term-toolbar'),status=w.querySelector('.term-status-row'),search=toolbar.querySelector('.study-collection-search'),exportButton=toolbar.querySelector('button[aria-label="Export"],button[aria-label="Export collection"]'),add=toolbar.querySelector('button[aria-label="Add term"]'),group=toolbar.querySelector('.term-toolbar-actions'),toggle=status.querySelector('label.term-switch'),count=status.querySelector('small'),sw=toggle.querySelector('input')
  const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}}
  const container=el=>{const r=rect(el),s=getComputedStyle(el);return {...r,innerLeft:r.left+parseFloat(s.paddingLeft)+parseFloat(s.borderLeftWidth),innerRight:r.right-parseFloat(s.paddingRight)-parseFloat(s.borderRightWidth)}}
  const hit=el=>{const r=rect(el),target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!target&&el.contains(target)}
  const input=search.querySelector('input');return {window:rect(w),toolbar:container(toolbar),status:container(status),search:rect(search),export:rect(exportButton),add:rect(add),group:group&&rect(group),toggle:rect(toggle),count:rect(count),icon:{label:exportButton.getAttribute('aria-label'),title:exportButton.title,text:exportButton.textContent.trim(),svg:!!exportButton.querySelector('svg[aria-hidden=true]')},hits:[hit(exportButton),hit(add),hit(sw)],input:input&&{...rect(input),focus:document.activeElement===input,outline:getComputedStyle(search).outlineStyle,outlineWidth:getComputedStyle(search).outlineWidth},overflow:{toolbar:toolbar.scrollWidth-toolbar.clientWidth,status:status.scrollWidth-status.clientWidth},statusText:toolbar.querySelector('small[role="status"]')?.textContent}
 })
 if(baseline){console.log('TERMS_TOOLBAR_BASELINE '+JSON.stringify({phase,g,rightGap:g.toolbar.innerRight-g.add.right}));return g}
 assert.ok(g.group&&Math.abs(g.toolbar.innerRight-g.group.right)<=1.5&&Math.abs(g.toolbar.innerRight-g.add.right)<=1.5&&Math.abs(g.toolbar.innerLeft-g.search.left)<=1.5,phase+' action alignment '+JSON.stringify(g))
 assert.ok(Math.abs(g.status.innerLeft-g.count.left)<=1.5&&Math.abs(g.status.innerRight-g.toggle.right)<=1.5&&!intersect(g.count,g.toggle),phase+' status row '+JSON.stringify(g))
 assert.ok(g.hits.every(Boolean)&&g.overflow.toolbar<=1&&g.overflow.status<=1&&!intersect(g.search,g.export)&&!intersect(g.search,g.add)&&!intersect(g.export,g.add),phase+' touch/overflow '+JSON.stringify(g))
 assert.ok(g.export.height>=(touch?44:34)&&g.add.height>=(touch?44:39)&&g.export.width>=(touch?44:36)&&g.add.width>=44,phase+' action dimensions '+JSON.stringify(g))
 assert.deepEqual(g.icon,{label:'Export',title:'Export',text:'',svg:true},phase+' icon-only export')
 if(!withStatus){assert.ok(g.export.right<=g.add.left+1&&Math.abs((g.export.top+g.export.bottom)/2-(g.add.top+g.add.bottom)/2)<=2,phase+' same trailing row '+JSON.stringify(g))}
 if(expanded)assert.ok(g.input&&g.input.width>=60&&g.input.focus&&g.input.outline==='solid'&&parseFloat(g.input.outlineWidth)>=2,phase+' search focus/width '+JSON.stringify(g))
 else assert.ok(!g.input&&g.search.width<=46,phase+' compact collapsed search '+JSON.stringify(g))
 console.log('TERMS_TOOLBAR_NATIVE '+JSON.stringify({phase,touch,expanded,withStatus,g}))
 return g
}
async function expandCheck(page,win,phase,touch){
 await btn(win,'Open search terms').click();const input=win.getByRole('searchbox',{name:'Search terms'});await input.waitFor();await input.fill('Tamil')
 await page.waitForFunction(()=>document.querySelector('.window[data-entry-id="terms"] .term-status-row small')?.textContent==='1 match · 2 terms')
 assert.deepEqual(await win.locator('.term-card').evaluateAll(cards=>cards.map(card=>card.dataset.cardId)),['alpha'],'exact filtered term identity')
 await geometry(win,phase+' expanded',touch,{expanded:true})
 await input.press('Escape');await btn(win,'Open search terms').waitFor();assert.match(await btn(win,'Open search terms').getAttribute('aria-description'),/Current filter: Tamil/)
 await btn(win,'Open search terms').click();await btn(win,'Clear search terms').click();await input.press('Escape');await page.waitForFunction(()=>document.querySelector('.window[data-entry-id="terms"] .term-status-row small')?.textContent==='2 terms')
 await geometry(win,phase+' collapsed again',touch)
}
async function closeWindows(page){
 for(let i=0;i<6;i++){
  const win=page.locator('.window.active:not([hidden])');if(!await win.count())break
  const key=await win.getAttribute('data-win');await win.locator('header button[aria-label="Close window"]:visible').click()
  await page.locator('.window[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})
 }
}
const openFlow=async(page,touch)=>{
 const tile=btn(page.locator('#desktop'),'QA Flowcharts.flowchart — Flowchart File');if(touch)await tile.tap();else await tile.dblclick()
 const win=page.locator('.window[data-entry-id="flows"]:not([hidden])');await win.waitFor();await btn(win,'Flowchart Documentation').waitFor();return win
}
async function flowGeometry(win,phase,touch,expanded=false){
 const g=await win.evaluate(w=>{
  const doc=w.querySelector('button[aria-label="Flowchart Documentation"]'),row=doc.parentElement,search=row.querySelector('.study-collection-search'),input=search.querySelector('input')
  const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}}
  const r=rect(row),style=getComputedStyle(row),dr=rect(doc),target=document.elementFromPoint(dr.left+dr.width/2,dr.top+dr.height/2)
  return {window:rect(w),row:{...r,innerLeft:r.left+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth),innerRight:r.right-parseFloat(style.paddingRight)-parseFloat(style.borderRightWidth)},search:rect(search),doc:dr,hit:doc.contains(target),overflow:row.scrollWidth-row.clientWidth,input:input&&{...rect(input),focus:document.activeElement===input}}
 })
 if(baseline){console.log('FLOW_TOOLBAR_BASELINE '+JSON.stringify({phase,g,rightGap:g.row.innerRight-g.doc.right}));return}
 assert.ok(Math.abs(g.row.innerLeft-g.search.left)<=1.5&&Math.abs(g.row.innerRight-g.doc.right)<=1.5&&g.hit&&g.overflow<=1&&!intersect(g.search,g.doc)&&g.doc.height>=(touch?44:34)&&g.doc.width>=44,phase+' flow row '+JSON.stringify(g))
 if(expanded)assert.ok(g.input&&g.input.width>=60&&g.input.focus,phase+' flow focus '+JSON.stringify(g))
 else assert.ok(!g.input&&g.search.width<=46,phase+' compact flow search '+JSON.stringify(g))
 console.log('FLOW_TOOLBAR_NATIVE '+JSON.stringify({phase,touch,expanded,g}))
}
async function flowCheck(page,touch,width){
 let win=await openFlow(page,touch);await flowGeometry(win,'regular '+width,touch);await actionGeometry(win,'.collection-list-header','Create flowchart','Flow regular '+width,touch);await screenshot(page,(baseline?'before-flow-':'after-flow-')+width)
 if(baseline)return
 await btn(win,'Open search flowcharts').click();const input=win.getByRole('searchbox',{name:'Search flowcharts'});await input.fill('Alpha')
 await page.waitForFunction(()=>{const w=document.querySelector('.window[data-entry-id="flows"]'),cards=w?.querySelectorAll('.collection-flow-card');return cards?.length===1&&cards[0].textContent.includes('Alpha diagram')})
 await flowGeometry(win,'expanded '+width,touch,true)
 await btn(win,'Flowchart Documentation').click();const docs=page.getByRole('region',{name:'Flowchart Documentation',exact:true});await docs.waitFor();await docs.getByText('30 local Mermaid diagram examples',{exact:true}).waitFor()
 await btn(docs,'Close window').click();await docs.waitFor({state:'detached'});await win.waitFor();assert.equal(await input.inputValue(),'Alpha')
 await input.focus();await flowGeometry(win,'returned from docs '+width,touch,true)
 await btn(win,'Clear search flowcharts').click();await input.press('Escape');await flowGeometry(win,'restored compact '+width,touch)
 const max=btn(win,'Maximize / restore window')
 if(await max.isVisible()){await max.click();await win.locator(':scope.maximized').waitFor();await flowGeometry(win,'maximized '+width,touch);await max.click();await win.locator(':scope.maximized').waitFor({state:'detached'})}
 if(width===1280){
  async function snap(loc,edge){const h=await loc.locator(':scope>header').boundingBox(),x=h.x+h.width*.55,y=h.y+h.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(edge==='left'?2:width-2,350,{steps:10});await page.mouse.up();await loc.locator(':scope.snapped-'+edge).waitFor()}
  await snap(win,'right');await btn(page.locator('#desktop'),'Split companion — Folder').dblclick();const companion=page.locator('.window[data-entry-id="other"]:not([hidden])');await companion.waitFor();await snap(companion,'left');const divider=page.getByRole('separator',{name:'Resize split panes'});await divider.waitFor();await divider.press('End');await page.waitForFunction(()=>Math.abs(document.querySelector('.window[data-entry-id="flows"]').getBoundingClientRect().width-320)<=1);await win.locator(':scope>header').click();await flowGeometry(win,'split 320px',false);await btn(win,'Open search flowcharts').click();await flowGeometry(win,'split 320px expanded',false,true);await screenshot(page,'split-flow-320')
 }
}
const openConcept=async(page,touch)=>{
 const tile=btn(page.locator('#desktop'),'QA Concepts.concept — Concept File');if(touch)await tile.tap();else await tile.dblclick()
 const win=page.locator('.window[data-entry-id="concepts"]:not([hidden])');await win.waitFor();await win.locator('.concepts-collection').waitFor();return win
}
async function conceptGeometry(win,phase,touch,expanded=false){
 const g=await win.evaluate(w=>{
  const row=w.querySelector('.collection-list-controls:has(.study-collection-search)'),search=row.querySelector('.study-collection-search'),label=row.querySelector('.concept-flash-switch')??row.querySelector('button[aria-label="Flashcard"]'),sw=label.querySelector('input'),input=search.querySelector('input'),sr=getComputedStyle(row)
  const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}}
  const r=rect(row),lr=rect(label),target=document.elementFromPoint(lr.left+lr.width/2,lr.top+lr.height/2)
  const knob=sw&&getComputedStyle(sw,'::before'),s=sw&&getComputedStyle(sw)
  return {row:{...r,innerLeft:r.left+parseFloat(sr.paddingLeft)+parseFloat(sr.borderLeftWidth),innerRight:r.right-parseFloat(sr.paddingRight)-parseFloat(sr.borderRightWidth)},search:rect(search),toggle:lr,hit:label.contains(target),overflow:row.scrollWidth-row.clientWidth,input:input&&{...rect(input),focus:document.activeElement===input},switch:sw&&{checked:sw.checked,role:sw.getAttribute('role'),label:sw.getAttribute('aria-label'),appearance:s.appearance,width:s.width,height:s.height,radius:s.borderTopLeftRadius,knob:knob.width,labelText:label.textContent.trim()}}
 })
 if(baseline){console.log('CONCEPT_TOOLBAR_BASELINE '+JSON.stringify({phase,g,rightGap:g.row.innerRight-g.toggle.right}));return}
 assert.ok(Math.abs(g.row.innerLeft-g.search.left)<=1.5&&Math.abs(g.row.innerRight-g.toggle.right)<=1.5&&g.hit&&g.overflow<=1&&!intersect(g.search,g.toggle)&&g.toggle.height>=(touch?44:22),phase+' concept alignment '+JSON.stringify(g))
 assert.deepEqual({...g.switch,checked:undefined},{checked:undefined,role:'switch',label:'Flashcard mode',appearance:'none',width:'38px',height:'22px',radius:'20px',knob:'16px',labelText:'Flashcard'},phase+' exact Terms style')
 if(expanded)assert.ok(g.input&&g.input.width>=60&&g.input.focus,phase+' concept expanded focus '+JSON.stringify(g))
 else assert.ok(!g.input&&g.search.width<=46,phase+' concept compact search '+JSON.stringify(g))
 console.log('CONCEPT_TOOLBAR_NATIVE '+JSON.stringify({phase,touch,expanded,g}))
}
async function conceptCheck(page,touch,width){
 const win=await openConcept(page,touch);await conceptGeometry(win,'regular '+width,touch);await actionGeometry(win,'.collection-list-header','Add concept','Concept regular '+width,touch);await screenshot(page,(baseline?'before-concept-':'after-concept-')+width)
 if(baseline)return
 await btn(win,'Open search concepts').click();const input=win.getByRole('searchbox',{name:'Search concepts'});await input.fill('Alpha')
 await page.waitForFunction(()=>{const w=document.querySelector('.window[data-entry-id="concepts"]');return w?.querySelectorAll('.collection-concept-card').length===1&&w.querySelector('.collection-concept-card').textContent.includes('Alpha concept')})
 await conceptGeometry(win,'expanded '+width,touch,true);await btn(win,'Clear search concepts').click();await input.press('Escape')
 const toggle=win.getByRole('switch',{name:'Flashcard mode'});await toggle.check();const face=win.locator('[data-card-id="concept-a"] .collection-turn-face');await face.waitFor();assert.equal(await face.getAttribute('data-side'),'question')
 await btn(win,'Tap here to flip — to details: Alpha concept').click();await face.locator(':scope[data-side="answer"]').waitFor();assert.match(await face.innerText(),/Alpha memory தமிழ்/);await conceptGeometry(win,'actual flipped '+width,touch)
 await toggle.uncheck();await win.locator('[data-card-id="concept-a"] .collection-turn-face').waitFor({state:'detached'});assert.equal(await toggle.isChecked(),false)
 const max=btn(win,'Maximize / restore window');if(await max.isVisible()){await max.click();await win.locator(':scope.maximized').waitFor();await conceptGeometry(win,'maximized '+width,touch);await max.click();await win.locator(':scope.maximized').waitFor({state:'detached'})}
}
async function actionGeometry(win,selector,addName,phase,touch,{search=false,expanded=false}={}){
 const g=await win.evaluate((w,{selector,addName})=>{
  const row=w.querySelector(selector),add=row.querySelector('button[aria-label='+JSON.stringify(addName)+']'),exportButton=row.querySelector('button[aria-label="Export"],button[aria-label="Export collection"]'),search=row.querySelector('.study-collection-search'),input=search?.querySelector('input'),group=row.querySelector('.collection-toolbar-actions'),style=getComputedStyle(row)
  const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}}
  const b=rect(row),hit=e=>{const r=rect(e);return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}
  return {row:{...b,innerLeft:b.left+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth),innerRight:b.right-parseFloat(style.paddingRight)-parseFloat(style.borderRightWidth)},add:rect(add),export:rect(exportButton),search:search&&rect(search),group:group&&rect(group),input:input&&{...rect(input),focus:document.activeElement===input},icon:{label:exportButton.getAttribute('aria-label'),title:exportButton.title,text:exportButton.textContent.trim(),svg:!!exportButton.querySelector('svg[aria-hidden=true]')},hits:[hit(add),hit(exportButton)],overflow:row.scrollWidth-row.clientWidth}
 },{selector,addName})
 if(baseline){console.log('ACTION_TOOLBAR_BASELINE '+JSON.stringify({phase,g,exportGap:g.add.left-g.export.right,rightGap:g.row.innerRight-g.add.right}));return}
 assert.ok(g.group&&Math.abs(g.row.innerRight-g.group.right)<=1.5&&Math.abs(g.row.innerRight-g.add.right)<=1.5&&g.export.right<=g.add.left+1&&!intersect(g.export,g.add)&&g.hits.every(Boolean)&&g.overflow<=1,phase+' trailing action group '+JSON.stringify(g))
 assert.deepEqual(g.icon,{label:'Export',title:'Export',text:'',svg:true})
 assert.ok(g.export.width>=(touch?44:36)&&g.export.height>=(touch?44:36)&&g.add.height>=(touch?44:34),phase+' icon target '+JSON.stringify(g))
 if(search){assert.ok(g.search&&Math.abs(g.row.innerLeft-g.search.left)<=1.5&&!intersect(g.search,g.add)&&!intersect(g.search,g.export),phase+' leading search '+JSON.stringify(g));if(expanded)assert.ok(g.input&&g.input.width>=60&&g.input.focus);else assert.ok(!g.input&&g.search.width<=46)}
 console.log('ACTION_TOOLBAR_NATIVE '+JSON.stringify({phase,touch,expanded,g}))
}
async function noteStickyCheck(page,touch,width,kind){
 const sticky=kind==='sticky',id=sticky?'stickies':'notes',file=sticky?'QA Stickies.sticky — Sticky File':'QA Notes.notes — Notes File',searchName=sticky?'Search sticky notes':'Search notes',addName=sticky?'Add sticky':'New note',selector=sticky?'.sticky-collection-list-head,.sticky-collection-head':'.notes-list-toolbar'
 const tile=btn(page.locator('#desktop'),file);if(touch)await tile.tap();else await tile.dblclick();const win=page.locator('.window[data-entry-id='+JSON.stringify(id)+']:not([hidden])');await win.waitFor();await btn(win,addName).waitFor()
 await actionGeometry(win,selector,addName,kind+' regular '+width,touch,{search:true})
 await screenshot(page,(baseline?'before-':'after-')+kind+'-'+width)
 if(baseline)return
 await btn(win,'Open '+searchName.toLowerCase()).click();const input=win.getByRole('searchbox',{name:searchName});await input.fill('Alpha')
 await page.waitForFunction(({id,sticky})=>{const w=document.querySelector('.window[data-entry-id='+JSON.stringify(id)+']'),cards=w?.querySelectorAll(sticky?'.sticky-collection-paper':'.notes-card');return cards?.length===1&&cards[0].textContent.includes('Alpha')},{id,sticky})
 await actionGeometry(win,selector,addName,kind+' expanded '+width,touch,{search:true,expanded:true})
 await btn(win,'Clear '+searchName.toLowerCase()).click();await input.press('Escape');await actionGeometry(win,selector,addName,kind+' collapsed again '+width,touch,{search:true})
 await btn(win,'Export').click();const exportDialog=page.getByRole('dialog',{name:sticky?'Export collection':'Export Notes',exact:true});await exportDialog.waitFor();assert.equal(await exportDialog.getByRole('combobox',{name:'Export format'}).inputValue(),'pdf');if(!sticky)assert.equal(await exportDialog.getByRole('combobox',{name:'Export scope'}).inputValue(),'book');await btn(exportDialog,'Cancel').click();await exportDialog.waitFor({state:'hidden'})
 const max=btn(win,'Maximize / restore window');if(await max.isVisible()){await max.click();await win.locator(':scope.maximized').waitFor();await actionGeometry(win,selector,addName,kind+' maximized '+width,touch,{search:true});await max.click();await win.locator(':scope.maximized').waitFor({state:'detached'})}
}
const browser=await chromium.launch({headless:true})
try{
 for(const [width,height,touch] of [[1280,800,false],[820,1180,true],[390,844,true],[320,780,true]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,deviceScaleFactor:1,reducedMotion:'reduce',acceptDownloads:true})
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await ready(page);await seed(page);const initial=await snapshot(page)
  let win=await openTerms(page,touch);await geometry(win,baseline?'before '+width:'regular '+width,touch);await screenshot(page,(baseline?'before-':'after-')+width)
  if(baseline){await closeWindows(page);await flowCheck(page,touch,width);await closeWindows(page);await conceptCheck(page,touch,width);await closeWindows(page);await noteStickyCheck(page,touch,width,'notes');await closeWindows(page);await noteStickyCheck(page,touch,width,'sticky');await context.close();continue}
  await expandCheck(page,win,'regular '+width,touch)
  const toggle=win.getByRole('switch',{name:'Flashcard mode'});await toggle.click();assert.equal(await toggle.isChecked(),true);await toggle.click();assert.equal(await toggle.isChecked(),false)
  await btn(win,'Add term').click();const addDialog=page.getByRole('dialog',{name:'Add term'});await addDialog.waitFor();await btn(addDialog,'Cancel').click();await addDialog.waitFor({state:'hidden'})
  if(width===1280||width===390){
   await btn(win,'Export').click();const exportDialog=page.getByRole('dialog',{name:'Export collection'});await exportDialog.waitFor();const dl=page.waitForEvent('download',{timeout:120000});await chooseVisualFormat(exportDialog,'png');const file=await dl;assert.equal((await readFile(await file.path())).subarray(0,8).toString('hex'),'89504e470d0a1a0a')
   await page.waitForFunction(()=>document.querySelector('.window[data-entry-id="terms"] .term-toolbar small[role="status"]')?.textContent.includes('PNG export prepared.'))
   await geometry(win,'after actual export '+width,touch,{withStatus:true})
   assert.deepEqual(await snapshot(page),initial)
   // Reopen clean window to clear session-only export status before geometry.
   await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'detached'});win=await openTerms(page,touch)
  }
  const max=btn(win,'Maximize / restore window')
  if(await max.isVisible()){
   await max.click();await win.locator(':scope.maximized').waitFor();await geometry(win,'maximized '+width,touch);await expandCheck(page,win,'maximized '+width,touch);await max.click();await win.locator(':scope.maximized').waitFor({state:'detached'})
  }
  if(width===1280){
   async function snap(loc,edge){const h=await loc.locator(':scope>header').boundingBox(),x=h.x+h.width*.55,y=h.y+h.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(edge==='left'?2:width-2,350,{steps:10});await page.mouse.up();await loc.locator(':scope.snapped-'+edge).waitFor()}
   await snap(win,'right');const other=btn(page.locator('#desktop'),'Split companion — Folder');await other.dblclick();const companion=page.locator('.window[data-entry-id="other"]:not([hidden])');await companion.waitFor();await snap(companion,'left')
   const divider=page.getByRole('separator',{name:'Resize split panes'});await divider.waitFor()
   // Bring Terms to the front without changing either pane's geometry.
   await win.locator(':scope>header').click();await geometry(win,'split 640px',false);await expandCheck(page,win,'split 640px',false)
   await divider.press('End');await page.waitForFunction(()=>Math.abs(document.querySelector('.window[data-entry-id="terms"]').getBoundingClientRect().width-320)<=1)
   await win.locator(':scope>header').click();await geometry(win,'split 320px',false);await expandCheck(page,win,'split 320px',false);await screenshot(page,'split-320')
  }
  if(width===390){
   await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'detached'})
   for(const theme of ['System','Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia']){
    await openDesktopActions(page);await openSettingsTile(page,'Themes')
    const d=page.getByRole('dialog',{name:'Themes'}),radio=d.getByRole('radio',{name:theme+' theme',exact:true})
    if(theme==='Glassmorphism'&&await radio.count()===0){await btn(d,'Close dialog').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page);continue}
    await radio.check();await btn(d,'Apply').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page)
    win=await openTerms(page,touch);await geometry(win,'theme '+theme,true);await expandCheck(page,win,'theme '+theme,true);await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'detached'})
    const concept=await openConcept(page,touch);await conceptGeometry(concept,'theme '+theme,true);await concept.getByRole('switch',{name:'Flashcard mode'}).check();await conceptGeometry(concept,'theme '+theme+' checked',true);await concept.getByRole('switch',{name:'Flashcard mode'}).uncheck();await closeWindows(page)
    const flow=await openFlow(page,touch);await flowGeometry(flow,'theme '+theme,true);await closeWindows(page)
    for(const [id,file,selector,add] of [['notes','QA Notes.notes — Notes File','.notes-list-toolbar','New note'],['stickies','QA Stickies.sticky — Sticky File','.sticky-collection-list-head','Add sticky']]){await btn(page.locator('#desktop'),file).tap();const groupWin=page.locator('.window[data-entry-id='+JSON.stringify(id)+']:not([hidden])');await groupWin.waitFor();await btn(groupWin,add).waitFor();await actionGeometry(groupWin,selector,add,'theme '+theme+' '+id,true,{search:true});await closeWindows(page)}
   }
  }
  await closeWindows(page);await flowCheck(page,touch,width);await closeWindows(page);await conceptCheck(page,touch,width);await closeWindows(page);await noteStickyCheck(page,touch,width,'notes');await closeWindows(page);await noteStickyCheck(page,touch,width,'sticky')
  assert.deepEqual(await snapshot(page),initial);assert.deepEqual(errors,[]);await context.close()
 }
 if(!baseline)console.log('TERMS_TOOLBAR_NATIVE_PASS')
}finally{await browser.close();await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()})}
