import {openNewFiles,openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
/** Actual Chromium safe-area overlay and manual-save gate, synthetic data only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const bounds=async locator=>{await locator.waitFor();const r=await locator.boundingBox();assert.ok(r);return r}
const intersect=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y
// The normal control must look like a horizontal, legible themed capsule
// instead of the previous idle mobile circle. Tight inline editors are tested
// separately below, where the hit target stays 44px but the visible shape is
// inset vertically.
async function islandScreenshot(page,label){
 const dir=process.env.STUDY_ISLAND_SCREENSHOTS
 if(!dir)return
 const path=resolve(dir);await mkdir(path,{recursive:true})
 await page.screenshot({path:join(path,'island-'+label+'.png')})
}
async function assertCapsule(pill,phase){
 const visual=await pill.evaluate(el=>{
  const r=el.getBoundingClientRect(),style=getComputedStyle(el),summary=el.querySelector('.island-summary'),face=el.querySelector('.island-idle-cat'),faceRect=face?.getBoundingClientRect()
  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),pseudo=getComputedStyle(el,"::before"),inset=pseudo.content!=="none"&&pseudo.content!=="normal"&&pseudo.position==="absolute"
  return {width:r.width,height:r.height,visualHeight:inset?r.height-parseFloat(pseudo.top)-parseFloat(pseudo.bottom):r.height,bg:inset?pseudo.backgroundColor:style.backgroundColor,color:style.color,radius:inset?pseudo.borderTopLeftRadius:style.borderTopLeftRadius,summary:summary?.textContent,summaryVisible:!!(summary&&getComputedStyle(summary).display!=='none'),idleFace:!!(faceRect&&faceRect.width>0&&faceRect.height>0&&el.getAttribute('aria-label')==='Dynamic Island: Focus'&&face.getAttribute('aria-hidden')==='true'),hit:!!hit&&el.contains(hit),chevrons:el.querySelectorAll('.island-chevron').length}
 })
 assert.ok(visual.width/visual.height>=1.6&&visual.hit&&(visual.summaryVisible||visual.idleFace)&&visual.chevrons===0,phase+' capsule '+JSON.stringify(visual))
 const rgb=value=>value.match(/\d+/g)?.slice(0,3).map(Number)||[]
 const bg=rgb(visual.bg),ink=rgb(visual.color)
 const luminance=([r,g,b])=>[r,g,b].map(n=>n/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
 assert.ok(bg.length===3,phase+' opaque capsule '+JSON.stringify(visual))
 assert.ok((Math.max(luminance(ink),luminance(bg))+.05)/(Math.min(luminance(ink),luminance(bg))+.05)>=4.5,phase+' legibility '+JSON.stringify(visual))
 assert.ok(parseFloat(visual.radius)>=visual.visualHeight/2,phase+' rounded capsule '+JSON.stringify(visual))
}
async function assertSlimPhoneHome(page,pill){
 const results=[]
 for(const [width,height,L,R,T,B] of [[320,780,0,0,0,0],[390,844,0,0,0,0],[568,320,110,8,12,22]]){
  await page.setViewportSize({width,height});await page.evaluate(({L,R,T,B})=>{for(const [k,v] of Object.entries({left:L,right:R,top:T,bottom:B}))document.documentElement.style.setProperty('--safe-'+k,v+'px')},{L,R,T,B})
  const geometry=await pill.evaluate(el=>{
   const r=el.getBoundingClientRect(),p=getComputedStyle(el,'::before'),s=getComputedStyle(el)
   const hit=(x,y)=>el.contains(document.elementFromPoint(x,y))
   return {hover:el.matches(':hover'),x:r.x,y:r.y,width:r.width,height:r.height,paintedHeight:r.height-parseFloat(p.top)-parseFloat(p.bottom),bg:p.backgroundColor,ink:s.color,body:s.backgroundColor,hitTop:hit(r.x+r.width/2,r.y+2),hitBottom:hit(r.x+r.width/2,r.bottom-2)}
  })
  assert.ok(geometry.width>=100&&geometry.width<=116&&geometry.height>=44&&geometry.paintedHeight>=27&&geometry.paintedHeight<=32&&geometry.body==='rgba(0, 0, 0, 0)'&&geometry.hitTop&&geometry.hitBottom,JSON.stringify(geometry))
  // Real touch taps can latch the native browser's :hover until another
  // gesture. Both intentionally authored states must stay exactly dark,
  // opaque and readable; the untouched first sample must be resting.
  if(width===320)assert.equal(geometry.hover,false,'untouched idle pill is not resting')
  assert.equal(geometry.bg,geometry.hover?'rgb(37, 37, 39)':'rgb(17, 17, 19)',JSON.stringify(geometry))
  assert.equal(geometry.ink,geometry.hover?'rgb(255, 255, 255)':'rgb(245, 245, 247)',JSON.stringify(geometry))
  assert.ok(Math.abs(geometry.x+geometry.width/2-(width+L-R)/2)<=1&&geometry.y>=T&&geometry.y+geometry.height<=T+55,JSON.stringify(geometry))
  // Actual touch in the transparent upper margin must toggle the same control.
  await page.touchscreen.tap(geometry.x+geometry.width/2,geometry.y+2)
  await page.getByRole('region',{name:'Activity and focus timer'}).waitFor()
  await pill.tap();await page.getByRole('region',{name:'Activity and focus timer'}).waitFor({state:'hidden'})
  await islandScreenshot(page,'slim-'+width)
  results.push({viewport:{width,height,L,R,T,B},...geometry})
 }
 console.log('SLIM_PHONE_NOTCH_GEOMETRY '+JSON.stringify(results))
 await page.setViewportSize({width:320,height:780});await page.evaluate(()=>{for(const k of ['left','right','top','bottom'])document.documentElement.style.setProperty('--safe-'+k,'0px')})
}
async function assertIntegratedIsland(page,phase){
 const layout=await page.evaluate(()=>{
  const host=document.querySelector('.dynamic-island.expanded'),pill=host.querySelector('.island-pill'),panel=host.querySelector('.island-panel')
  const read=el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,bg:s.backgroundColor,shadow:s.boxShadow,radius:parseFloat(s.borderTopLeftRadius)}}
  return {host:read(host),pill:read(pill),panel:read(panel),gap:parseFloat(getComputedStyle(host).gap),direction:getComputedStyle(host).flexDirection,viewport:{width:innerWidth,height:innerHeight}}
 })
 const {host,pill,panel}=layout
 assert.ok(host.radius>=20&&layout.gap===0&&host.shadow!=='none',phase+' one shell '+JSON.stringify(layout))
 assert.ok([pill,panel].every(x=>x.bg==='rgba(0, 0, 0, 0)'&&x.shadow==='none'&&Math.abs(x.x-host.x)<=1&&Math.abs(x.right-host.right)<=1),phase+' no separate box '+JSON.stringify(layout))
 const adjacent=layout.direction==='column-reverse'?Math.abs(panel.bottom-pill.y):Math.abs(pill.bottom-panel.y)
 assert.ok(adjacent<=1&&host.x>=0&&host.right<=layout.viewport.width+1&&host.y>=-1&&host.bottom<=layout.viewport.height+1,phase+' continuous safe extent '+JSON.stringify(layout))
 return layout
}
// Use the actual Appearance dialog, not synthetic CSS overrides. The default
// System theme must follow both color schemes; all seven named themes must
// give the capsule, panel, active mode and Start button one coherent palette.
async function assertIslandThemes(page,pill){
 const themes=[
  ['System','light','#f2f2f5','#fafafa','#285d93'],
  ['System','dark','#151517','#1c1c1e','#285d93'],
  ['Light','light','#f2f2f5','#fafafa','#285d93'],
  ['Dark','dark','#151517','#1c1c1e','#285d93'],
  ['Focus','dark','#292923','#22221e','#f3d36c'],
  ['Retro','light','#fff3de','#fff9e8','#f8cc69'],
  ['Sketch','light','#f4f4f2','#fff','#202020'],
  ['Notebook','light','#f7edda','#fffdf4','#995125'],
  ['Index Cards','light','#f4eee1','#fffdf4','#31588c'],
  ['Sepia','light','#eee1cb','#fff5e2','#1458a9']
 ]
 const rgb=value=>value.match(/\d+/g)?.slice(0,3).map(Number)||[]
 const expected=value=>{let h=value.slice(1);if(h.length===3)h=[...h].map(c=>c+c).join('');return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16))}
 const lum=rgb=>rgb.map(n=>n/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
 const ratio=(a,b)=>{const x=lum(rgb(a)),y=lum(rgb(b));return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
 const panel=page.getByRole('region',{name:'Activity and focus timer'})
 async function selectTheme(name){
  await openDesktopActions(page);await openSettingsTile(page,'Themes')
  const dialog=page.locator('dialog[open]'),radio=dialog.locator('input[name=theme][value='+JSON.stringify(name)+']')
  if(await radio.count())await radio.check();else await dialog.locator('select[name=theme]').selectOption(name)
  await btn(dialog,'Apply').click();await dialog.waitFor({state:'hidden'});await closeSettingsWindow(page);await page.waitForFunction(v=>document.documentElement.dataset.theme===v,name)
 }
 await page.setViewportSize({width:390,height:844})
 for(const [name,scheme,surface,material,accent] of themes){
  await page.emulateMedia({colorScheme:scheme});await selectTheme(name);await assertCapsule(pill,name+' '+scheme+' idle')
  await pill.tap();await panel.waitFor();await assertIntegratedIsland(page,name+' Home integrated')
  const styles=await page.evaluate(()=>{
   const read=el=>{const s=getComputedStyle(el);return {fg:s.color,bg:s.backgroundColor,border:s.borderTopColor}}
   const panel=document.querySelector('.island-panel'),pill=document.querySelector('.island-pill')
   return {pill:read(pill),surface:read(document.querySelector('.dynamic-island.expanded')),muted:read(panel.querySelector('.island-unsaved p')),active:read(panel.querySelector('.island-modes button[aria-pressed=true]')),start:read(panel.querySelector('button[aria-label="Start timer"]')),count:read(panel.querySelector('.island-count')),field:read(panel.querySelector('.island-modes'))}
  })
  assert.deepEqual(rgb(styles.surface.bg),expected(material),name+' panel material '+JSON.stringify(styles))
  assert.deepEqual(rgb(styles.start.bg),expected(accent),name+' start accent '+JSON.stringify(styles))
  assert.deepEqual(rgb(styles.active.bg),expected(accent),name+' active mode accent '+JSON.stringify(styles))
  // A touch tap can leave hover active, so check the resting capsule after
  // pointer movement, or use the identical theme token for the normal state.
  const surfaceToken=await pill.evaluate(el=>getComputedStyle(el).getPropertyValue('--island-surface').trim())
  assert.equal(surfaceToken.toLowerCase(),surface,name+' capsule palette')
  const ratios=[ratio(styles.pill.fg,styles.surface.bg),ratio(styles.surface.fg,styles.surface.bg),ratio(styles.muted.fg,styles.surface.bg),ratio(styles.start.fg,styles.start.bg),ratio(styles.active.fg,styles.active.bg),ratio(styles.count.fg,styles.count.bg)]
  assert.ok(Math.min(...ratios)>=4.5,name+' themed Island contrast '+JSON.stringify({styles,ratios}))
  if(['Retro','Dark','Notebook','Sepia'].includes(name))await islandScreenshot(page,'390-theme-'+name.toLowerCase())
  console.log('ISLAND_THEME_VERIFIED '+JSON.stringify({name,scheme,minimumTextContrast:Math.min(...ratios),styles}))
  await pill.tap();await panel.waitFor({state:'hidden'})
 }
 await page.emulateMedia({colorScheme:'light'});await selectTheme('System');await page.setViewportSize({width:320,height:780})
}
async function assertReachable(control,phase){
 await control.scrollIntoViewIfNeeded()
 const hit=await control.evaluate(el=>{
  const rect=node=>{if(!node)return null;const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}}
  const r=rect(el),point=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),form=el.closest('form')
  return {ok:!!point&&(point===el||el.contains(point)),label:el.getAttribute('aria-label')||el.textContent,control:r,
   hit:point&&{tag:point.tagName,id:point.id,className:String(point.className),aria:point.getAttribute('aria-label'),rect:rect(point)},
   island:rect(document.querySelector('.island-pill')),dockHandle:rect(document.querySelector('#dock-trigger')),footer:rect(el.closest('.sticky-collection-actions,.collection-editor-actions')),
   scroll:form&&{top:form.scrollTop,height:form.clientHeight,fullHeight:form.scrollHeight},viewport:{width:innerWidth,height:innerHeight}}
 })
 assert.ok(hit.ok,phase+' control intercepted '+JSON.stringify(hit))
}
async function assertDockClear(page,phase){
 const actual=await page.evaluate(()=>{
  const island=document.querySelector('.dynamic-island'),pill=island?.querySelector('.island-pill'),dock=document.querySelector('#dock-shell:has(#dock:not([hidden]))')
  const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}}
  const hit=el=>{const r=rect(el),target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {rect:r,label:el.getAttribute('aria-label'),hit:target?.getAttribute('aria-label')||target?.className,ok:!!target&&(el===target||el.contains(target))}}
  return {pill:hit(pill),dock:rect(dock),measured:parseFloat(getComputedStyle(island).getPropertyValue('--island-dock-height')),bottom:getComputedStyle(island).bottom,controls:[...dock.querySelectorAll('button')].filter(b=>{const r=rect(b),d=rect(dock);return r.width>0&&r.height>0&&r.x+r.width/2>=d.x&&r.x+r.width/2<=d.x+d.width}).map(hit),viewport:{width:innerWidth,height:innerHeight}}
 })
 assert.ok(!intersect(actual.pill.rect,actual.dock),phase+' visible Dock overlaps Island '+JSON.stringify(actual))
 assert.ok(actual.pill.rect.y+actual.pill.rect.height<=actual.dock.y-6,phase+' insufficient Dock gap '+JSON.stringify(actual))
 assert.ok(actual.measured>=actual.dock.height-1,phase+' Dock height measurement not applied '+JSON.stringify(actual))
 assert.ok(actual.pill.ok&&actual.controls.every(x=>x.ok),phase+' control interception '+JSON.stringify(actual))
 return actual
}
async function assertHeaderClear(win,pill,phase){
 const titlebar=win.locator(':scope > header')
 const header=await bounds(titlebar),island=await bounds(pill)
 assert.ok(!intersect(header,island),phase+' pill overlaps titlebar '+JSON.stringify({header,island}))
 const targets=titlebar.locator('strong,button:visible')
 for(const control of await targets.all()){
  const hit=await control.evaluate(el=>{const r=el.getBoundingClientRect(),point=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:!!point&&(point===el||el.contains(point)),label:el.getAttribute('aria-label')||el.textContent,hit:point?.className}})
  assert.ok(hit.ok,phase+' titlebar control intercepted '+JSON.stringify(hit))
 }
}


// Two actual dirty collections deliberately share both file and note names.
// Only the folder path and exact owner id distinguish the direct actions.
async function verifyDirectUnsavedList(page,touch,viewports){
 const pill=page.locator('.island-pill'),panel=page.getByRole('region',{name:'Activity and focus timer'}),list=panel.getByRole('list',{name:'Unsaved draft list'})
 const trigger=async control=>touch?control.tap():control.click()
 const rowAction=async control=>{if(touch)await control.tap();else{await control.focus();assert.ok(await control.evaluate(el=>document.activeElement===el),'direct row keyboard focus');await control.press('Enter')}}
 const create=async(scope,kind,name)=>{
  if(scope===page)await openDesktopActions(page);else await trigger(btn(scope,'Create item'))
  await trigger(page.getByRole('menuitem',{name:await openNewFiles(page,kind),exact:true}))
  const dialog=page.locator('dialog[open]');await dialog.locator('input[name=name]').fill(name);await trigger(btn(dialog,'Create'));await dialog.waitFor({state:'hidden'})
 }
 const active=()=>page.locator('.window.active:not([hidden])')
 const nested=async(folder,body)=>{
  await create(page,'New Folder',folder);const tile=btn(page,folder+' — Folder');await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()
  await page.waitForFunction(name=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===name,folder)
  await create(active(),'New Notes File (.notes)','Shared')
  await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Shared.notes')
  const key=await active().getAttribute('data-win'),win=page.locator('[data-win='+JSON.stringify(key)+']'),id=await win.getAttribute('data-entry-id')
  await trigger(btn(win,'New note'));await win.getByRole('textbox',{name:'Note title',exact:true}).fill('Same note');await win.locator('.editor.tiptap').fill(body)
  await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('unsaved'))
  return {id,win,folder,label:'Shared.notes · Same note — Desktop / '+folder,body}
 }
 const readState=ids=>page.evaluate(async ids=>{
  const read=async(name,store)=>{if(!(await indexedDB.databases()).some(x=>x.name===name))return [];const db=await new Promise((r,j)=>{const a=indexedDB.open(name);a.onsuccess=()=>r(a.result);a.onerror=()=>j(a.error);a.onupgradeneeded=()=>{a.transaction.abort();j(Error('Unexpected database creation'))}});try{return await new Promise((r,j)=>{const q=db.transaction(store,'readonly').objectStore(store).getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)})}finally{db.close()}}
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),entries=await read(pointer?.active.name||'study-desktop','entries'),drafts=await read('study-desktop-recovery-v1','drafts')
  return {children:ids.map(id=>entries.filter(row=>row.parentId===id&&!row.trash).map(r=>({name:r.name,html:r.html}))),drafts:ids.map(id=>drafts.filter(row=>row.ownerId===id).map(r=>({title:r.title,html:r.html})))}
 },ids)
 const until=async(fn,label)=>{const end=Date.now()+20000;while(Date.now()<end){const result=await fn();if(result)return result;await new Promise(r=>setTimeout(r,50))}throw Error('Timed out '+label)}
 const a=await nested('Island A','First draft தமிழ்')
 // Show Desktop without closing or committing the first manual editor.
 if(touch)await trigger(btn(a.win,'Minimize window'));else await trigger(btn(page.locator('#dock-shell'),'Show desktop'))
 await a.win.waitFor({state:'hidden'});const b=await nested('Island B','Second draft தமிழ்')
 await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('2 unsaved'))
 const ids=[a.id,b.id];assert.notEqual(a.id,b.id)
 const before=await until(async()=>{const data=await readState(ids);return data.drafts.every(x=>x.length===1)&&data},'both real recovery checkpoints')
 assert.deepEqual(before.children,[[],[]]);assert.match(before.drafts[0][0].html,/First draft தமிழ்/);assert.match(before.drafts[1][0].html,/Second draft தமிழ்/)
 await trigger(pill);await list.waitFor()
 const rows=()=>list.getByRole('listitem')
 assert.equal(await list.locator('select').count(),0);assert.equal(await panel.getByRole('combobox').count(),0)
 for(const {width,height} of viewports){
  await page.setViewportSize({width,height});await page.waitForFunction(v=>innerWidth===v.width&&innerHeight===v.height,{width,height});await list.waitFor()
  assert.equal(await rows().count(),2);assert.match(await rows().first().innerText(),/Shared.notes/);await assertIntegratedIsland(page,'direct unsaved '+width)
  const geometry=await list.evaluate(el=>({height:el.getBoundingClientRect().height,overflow:getComputedStyle(el).overflowY,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}));assert.ok(geometry.height<=169&&geometry.overflow==='auto'&&geometry.scrollWidth<=geometry.clientWidth+1,JSON.stringify(geometry))
  for(const row of [a,b])for(const verb of ['Open','Save']){const control=btn(list,verb+' '+row.label);await control.scrollIntoViewIfNeeded();const r=await bounds(control);assert.ok(r.width>=(touch?44:30)&&r.height>=(touch?44:30));await assertReachable(control,verb+' '+row.folder+' '+width)}
  await btn(panel,'Start timer').scrollIntoViewIfNeeded();assert.ok(await btn(panel,'Start timer').isVisible());console.log('DIRECT_UNSAVED_LIST_GEOMETRY '+JSON.stringify({width,height,touch,geometry}))
 }
 // Open the exact first owner and leave both untouched; then save only it.
 await rowAction(btn(list,'Open '+a.label));await list.waitFor({state:'detached'});await a.win.waitFor({state:'visible'});assert.match(await a.win.locator('.editor.tiptap').innerText(),/First draft தமிழ்/);assert.deepEqual((await readState(ids)).children,[[],[]])
 await trigger(pill);await rowAction(btn(list,'Save '+a.label));await btn(a.win,'Edit note').waitFor();await list.waitFor();await btn(list,'Save '+a.label).waitFor({state:'detached'});assert.equal(await rows().count(),1);assert.equal(await btn(list,'Open '+b.label).count(),1)
 const middle=await until(async()=>{const data=await readState(ids);return data.children[0].length===1&&data.drafts[0].length===0&&data},'first commit and recovery cleanup')
 assert.match(middle.children[0][0].html,/First draft தமிழ்/);assert.deepEqual(middle.children[1],[]);assert.deepEqual(middle.drafts[1],before.drafts[1])
 await rowAction(btn(list,'Open '+b.label));await b.win.waitFor({state:'visible'});assert.match(await b.win.locator('.editor.tiptap').innerText(),/Second draft தமிழ்/)
 await trigger(pill);await rowAction(btn(list,'Save '+b.label));await btn(b.win,'Edit note').waitFor();await page.waitForFunction(()=>document.querySelector('.island-unsaved')?.textContent.includes('No unsaved files.'))
 const after=await until(async()=>{const data=await readState(ids);return data.children.every(x=>x.length===1)&&data.drafts.every(x=>x.length===0)&&data},'both explicit saves')
 assert.match(after.children[0][0].html,/First draft தமிழ்/);assert.match(after.children[1][0].html,/Second draft தமிழ்/)
 console.log('DIRECT_UNSAVED_LIST_NATIVE '+JSON.stringify({touch,viewports,exactOpen:true,exactSave:true,recoveryRetained:true,firstOnly:true,keyboard:!touch,committed:[1,1]}))
 // Leave no dirty editor or expanded overlay for the existing backup gate.
 if(await panel.isVisible())await trigger(pill)
 for(const win of [b.win,a.win]){if(!await win.isVisible()){const dock=page.locator('#dock');if(!await dock.isVisible())await trigger(btn(page,'Show open windows'));const target=await win.getAttribute('data-win');const item=dock.locator('[data-dock-key='+JSON.stringify(target)+']');if(await item.count())await trigger(item);else{const matches=dock.getByRole('button',{name:'Show Shared.notes',exact:true});await trigger(matches.first())}}await win.waitFor({state:'visible'});await trigger(win.locator('header button[aria-label="Close window"]:visible'))}
 // Remaining folder windows are clean, so minimize them all before desktop context use.
 const home=btn(page.locator('#dock-shell'),'Show desktop');if(await home.isVisible())await trigger(home);else if(await active().count())await trigger(active().locator('header button[aria-label="Minimize window"]:visible'))
}

try{
 browser=await chromium.launch({headless:true})
 context=await browser.newContext({viewport:{width:320,height:780},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',acceptDownloads:true})
 await context.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}));const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 const pill=page.locator('.island-pill');await pill.waitFor();const homePill=await bounds(pill);assert.ok(homePill.height>=44);assert.ok(Math.abs(homePill.x+homePill.width/2-160)<=1,'mobile Home pill not centered');assert.ok(homePill.y<16);await assertCapsule(pill,'mobile Home idle');assert.equal(await pill.locator('.island-task-count').count(),0);await islandScreenshot(page,'320-home-idle');await assertSlimPhoneHome(page,pill);await assertIslandThemes(page,pill)
 await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New Notes File (.notes)'),exact:true}).click()
 const dialog=page.locator('dialog[open]');await dialog.locator('input[name=name]').fill('Island QA');await btn(dialog,'Create').click();await dialog.waitFor({state:'hidden'})
 const win=page.locator('.window.active:not([hidden])');await win.waitFor();const windowBefore=await bounds(win),before=await bounds(pill)
 await assertHeaderClear(win,pill,'mobile idle');await assertCapsule(pill,'mobile window idle');await islandScreenshot(page,'320-window-idle')
 await btn(win,'New note').click();await win.getByRole('textbox',{name:'Note title',exact:true}).fill('தமிழ் draft')
 await win.locator('.editor.tiptap').fill('தமிழ் local draft')
 await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('1 unsaved'));assert.equal(await pill.locator('.island-idle-cat').count(),0,'Dirty status must not display idle animation')
 await assertHeaderClear(win,pill,'mobile dirty');await assertCapsule(pill,'mobile window dirty');await assertReachable(btn(win,'Save note'),'Notes Save');await assertReachable(btn(win,'Cancel note editing'),'Notes Cancel')
 const dockHandle=btn(page,'Show open windows');await assertReachable(dockHandle,'center Dock handle');assert.ok(!intersect(await bounds(pill),await bounds(dockHandle)))
 await dockHandle.click();const dock=page.locator('#dock');await dock.waitFor();await assertDockClear(page,'portrait open Dock')
 await page.setViewportSize({width:568,height:320});await page.evaluate(()=>{for(const [side,value] of Object.entries({left:110,right:8,top:12,bottom:22}))document.documentElement.style.setProperty('--safe-'+side,value+'px')})
 await page.waitForFunction(()=>innerWidth===568);await assertDockClear(page,'asymmetric landscape open Dock');await assertHeaderClear(win,pill,'landscape Dock open')
 await btn(page.locator('#dock-shell'),'Hide open windows').click()
 await page.setViewportSize({width:320,height:780});await page.evaluate(()=>{for(const side of ['left','right','top','bottom'])document.documentElement.style.setProperty('--safe-'+side,'0px')})
 await page.waitForFunction(()=>innerWidth===320);await assertReachable(btn(win,'Save note'),'Notes Save after rotation')
 await pill.click();const panel=page.getByRole('region',{name:'Activity and focus timer'});const panelRect=await bounds(panel);assert.ok(panelRect.x>=0&&panelRect.x+panelRect.width<=320+1);assert.deepEqual(await bounds(win),windowBefore);await assertIntegratedIsland(page,'mobile active window');await islandScreenshot(page,'320-expanded-unsaved')
 assert.equal(await panel.getByRole('combobox',{name:'Choose file (unsaved)',exact:true}).count(),0);const onlyDraft=panel.getByRole('list',{name:'Unsaved draft list'}).getByRole('listitem');assert.equal(await onlyDraft.count(),1);assert.match(await onlyDraft.innerText(),/தமிழ் draft/);await onlyDraft.getByRole('button',{name:/^Save /}).click();await win.getByRole('button',{name:'Edit note',exact:true}).waitFor();assert.match(await win.locator('.notes-reading').innerText(),/தமிழ் local draft/)
 await page.waitForFunction(()=>document.querySelector('.island-unsaved')?.textContent.includes('No unsaved files'))
 await btn(panel,'Start timer').click();await btn(panel,'Pause timer').waitFor();assert.equal(await pill.locator('.island-task-count').count(),0);await islandScreenshot(page,'320-expanded-timer');await btn(panel,'Pause timer').click();const resume=btn(panel,'Resume timer');await resume.waitFor();assert.equal((await resume.innerText()).trim(),'Resume');await resume.click();await btn(panel,'Pause timer').waitFor()
 await btn(panel,'Reset timer').click();assert.equal(await panel.locator('.island-time').innerText(),'25:00')
 for(const [width,height,L,R,T,B] of [[390,844,0,0,0,0],[568,320,110,8,12,22],[1280,800,0,0,0,0]]){
  await page.setViewportSize({width,height});await page.evaluate(({L,R,T,B})=>{for(const [key,value] of Object.entries({left:L,right:R,top:T,bottom:B}))document.documentElement.style.setProperty('--safe-'+key,value+'px')},{L,R,T,B})
  await page.waitForFunction(w=>innerWidth===w,width)
  await assertIntegratedIsland(page,'active '+width+'x'+height);if(width===390)await islandScreenshot(page,'390-expanded');if(width===1280)await islandScreenshot(page,'1280-expanded');const rect=await bounds(panel);assert.ok(rect.x>=L-1&&rect.x+rect.width<=width-R+1&&rect.y>=T-1&&rect.y+rect.height<=height-B+1,JSON.stringify({rect,width,height,L,R,T,B}))
 }
 // Desktop idle and running timer cannot intercept a maximized titlebar.
 await pill.click();await assertHeaderClear(win,pill,'desktop idle');await assertCapsule(pill,'desktop idle');await islandScreenshot(page,'1280-window-idle')
 await btn(win,'Maximize / restore window').click();await page.waitForFunction(()=>document.querySelector('.window.active')?.classList.contains('maximized'))
 await assertHeaderClear(win,pill,'maximized desktop idle')
 await pill.click();await btn(panel,'Start timer').click();await btn(panel,'Pause timer').waitFor();await pill.click();assert.equal(await pill.locator('.island-idle-cat').count(),0,'Running timer must not display idle animation')
 await assertHeaderClear(win,pill,'maximized desktop running timer');await assertCapsule(pill,'desktop running timer')
 await win.locator('header strong').dblclick();await page.waitForFunction(()=>!document.querySelector('.window.active')?.classList.contains('maximized'))
 await assertHeaderClear(win,pill,'restored desktop running timer')
 await pill.click();await btn(panel,'Reset timer').click()
 // Actual portable export publishes genuine phase progress. Observe the pill
 // through the native dialog rather than attempting to click through its backdrop.
 await page.setViewportSize({width:390,height:844})
 await page.evaluate(()=>{for(const side of ['left','right','top','bottom'])document.documentElement.style.setProperty('--safe-'+side,'0px')})
 await pill.click();await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 // Inline editor footer has an explicit right-aligned Save/Cancel row.
 await page.setViewportSize({width:320,height:420});await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New Sticky File (.sticky)'),exact:true}).click()
 const stickyName=page.locator('dialog[open]');await stickyName.locator('input[name=name]').fill('Sticky QA');await btn(stickyName,'Create').click();await stickyName.waitFor({state:'hidden'})
 await btn(win,'Add sticky').click();await win.getByRole('textbox',{name:'Sticky text',exact:true}).fill('Manual footer QA')
 await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('1 unsaved'))
 await assertReachable(btn(win,'Save sticky'),'Sticky Save, narrow short viewport');await assertReachable(btn(win,'Cancel sticky'),'Sticky Cancel, narrow short viewport')
 const leftPill=await bounds(pill);assert.ok(leftPill.x<12&&leftPill.width===44&&leftPill.height>=44,'footer action mode must retain a compact accessible left pill')
 const inset=await pill.evaluate(el=>{const p=getComputedStyle(el,'::before');return {shape:p.content,top:parseFloat(p.top),bottom:parseFloat(p.bottom),radius:parseFloat(p.borderTopLeftRadius),pointer:p.pointerEvents}})
 assert.ok(inset.shape==='""'&&inset.top>=6&&inset.bottom>=6&&inset.radius>=22&&inset.pointer==='none',JSON.stringify(inset))
 for(const [width,height,L,R,T,B] of [[568,320,110,8,12,22],[390,844,0,0,0,0],[320,420,0,0,0,0]]){
  await page.setViewportSize({width,height});await page.evaluate(({L,R,T,B})=>{for(const [side,value] of Object.entries({left:L,right:R,top:T,bottom:B}))document.documentElement.style.setProperty('--safe-'+side,value+'px')},{L,R,T,B})
  await page.waitForFunction(w=>innerWidth===w,width)
  for(const name of ['Save sticky','Cancel sticky'])await assertReachable(btn(win,name),'Sticky '+name+' at '+width+'×'+height)
  await assertReachable(btn(page,'Show open windows'),'Dock handle beside Sticky footer')
  await assertReachable(pill,'Compact activity beside Sticky footer')
 }
 page.once('dialog',d=>d.accept());await btn(win,'Cancel sticky').click();await btn(win,'Add sticky').waitFor()
 await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 await page.setViewportSize({width:390,height:844})
 await verifyDirectUnsavedList(page,true,[{width:320,height:780},{width:390,height:844}])
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.locator('dialog[open]');await btn(backup,'Export Study Desktop backup').waitFor()
 await page.evaluate(()=>{window.__islandStates=[];const root=document.querySelector('dialog[open][data-operation-dialog]');const record=()=>{const badge=root.querySelector('.dialog-operation-island');if(!badge)return;const r=badge.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);window.__islandStates.push({text:badge.textContent,visible:r.width>0&&r.height>0&&r.y>=0&&r.y+r.height<=innerHeight+1&&!!hit&&badge.contains(hit),rootHidden:getComputedStyle(document.querySelector('.dynamic-island')).visibility==='hidden',idleFace:!!document.querySelector('.island-idle-cat')})};new MutationObserver(record).observe(root,{childList:true,subtree:true,characterData:true});record()})
 const download=page.waitForEvent('download');await btn(backup,'Export Study Desktop backup').click();const file=await download;assert.ok(file.suggestedFilename().endsWith('.dc'));const payload=await readFile(await file.path());assert.equal(payload.subarray(0,8).toString(),'SDESK01\n')
 await page.waitForFunction(()=>window.__islandStates.some(s=>s.visible&&s.rootHidden&&/Export/.test(s.text)))
 const states=await page.evaluate(()=>window.__islandStates);assert.ok(states.some(s=>s.visible&&s.rootHidden&&/Export/.test(s.text)&&!s.idleFace),JSON.stringify(states))
 console.log('DYNAMIC_ISLAND_VERIFIED '+JSON.stringify({manualSave:true,timer:true,windowGeometryUnchanged:true,viewport:[320,390,568,1280],asymmetricSafeArea:true,actualPortableExport:true,states}))
 await context.close();context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});const desktop=await context.newPage();desktop.setDefaultTimeout(45000);await desktop.goto(url);await desktop.locator('.island-pill').waitFor();await verifyDirectUnsavedList(desktop,false,[{width:1280,height:800}])
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
