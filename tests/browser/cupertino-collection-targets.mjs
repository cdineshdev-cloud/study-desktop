import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {collectionSearch} from '../collection-search-helper.mjs'
import {verifyFlashcardMotion} from './flashcard-motion.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Focused actual Chromium collection touch layout; synthetic local-only fixture.
 * This does not repeat the full responsive matrix, persistence or backup suite.
 * Actual main 84b01c modern collection types only; no legacy behavior changes or future queue.
 * Coarse pointer/viewport emulation is not physical-device/native certification. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
// Known synthetic destination-local floating geometry, equivalent to the
// original 390×844 default. The historic archive below deliberately carries
// these positions; verified replacement must omit them, then the test seeds
// device-local positions to exercise deterministic fitting on later resizes.
const floating={x:25,y:81.28,w:340,h:641.44,max:false}
const longQuestion='தமிழ் வினா · '+('Study concepts and examples in Tamil and English. '.repeat(2))+'UnbrokenLongTerm'.repeat(2)
const longMemory='நினைவு · '+('Remember this through a story with an example. '.repeat(3))+'\nSecond line · '+'LongMemoryToken'.repeat(3)
const fullAnswer='Private explanation only in Details'
const extra='<p>Details raster:</p><figure data-asset="flash-raster" data-media="image" data-caption="QA raster"></figure>'
const fixture={version:2,entries:[
 row('notes','','notes','QA Notes'),row('note','notes','note','QA note',{html:'<p>தமிழ் content</p>'}),
 row('terms','','deck','QA Terms'),row('term','terms','card','QA term',{trick:'தமிழ் memory',answer:'Meaning',html:'<p>Extra</p>'}),
 row('long-term','terms','card',longQuestion,{trick:longMemory,answer:fullAnswer,html:extra}),
 row('concepts','','concepts','QA Concepts'),row('concept','concepts','concept','QA concept',{trick:'தமிழ் memory',html:'<p>Extra</p>'}),
 row('long-concept','concepts','concept',longQuestion,{trick:longMemory,answer:fullAnswer,html:extra}),
 row('flows','','flowcharts','QA Flows'),row('flow','flows','flowchart','QA diagram',{answer:'flowchart LR\n A[தமிழ்] --> B[Review]'}),
 row('stickies','','stickies','QA Stickies'),row('sticky','stickies','note','QA sticky',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>தமிழ் sticky</p>'})
],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:['notes','terms','concepts','flows','stickies'].map(id=>({id,...floating})),history:[],assets:[]}
const viewports=[
 {width:320,height:780,top:12,right:0,bottom:18,left:0},
 {width:390,height:844,top:20,right:8,bottom:24,left:8},
 {width:844,height:390,top:8,right:8,bottom:15,left:56},
 {width:820,height:1180,top:0,right:0,bottom:0,left:0}
]
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=(page,id)=>page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']')
let browser,context,page,phase='launch';const results=[],errors=[],offsite=[]
async function viewport(v){
 await page.setViewportSize({width:v.width,height:v.height})
 await page.waitForFunction(v=>innerWidth===v.width&&innerHeight===v.height,v)
 await page.evaluate(v=>{for(const k of ['top','right','bottom','left'])document.documentElement.style.setProperty('--safe-'+k,v[k]+'px')},v)
 assert.ok(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches),'Chromium touch emulation required')
}
async function measure(locator,label,{font=false}={}){
 await locator.waitFor({state:'visible'})
 // A viewport-visible element can still be under a floating overlay. Use a
 // genuine native scroll to bring collection document controls into the
 // scrollport's center before measuring their real, unobstructed hit target.
 await locator.evaluate(el=>{if(el.closest('.study-collection-editor'))el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})})
 await locator.scrollIntoViewIfNeeded()
 const r=await locator.evaluate(el=>{const b=el.getBoundingClientRect(),style=getComputedStyle(el),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return {width:b.width,height:b.height,left:b.left,top:b.top,right:b.right,bottom:b.bottom,viewport:{width:innerWidth,height:innerHeight},hit:!!hit&&(el===hit||el.contains(hit)),hitTarget:hit?.getAttribute('aria-label')||hit?.className?.toString()||hit?.tagName,fontSize:parseFloat(style.fontSize)}})
 if(r.width<43.9||r.height<43.9){
  // Native CI reports the actual active media and matching declarations, not
  // just the rect. This is diagnostics only; the strict gate remains intact.
  const cascade=await locator.evaluate(el=>{
   const style=getComputedStyle(el),matches=[]
   const walk=(rules,context=[])=>{for(const rule of rules){
    if(rule instanceof CSSMediaRule&&!matchMedia(rule.conditionText).matches)continue
    if(rule.selectorText){
     let relevant=false;try{relevant=el.matches(rule.selectorText)}catch{}
     if(relevant){const dimensions={};for(const key of ['height','width','min-height','min-width','max-height','max-width','padding','padding-block','font-size','box-sizing']){const value=rule.style?.getPropertyValue(key);if(value)dimensions[key]={value,priority:rule.style.getPropertyPriority(key)}}if(Object.keys(dimensions).length)matches.push({selector:rule.selectorText,context,dimensions})}
    }
    if(rule.cssRules)walk(rule.cssRules,[...context,rule.conditionText||rule.name||rule.constructor.name])
   }}
   for(const sheet of document.styleSheets){try{walk(sheet.cssRules)}catch{}}
   return {media:Object.fromEntries(['(pointer:coarse)','(pointer:fine)','(any-pointer:coarse)','(orientation:landscape)','(max-height:500px) and (max-width:960px)','(max-width:360px)'].map(x=>[x,matchMedia(x).matches])),touchPoints:navigator.maxTouchPoints,inner:{width:innerWidth,height:innerHeight},computed:{height:style.height,width:style.width,minHeight:style.minHeight,minWidth:style.minWidth,boxSizing:style.boxSizing,transform:style.transform},matches}
  })
  console.error('CUPERTINO_TARGET_CASCADE '+JSON.stringify({label,cascade}))
 }
 assert.ok(r.width>=43.9&&r.height>=43.9,label+' below 44×44 CSS px '+JSON.stringify(r))
 assert.ok(r.left>=-1&&r.top>=-1&&r.right<=r.viewport.width+1&&r.bottom<=r.viewport.height+1,label+' clipped '+JSON.stringify(r))
 assert.ok(r.hit,label+' center obstructed (Dock/Island/toolbar/viewport) '+JSON.stringify(r))
 if(font)assert.ok(r.fontSize>=15.9,label+' touch form font below 16px '+JSON.stringify(r))
 return {label,...r}
}
const intersects=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y
async function settleWindow(win,v){
 const key=await win.getAttribute('data-win')
 assert.ok(key,'active window must retain its identity')
 const w=Math.min(floating.w,v.width),h=Math.min(floating.h,v.height)
 const fit={x:Math.min(floating.x,v.width-w),y:Math.min(floating.y,v.height-h),w,h}
 const phone=v.width<=650||v.height<=480
 const expected=phone?{x:0,y:0,width:v.width,height:v.height}:{x:fit.x,y:fit.y,width:fit.w,height:fit.h}
 // The resize event's React commit can lag CSS media-query changes. Require
 // the exact new inline fit AND the intended physical window rectangle before
 // capturing a baseline; neither an arbitrary sleep nor Dock action settles it.
 await page.waitForFunction(({key,v,fit,expected,phone})=>{
  const el=[...document.querySelectorAll('.window.active:not([hidden])[data-win]')].find(x=>x.dataset.win===key),dock=document.querySelector('#dock-shell')
  if(!el||!dock||innerWidth!==v.width||innerHeight!==v.height||dock.classList.contains('mobile-dock')!==phone)return false
  const inline={x:parseFloat(el.style.left),y:parseFloat(el.style.top),w:parseFloat(el.style.width),h:parseFloat(el.style.height)}
  if(!Object.entries(fit).every(([k,n])=>Math.abs(inline[k]-n)<0.001))return false
  const rect=el.getBoundingClientRect()
  return Object.entries(expected).every(([k,n])=>Math.abs(rect[k]-n)<0.05)
 },{key,v,fit,expected,phone},{timeout:10000}).catch(async error=>{const observed=await win.evaluate(el=>{const r=el.getBoundingClientRect(),dock=document.querySelector('#dock-shell');return {inline:[el.style.left,el.style.top,el.style.width,el.style.height],rect:{x:r.x,y:r.y,width:r.width,height:r.height},dock:dock?.className,viewport:[innerWidth,innerHeight]}});console.error('CUPERTINO_WINDOW_SETTLE '+JSON.stringify({fit,expected,phone,observed}));throw error})
 assert.equal(await win.getAttribute('data-win'),key)
 return key
}
async function shellGeometry(win,label,v){
 phase=label+' settle window geometry'
 const key=await settleWindow(win,v)
 phase=label+' shell geometry'
 const pill=page.locator('.island-pill'),header=win.locator(':scope > header'),handle=btn(page,'Show open windows'),dock=page.locator('#dock:not([hidden])')
 const original=await win.boundingBox()
 assert.ok(original,label+' missing window geometry')
 await measure(pill,label+' Island')
 assert.ok(!intersects(await header.boundingBox(),await pill.boundingBox()),label+' Island overlaps titlebar')
 const wasOpen=await dock.isVisible()
 if(!wasOpen){
  await measure(handle,label+' Dock handle')
  assert.ok(!intersects(await handle.boundingBox(),await pill.boundingBox()),label+' Dock handle overlaps Island')
  const dash=await handle.locator('.dock-handle-dash').boundingBox();assert.ok(dash&&dash.width>0,'Visible Dock dash must have geometry');assert.ok(await page.evaluate(({x,y})=>document.getElementById('dock-trigger').contains(document.elementFromPoint(x,y)),{x:dash.x+dash.width/2,y:dash.y+dash.height/2}),'Visible dash lies in real gesture target');await page.touchscreen.tap(dash.x+dash.width/2,dash.y+dash.height/2)
  await dock.waitFor()
 }
 await page.waitForFunction(()=>{
  const dock=document.querySelector('#dock-shell:has(#dock:not([hidden]))'),pill=document.querySelector('.island-pill'),island=document.querySelector('.dynamic-island')
  if(!dock||!pill||!island)return false
  const d=dock.getBoundingClientRect(),p=pill.getBoundingClientRect()
  return parseFloat(getComputedStyle(island).getPropertyValue('--island-dock-height'))>=d.height-1&&p.bottom<=d.top-6
 },null,{timeout:10000})
 await measure(pill,label+' Island with Dock')
 const shell=page.locator('#dock-shell'),d=await shell.boundingBox(),is=await pill.boundingBox()
 assert.ok(!intersects(d,is)&&is.y+is.height<=d.y-6,label+' Dock intersects Island')
 assert.equal(await win.getAttribute('data-win'),key,label+' Dock changed window identity')
 assert.deepEqual(await win.boundingBox(),original,label+' Dock resized window')
 const dockHits=await shell.evaluate(el=>{const d=el.getBoundingClientRect();return [...el.querySelectorAll('button')].flatMap(b=>{const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!r.width||!r.height||getComputedStyle(b).visibility==='hidden'||x<d.left||x>d.right||y<d.top||y>d.bottom)return [];const hit=document.elementFromPoint(x,y);return [{label:b.getAttribute('aria-label')||b.textContent,width:r.width,height:r.height,hit:!!hit&&(hit===b||b.contains(hit))}]})})
 assert.ok(dockHits.length>0,label+' no visible Dock controls')
 for(const hit of dockHits)assert.ok(hit.hit&&hit.width>=43.9&&hit.height>=43.9,label+' Dock target '+JSON.stringify(hit))
 if(!wasOpen)await btn(page.locator('#dock-shell'),'Hide open windows').click()
 assert.equal(await win.getAttribute('data-win'),key,label+' closing Dock changed window identity')
 assert.deepEqual(await win.boundingBox(),original,label+' closing Dock resized window')
}
async function assertTermGrid(v){
 const geometry=await page.locator('dialog[open].term-editor-dialog').evaluate(el=>{
  const rect=node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,client:node.clientWidth,scroll:node.scrollWidth,scrollLeft:node.scrollLeft,minWidth:getComputedStyle(node).minWidth,columns:getComputedStyle(node).gridTemplateColumns}}
  const body=el.querySelector('.term-editor-scroll'),form=el.querySelector('.term-editor-form'),text=el.querySelector('input[name=termText]'),extra=el.querySelector('.term-extra'),toolbar=el.querySelector('.editor-tools:not(.extra-tools)'),editor=el.querySelector('.term-extra .editor.tiptap')
  return {dialog:rect(el),form:rect(form),body:rect(body),text:rect(text),extra:rect(extra),toolbar:rect(toolbar),editor:rect(editor),editorPad:[parseFloat(getComputedStyle(editor).paddingLeft),parseFloat(getComputedStyle(editor).paddingRight)]}
 })
 const {dialog,form,body,text,extra,toolbar,editor,editorPad}=geometry
 const message='Terms dialog/grid clipping '+JSON.stringify({viewport:v,geometry})
 assert.ok(dialog.left>=v.left-1&&dialog.right<=v.width-v.right+1,message)
 for(const item of [form,body,text,extra,toolbar,editor])assert.ok(item.left>=dialog.left-1&&item.right<=dialog.right+1,message)
 assert.ok(text.left>=body.left-1&&text.right<=body.right+1,message)
 // Only the rich toolbar may scroll horizontally, not the form's field grid.
 assert.ok(body.scroll<=body.client+1&&Math.abs(body.scrollLeft)<=1,message)
 assert.ok(editorPad.every(n=>n<=10)&&editor.width>=extra.width-3,message+' Extra writing space')
}
async function assertCompactTerms(win,flash,expectedCount=2){
 const geometry=await win.locator('.term-list').evaluate(el=>{
  const rect=node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,scroll:node.scrollWidth,client:node.clientWidth}}
  const parent=el.closest('.term-scroll'),css=getComputedStyle(parent),available=parent.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)
  return {available,list:rect(el),cards:[...el.querySelectorAll('.term-card')].map(rect),date:rect(el.querySelector('.term-date')),columns:getComputedStyle(el).gridTemplateColumns}
 })
 const {available,list,cards,date}=geometry,message='Compact Terms geometry '+JSON.stringify({flash,geometry})
 assert.equal(cards.length,expectedCount,message)
 assert.ok(Math.abs(list.width-available)<=2&&Math.abs(cards[0].left-list.left)<=1,message)
 assert.ok(Math.abs(date.width-list.width)<=1,message)
 if(available>=(flash?350:480)){
  assert.ok(geometry.columns.split(' ').length>=2,message)
  if(cards.length>1)assert.ok(Math.abs(cards[0].top-cards[1].top)<=1&&cards[0].right<=cards[1].left,message)
 }else if(cards.length>1)assert.ok(cards[1].top>=cards[0].bottom-1,message)
 for(const card of cards) assert.ok(card.scroll<=card.client+1&&card.width<=(flash?340:440)+1,message)
}
async function assertConceptFields(win){
 const g=await win.locator('.concept-entry-fields').evaluate(el=>{
  const box=n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width}}
  const [text,topic,required]=[...el.children],editor=el.closest('.concept-entry-editor'),style=getComputedStyle(editor),width=editor.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
  return {width,text:box(text),topic:box(topic),memory:box(required),fieldset:box(el),scroll:el.scrollWidth,client:el.clientWidth}
 })
 const {width,text,topic,memory,fieldset}=g,message='Concept field geometry '+JSON.stringify(g)
 assert.ok(g.scroll<=g.client+1,message)
 assert.ok(topic.top>=text.bottom-1&&Math.abs(text.left-topic.left)<=1,message)
 if(width>=600){
  assert.ok(Math.abs(memory.top-text.top)<=1&&Math.abs(memory.bottom-topic.bottom)<=1&&memory.left>=text.right-1,message)
 }else assert.ok(memory.top>=topic.bottom-1&&Math.abs(memory.width-fieldset.width)<=2,message)
}
async function checks(label,controls,{win,flow=false,modal=false,sticky=false}={}){
 phase=label
 for(const v of viewports){
  await viewport(v)
  if(win&&!modal)await shellGeometry(win,label+' '+v.width,v)
  else if(win)await settleWindow(win,v)
  phase=label+' '+v.width
  if(modal)await assertTermGrid(v)
  if(label==='Concept editor')await assertConceptFields(win)
  if(flow){
   const back=btn(win,'Back to code')
   if(await back.isVisible()){await measure(back,'Back to code');await back.click()}
  }
  const measured=[];for(const [name,locator,opts] of controls){
   if(flow&&name==='Zoom out'){
    const show=btn(win,'Preview')
    if(await show.isVisible()){measured.push(await measure(show,'Show diagram preview'));await show.click()}
   }
   measured.push(await measure(locator,name,opts))
  }
  if(modal)await assertTermGrid(v)
  if(sticky){
   const form=win.locator('form.sticky-collection-form')
   const geometry=await form.evaluate(el=>{
    const fields=el.querySelector('.sticky-collection-fields.scroll'),footer=el.querySelector('.sticky-collection-actions')
    const rect=node=>{const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height}}
    return {fields:rect(fields),footer:rect(footer),scrollable:getComputedStyle(fields).overflowY,contentHeight:fields.scrollHeight,clientHeight:fields.clientHeight,footerOutside:footer.parentElement===el&&!fields.contains(footer),extraInside:fields.contains(el.querySelector('.editor-tools.basic-editor-tools'))}
   })
   assert.ok(geometry.footerOutside&&geometry.extraInside&&geometry.fields.bottom<=geometry.footer.top+1&&geometry.fields.height>44&&geometry.scrollable==='auto',label+' overlapping or clipped form regions '+JSON.stringify({viewport:v,geometry}))
   // Also recheck post-toolbar scroll. The footer cannot depend on which
   // formatting control was last revealed by native scrollIntoViewIfNeeded.
   await measure(btn(win,'Save sticky'),'Save sticky after formatting scroll')
   await measure(btn(win,'Cancel sticky'),'Cancel sticky after formatting scroll')
  }
  const layout=await page.evaluate(()=>({root:document.documentElement.scrollWidth,body:document.body.scrollWidth,width:innerWidth}))
  assert.ok(layout.root<=layout.width+1&&layout.body<=layout.width+1,label+' horizontal viewport overflow '+JSON.stringify(layout))
  results.push({editor:label,width:v.width,height:v.height,controls:measured.map(x=>({name:x.label,width:x.width,height:x.height,font:x.fontSize}))})
  console.log('CUPERTINO_COLLECTION_TARGETS '+JSON.stringify(results.at(-1)))
 }
}
async function assertCompactCollectionSearch(win,label){
 const open=btn(win,'Open '+label.toLowerCase()),input=win.getByRole('searchbox',{name:label,exact:true})
 await open.waitFor();assert.equal(await input.count(),0,label+' must start icon-only')
 await measure(open,label+' collapsed')
 const collapsed=await open.boundingBox();assert.ok(collapsed.width<=44.5,label+' collapsed width')
 await open.tap();await input.waitFor();assert.ok(await input.evaluate(el=>document.activeElement===el),label+' focused on expansion')
 const field=win.locator('.study-collection-search.expanded'),box=await field.boundingBox(),windowBox=await win.boundingBox()
 assert.ok(box.width<=280.5&&box.x>=windowBox.x-1&&box.x+box.width<=windowBox.x+windowBox.width+1,label+' bounded width '+JSON.stringify({box,windowBox}))
 await input.fill('தமிழ்');await input.press('Escape');await open.waitFor();assert.equal(await input.count(),0);assert.equal(await open.getAttribute('aria-description'),'Current filter: தமிழ்');assert.ok(await open.evaluate(el=>document.activeElement===el),label+' focus restored')
 await open.tap();await input.waitFor();assert.equal(await input.inputValue(),'தமிழ்');const clear=btn(win,'Clear '+label.toLowerCase());await measure(clear,label+' clear');await clear.tap();assert.equal(await input.inputValue(),'');await btn(win,'Close '+label.toLowerCase()).tap();await open.waitFor();assert.equal(await input.count(),0)
 console.log('COMPACT_COLLECTION_SEARCH '+JSON.stringify({label,viewport:page.viewportSize(),collapsed:collapsed.width,expanded:box.width}))
}
async function open(id,filename,kind){await viewport(viewports[1]);const tile=btn(page,filename+' — '+kind);await tile.waitFor();await tile.tap();const win=active(page,id);await win.waitFor();return win}
async function close(win){const key=await win.getAttribute('data-win');await win.locator('button[aria-label="Close window"]:visible').click();await page.locator('[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})}
async function richControls(scope,basic=false,images=true,tables=false){
 await scope.locator('.editor.tiptap[contenteditable=true]').waitFor()
 const toolbar=scope.getByRole('toolbar',{name:'Formatting'})
 if(basic){const labels=['Bold','Italic','Underline','Strikethrough','Text color palette','Highlight color palette','Quote','Checklist','Bullets','Numbered list',...(tables?['Table']:[])];assert.deepEqual((await toolbar.getByRole('button').evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label')))).filter(label=>!['Clear text color','Clear highlight'].includes(label)),labels,'Compact toolbar must expose only requested marks');assert.equal(await toolbar.locator('select,input').count(),3);assert.equal(await scope.locator('.extra-tools').count(),0);return [...labels.map(label=>['Sticky '+label,btn(toolbar,label)]),['Heading',toolbar.getByRole('combobox',{name:'Heading'}),{font:true}],['Text color',toolbar.locator('input[aria-label="Text color"]')],['Highlight color',toolbar.locator('input[aria-label="Highlight color"]')],...(images?[['Add image outside toolbar',btn(scope,'Insert image')]]:[])]}
 const more=btn(toolbar,'More formatting')
 if(await more.getAttribute('aria-expanded')==='false')await more.click()
 return [['Bold',btn(toolbar,'Bold')],['Text style',toolbar.getByRole('combobox',{name:'Text style'}),{font:true}],['Insert image',btn(toolbar,'Insert image')],['More formatting',more],['Find and replace',btn(scope,'Find and replace')],['Font size',scope.getByRole('combobox',{name:'Font size'}),{font:true}],['Text color',scope.locator('input[aria-label="Text color"]')]]
}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
 page=await context.newPage();page.setDefaultTimeout(45000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&(u.origin!==origin||!u.pathname.startsWith(prefix)))offsite.push(r.url())})
 await page.goto(url);await page.locator('#files').waitFor();assert.equal(await page.locator('#files [data-file-id]').count(),0)
 const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 fixture.assets.push({id:'flash-raster',name:'qa-flash-raster.png',mime:'image/png',data:red})
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'touch-fixture.json'))
 await activateVerifiedFixture(page);
 // The portable contract no longer restores device-only window geometry.
 // Assert the old archive positions were omitted, then put a deterministic
 // local rectangle in the fresh synthetic destination, not in the backup.
 // Reopen from IndexedDB exactly as a later same-device session would.
 const localGeometry=await page.evaluate(async positions=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  if(!pointer?.active?.name)throw Error('Verified synthetic activation missing')
  const db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer.active.name);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected synthetic database creation'))}})
  try{return await new Promise((ok,bad)=>{
   const tx=db.transaction('positions','readwrite'),store=tx.objectStore('positions'),count=store.count();let previous=-1
   count.onsuccess=()=>{previous=count.result;if(previous!==0){tx.abort();return}for(const pos of positions)store.put(pos)}
   tx.oncomplete=()=>ok({imported:previous,seeded:positions.length});tx.onabort=()=>bad(Error('Synthetic destination positions not empty: '+previous));tx.onerror=()=>bad(tx.error)
  })}finally{db.close()}
 },fixture.positions)
 assert.deepEqual(localGeometry,{imported:0,seeded:fixture.positions.length})
 console.log('CUPERTINO_DEVICE_LOCAL_GEOMETRY '+JSON.stringify(localGeometry))
 await page.reload();await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await btn(page,'QA Notes.notes — Notes File').waitFor()

 let win=await open('notes','QA Notes.notes','Notes File');await assertCompactCollectionSearch(win,'Search notes');await btn(win,'Open note QA note').click();await btn(win,'Edit note').click()
 // Actual Chromium resize emulates the visual space lost to a soft keyboard;
 // it does not claim to exercise a native Android/iOS keyboard.
 phase='Note keyboard resize, focus and explicit Save/Cancel'
 const phone={width:320,height:568,top:0,right:0,bottom:0,left:0}
 await viewport(phone)
 const editor=win.locator('.editor.tiptap[contenteditable=true]')
 await editor.waitFor()
 await editor.evaluate(el=>{el.focus({preventScroll:true});const range=document.createRange();range.selectNodeContents(el);range.collapse(false);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range)})
 await page.keyboard.insertText(' — தமிழ் விசைப்பலகை')
 const selection=()=>editor.evaluate(el=>{const sel=window.getSelection();return {focused:document.activeElement===el,text:el.textContent,anchor:sel?.anchorOffset,focus:sel?.focusOffset}})
 const before=await selection()
 assert.ok(before.focused&&before.text.endsWith('தமிழ் விசைப்பலகை'),'Tamil text and focus before shrink')
 await viewport({...phone,height:295})
 await page.waitForFunction(()=>{
  const el=document.querySelector('.window.active:not([hidden]) .editor.tiptap[contenteditable=true]'),sel=window.getSelection(),vv=window.visualViewport
  if(!el||document.activeElement!==el||!sel?.rangeCount||!el.contains(sel.focusNode))return false
  const r=sel.getRangeAt(0).getBoundingClientRect(),top=vv?.offsetTop??0,bottom=top+(vv?.height??innerHeight)
  return r.height>0&&r.top>=top-1&&r.bottom<=bottom+1
 })
 assert.deepEqual(await selection(),before,'resize must preserve focus, selection and Tamil text')
 await page.keyboard.insertText(' தொடர்ந்து')
 await viewport(phone)
 assert.ok((await selection()).text.endsWith('தமிழ் விசைப்பலகை தொடர்ந்து'),'typing continues after resize')
 await btn(win,'Save note').click();await btn(win,'Edit note').waitFor()
 await btn(win,'Edit note').click()
 await editor.waitFor();assert.ok((await editor.textContent()).endsWith('தமிழ் விசைப்பலகை தொடர்ந்து'),'manual Save survives reopening')
 // Leave focus on a non-editor control. A subsequent synthetic shrink/restore
 // must not steal it or alter the saved text.
 const title=win.getByRole('textbox',{name:'Note title'})
 await title.focus()
 await viewport({...phone,height:295});await viewport(phone)
 assert.ok(await title.evaluate(el=>document.activeElement===el),'non-editor focus retained')
 assert.ok((await editor.textContent()).endsWith('தமிழ் விசைப்பலகை தொடர்ந்து'),'non-editor resize preserves saved text')
 console.log('CUPERTINO_NOTE_KEYBOARD resize 320×568→295→568, Tamil caret and explicit Save passed')
 await checks('Note editor', [['Note title',win.getByRole('textbox',{name:'Note title'}),{font:true}],['Save note',btn(win,'Save note')],['Cancel note editing',btn(win,'Cancel note editing')],...await richControls(win)],{win})
 await btn(win,'Cancel note editing').click();await close(win)

 win=await open('terms','QA Terms.terms','Terms File');for(const v of viewports){await viewport(v);await shellGeometry(win,'Terms window '+v.width,v);await assertCompactCollectionSearch(win,'Search terms')
  await win.locator('.term-card').nth(1).waitFor();await assertCompactTerms(win,false)
  await win.getByRole('switch',{name:'Flashcard mode'}).check();await win.locator('.term-list-flash').waitFor();await assertCompactTerms(win,true)
  await win.getByRole('switch',{name:'Flashcard mode'}).uncheck();await win.locator('.term-list:not(.term-list-flash)').waitFor()
 }
 for(const width of [680,1280]){await viewport({width,height:800,top:0,right:0,bottom:0,left:0});await assertCompactCollectionSearch(win,'Search terms')}
 // Real 680px split window at 1360px desktop viewport (not merely viewport emulation).
 await viewport({width:1360,height:800,top:0,right:0,bottom:0,left:0})
 const h=await win.locator(':scope > header').boundingBox();assert.ok(h);await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(2,300,{steps:12});await page.mouse.up()
 await page.waitForFunction(()=>document.querySelector('.window.active[data-entry-id="terms"]')?.classList.contains('snapped-left'))
 const split=await win.boundingBox();assert.ok(Math.abs(split.width-680)<=1,JSON.stringify(split));await assertCompactCollectionSearch(win,'Search terms')
 await win.locator('.lights button[aria-label="Maximize / restore window"]').click();await page.waitForFunction(()=>!document.querySelector('.window.active[data-entry-id="terms"]')?.classList.contains('snapped'))
 // Exact wide-window repro: one result must remain a compact left-aligned card.
 await viewport({width:1365,height:768,top:0,right:0,bottom:0,left:0})
 await win.locator('.lights button[aria-label="Maximize / restore window"]').click()
 await page.locator('.window.maximized[data-entry-id="terms"]').waitFor()
 await (await collectionSearch(win,'Search terms')).fill(longQuestion)
 await win.locator('.term-card[data-card-id="long-term"]').waitFor()
 await win.locator('.term-card').nth(1).waitFor({state:'detached'})
 await assertCompactTerms(win,false,1)
 await win.getByRole('switch',{name:'Flashcard mode'}).check()
 await win.locator('.term-list-flash').waitFor()
 await assertCompactTerms(win,true,1)
 await win.getByRole('switch',{name:'Flashcard mode'}).uncheck()
 await (await collectionSearch(win,'Search terms')).fill('')
 await win.locator('.term-card').nth(1).waitFor()
 await win.locator('.lights button[aria-label="Maximize / restore window"]').click()
 await viewport(viewports[1]);await btn(win,'Add term').click()
 const term=page.getByRole('dialog',{name:'Add term'});await term.waitFor()
 await term.getByRole('textbox',{name:'Text',exact:true}).fill('தமிழ் term');await term.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('தமிழ் memory')
 for(const name of ['Look up (online)','AI Prompt','Meaning','Examples','Synonyms','Antonyms'])assert.equal(await btn(term,name).count(),1,'Terms retains '+name)
 await checks('Terms editor',[['Close term editor',btn(term,'Close term editor')],['Minimize Terms window',btn(term,'Minimize Terms window')],['Term Text',term.getByRole('textbox',{name:'Text',exact:true}),{font:true}],['Term Meaning',term.getByRole('textbox',{name:'Meaning',exact:true}),{font:true}],['Term Memory Trick',term.getByRole('textbox',{name:'Memory Trick',exact:true}),{font:true}],['Meaning chip',btn(term,'Meaning')],['Save term',btn(term,'Save')],['Cancel term',btn(term,'Cancel')],...await richControls(term,true,false,true)],{win,modal:true})
 assert.equal(await btn(term,'Insert image').count(),0,'Terms has no explicit image insertion control')
 phase='Terms compact dictionary at 320px'
 await viewport(viewports[0]);await settleWindow(win,viewports[0]);await term.getByRole('textbox',{name:'Text',exact:true}).fill('test term')
 // Local synthetic suggestion, not a real provider request. Assert bounded
 // reading surface and all three keyboard/touch actions in the live dialog.
 await page.evaluate(()=>{const original=window.fetch;window.fetch=(input,init)=>String(input).startsWith('https://api.dictionaryapi.dev/')?Promise.resolve(Response.json([{meanings:[{definitions:[{definition:'Readable dictionary definition. '.repeat(25),example:'A synthetic example',synonyms:['sample'],antonyms:['real']}]}]}])):original(input,init)})
 await btn(term,'Look up (online)').tap();const suggestion=term.locator('.term-lookup-result');await suggestion.waitFor()
 const geometry=await suggestion.evaluate(el=>{const content=el.querySelector('.term-lookup-content'),r=el.getBoundingClientRect(),p=content.getBoundingClientRect(),s=getComputedStyle(content);return {card:r.height,content:p.height,scroll:content.scrollHeight,overflow:s.overflowY,select:s.userSelect,width:r.width,doc:el.closest('.term-editor-scroll').clientWidth}})
 assert.ok(geometry.content<=162&&geometry.scroll>geometry.content&&geometry.card<=300&&geometry.width<=geometry.doc&&geometry.overflow==='auto'&&geometry.select==='text','Compact dictionary geometry '+JSON.stringify(geometry))
 await measure(btn(term,'Use in Meaning (dictionary definition)'),'Dictionary meaning');await measure(btn(term,'Add to Extra (dictionary details)'),'Dictionary extra');await measure(btn(term,'Dismiss dictionary suggestion'),'Dictionary dismiss')
 await btn(term,'Dismiss dictionary suggestion').tap();await suggestion.waitFor({state:'detached'});assert.equal(await term.getByRole('textbox',{name:'Text',exact:true}).inputValue(),'test term')
 await btn(term,'Cancel').click();await btn(term,'Discard').click();await term.waitFor({state:'hidden'})
 phase='Terms long-text tablet motion, details raster and native keyboard'
 await viewport(viewports[3]);await settleWindow(win,viewports[3]);await (await collectionSearch(win,'Search terms')).fill(longQuestion)
 await win.getByRole('switch',{name:'Flashcard mode'}).check()
 await win.locator('[data-card-id="long-term"] .term-paper[data-side=question]').waitFor()
 await verifyFlashcardMotion(page,win,longQuestion,fullAnswer,false,{card:win.locator('[data-card-id="long-term"]'),memory:longMemory,detailsLabel:'Show all details for '+longQuestion})
 await close(win)

 win=await open('concepts','QA Concepts.concept','Concept File');await assertCompactCollectionSearch(win,'Search concepts');await btn(win,'Edit QA concept').click()
 await win.locator('.concept-entry-fields').waitFor();assert.equal(await win.locator('.term-lookup,.term-lookup-result,.term-extra-chips').count(),0,'Concepts is manual-only');for(const name of ['Look up (online)','AI Prompt','Insert Definition in Extra','Insert Examples in Extra','Insert Synonyms in Extra','Insert Antonyms in Extra'])assert.equal(await btn(win,name).count(),0,'Concepts must not show '+name)
 console.log('CONCEPT_MANUAL_ONLY_TERMS_RETAINS_LOOKUP_PROMPT_CHIPS')
 await checks('Concept editor',[['Concept title',win.getByRole('textbox',{name:'Concept text'}),{font:true}],['Concept topic',win.getByRole('combobox',{name:'Concept topic',exact:true}),{font:true}],['Back to concepts',btn(win,'Back to concepts')],['Delete concept',btn(win,'Delete concept')],['Save concept',btn(win,'Save')],['Cancel concept edit',btn(win,'Cancel concept edit')],...await richControls(win,true,false,true)],{win})
 assert.equal(await btn(win,'Insert image').count(),0,'Concept Extra has no explicit image insertion control')
 await measure(btn(win,'Cancel concept edit'),'Concept Cancel before pointer interaction');await btn(win,'Cancel concept edit').click();await btn(win,'Edit QA concept').waitFor()
 phase='Concept long-text tablet motion, details raster and native keyboard'
 await viewport(viewports[3]);await settleWindow(win,viewports[3]);await (await collectionSearch(win,'Search concepts')).fill(longQuestion)
 await win.getByRole('switch',{name:'Flashcard mode'}).check()
 // Playwright's has locator starts at each candidate card, not the document.
 // The active-window ancestor is already scoped by win and must not be in has.
 const longConcept=win.locator('.collection-concept-card').filter({has:btn(page,'Edit '+longQuestion)})
 await longConcept.waitFor()
 assert.equal(await longConcept.count(),1,'Exactly one concept card matches the full bilingual question')
 await longConcept.locator('.collection-turn-face[data-side=question]').waitFor()
 await verifyFlashcardMotion(page,win,longQuestion,fullAnswer,false,{card:longConcept,faceSelector:'.collection-turn-face',flipSelector:'.collection-flip',memory:longMemory,detailsLabel:'Concept details: '+longQuestion,concept:true})
 await close(win)

 win=await open('flows','QA Flows.flowchart','Flowchart File');await assertCompactCollectionSearch(win,'Search flowcharts');await btn(win,'Open QA diagram').click();await btn(win,'Edit flowchart').click()
 await win.locator('.flowchart-diagram').waitFor()
 await checks('Flowchart editor',[['Flowchart title',win.getByRole('textbox',{name:'Flowchart title'}),{font:true}],['Flowchart code',win.getByRole('textbox',{name:'Flowchart code'}),{font:true}],['Zoom out',btn(win,'Zoom out diagram')],['Zoom in',btn(win,'Zoom in diagram')],['Fit diagram',btn(win,'Fit diagram to width')],['SVG',btn(win,'Export diagram SVG')],['PNG',btn(win,'Export diagram PNG')],['Save flowchart',btn(win,'Save')],['Cancel flowchart',btn(win,'Cancel flowchart edit')]],{win,flow:true})
 await measure(btn(win,'Cancel flowchart edit'),'Flowchart Cancel before pointer interaction');await btn(win,'Cancel flowchart edit').click();await btn(win,'Edit flowchart').waitFor();await close(win)

 win=await open('stickies','QA Stickies.sticky','Sticky File');await assertCompactCollectionSearch(win,'Search sticky notes');await btn(win,'Edit sticky: QA sticky').click();assert.equal(await win.getByRole('textbox',{name:'Sticky title'}).count(),0)
 await checks('Sticky editor',[['Sticky yellow',btn(win,'yellow sticky colour')],['Save sticky',btn(win,'Save sticky')],['Cancel sticky',btn(win,'Cancel sticky')],...await richControls(win,true)],{win,sticky:true})
 await btn(win,'Cancel sticky').click();await close(win)

 assert.deepEqual(errors,[]);assert.deepEqual(offsite,[]);assert.equal(results.length,20)
 console.log('PASS_CUPERTINO_COLLECTION_TARGETS '+JSON.stringify({checks:results.length,controls:results.reduce((n,r)=>n+r.controls.length,0),device:'Chromium touch emulation, not physical devices'}))
}catch(error){console.error('FAIL_CUPERTINO_COLLECTION_TARGETS '+JSON.stringify({phase,error:String(error?.stack||error),errors,offsite,checks:results.length}));process.exitCode=1}
finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
