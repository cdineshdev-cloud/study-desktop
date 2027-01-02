/** Native disposable Settings layout + normal window-manager regression. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),baseline=process.env.STUDY_SETTINGS_BASELINE==='YES',screens=process.env.STUDY_SETTINGS_SCREENSHOTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/'
const bounds=async l=>{const r=await l.boundingBox();assert.ok(r);return r}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const snap=async(page,name)=>{if(screens){await mkdir(screens,{recursive:true});await page.screenshot({path:join(screens,name+'.png')})}}
let browser,context
try{
 browser=await chromium.launch({headless:true})
 for(const [width,height] of [[1280,800],[390,844],[320,640]]){
  const touch=width<650
  context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'})
  const page=await context.newPage();page.setDefaultTimeout(30000)
  await page.goto(url)
  const desktop=page.locator('#desktop'),setting=btn(desktop,'Settings'),doc=btn(desktop,'Flowchart Documentation')
  await setting.waitFor()
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))})
  const labelGeometry=await doc.evaluate(button=>{
   const label=button.lastElementChild,walker=document.createTreeWalker(label,NodeFilter.SHOW_TEXT),words=[]
   while(walker.nextNode()){const n=walker.currentNode,text=n.textContent;for(const m of text.matchAll(/\S+/g)){const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);words.push({text:m[0],rects:Array.from(r.getClientRects(),b=>({x:b.x,y:b.y,width:b.width,height:b.height}))})}}
   const buttonRect=button.getBoundingClientRect()
   return {words,button:{x:buttonRect.x,y:buttonRect.y,width:buttonRect.width,height:buttonRect.height},accessible:button.getAttribute('aria-label')}
  })
  console.log('SYSTEM_SHORTCUT_LABEL_GEOMETRY '+JSON.stringify({width,height,...labelGeometry}))
  assert.equal(labelGeometry.accessible,'Flowchart Documentation')
  if(!baseline){
   assert.deepEqual(labelGeometry.words.map(w=>w.text),['Flowchart','Docs'])
   assert.ok(labelGeometry.words.every(w=>w.rects.length===1&&w.rects[0].x>=labelGeometry.button.x&&w.rects[0].x+w.rects[0].width<=labelGeometry.button.x+labelGeometry.button.width),'System shortcut broken or overflowing label')
   assert.ok(labelGeometry.words[1].rects[0].y>labelGeometry.words[0].rects[0].y,'Expected deliberate two lines')
   const strip=await desktop.locator('.desktop-system-shortcuts').evaluate(el=>{
    const b=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}}
    return {row:b(el),controls:[...el.querySelectorAll('button')].map(button=>{
     const bounds=b(button),labelEl=button.lastElementChild,label=b(labelEl),art=b(button.firstElementChild),hit=document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2)
     const range=document.createRange();range.selectNodeContents(labelEl);const textRects=[...range.getClientRects()].filter(r=>r.width>0).map(r=>({x:r.x,right:r.right,width:r.width}))
     const style=getComputedStyle(labelEl)
     return {name:button.getAttribute('aria-label'),bounds,label,art,textRects,font:style.fontFamily,fontSize:style.fontSize,labelScroll:labelEl.scrollWidth,labelClient:labelEl.clientWidth,hit:!!hit&&button.contains(hit)}
    })}
   })
   console.log('SYSTEM_SHORTCUT_STRIP_GEOMETRY '+JSON.stringify({width,height,...strip}))
   assert.equal(strip.controls.length,6)
   assert.ok(strip.controls.every(c=>c.bounds.width>=44&&c.bounds.height>=44&&c.label.x>=c.bounds.x-.5&&c.label.right<=c.bounds.right+.5&&c.hit&&c.textRects.length&&c.textRects.every(r=>r.x>=c.bounds.x-.5&&r.right<=c.bounds.right+.5)&&Math.abs(c.art.width-strip.controls[0].art.width)<.1&&Math.abs(c.art.height-strip.controls[0].art.height)<.1&&Math.abs(c.bounds.y-strip.controls[0].bounds.y)<.1),JSON.stringify(strip))
   // Equal icon art always; narrow text tracks may grow rather than clip.
   if(width<=350){
    for(const name of ['Flowchart Documentation','Favourites']){
     const c=strip.controls.find(c=>c.name===name);assert.ok(c.bounds.width>=58&&c.bounds.width-Math.max(...c.textRects.map(r=>r.width))>=2,JSON.stringify({width,name,c}))
    }
   }else assert.ok(strip.controls.every(c=>Math.abs(c.bounds.width-strip.controls[0].bounds.width)<.1),JSON.stringify(strip))
   assert.ok(strip.row.x>=0&&strip.row.right<=width+.5&&strip.controls.every((c,i)=>i===0||c.bounds.x>=strip.controls[i-1].bounds.right-.1),JSON.stringify(strip))
  }
  await snap(page,'desktop-'+width)
  if(touch)await setting.tap();else{await setting.focus();await setting.press('Enter')}
  const win=page.locator('.window[data-system-window="Settings"]')
  await win.waitFor({state:'visible'})
  const key=await win.getAttribute('data-win'),first=await bounds(win)
  assert.equal(await win.getAttribute('aria-label'),'Settings')
  assert.ok(await win.evaluate(el=>el.classList.contains('active')))
  const grid=win.locator('.system-settings-grid'),tiles=await grid.locator('button').all()
  assert.equal(tiles.length,7)
  const tileBoxes=await Promise.all(tiles.map(bounds)),gridBounds=await bounds(grid),rows=[...new Set(tileBoxes.map(t=>Math.round(t.y)))]
  assert.ok(tileBoxes.every(t=>t.width>=44&&t.height>=44),'Minimum touch targets')
  if(!baseline){
   assert.equal(rows.length,touch?3:2);assert.deepEqual(rows.map(y=>tileBoxes.filter(t=>Math.round(t.y)===y).length),touch?[3,3,1]:[4,3])
   const geometry=()=>win.locator('.system-settings').evaluate(el=>({scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,labels:[...el.querySelectorAll('.system-settings-label')].map(n=>({label:n.textContent,height:n.getBoundingClientRect().height,width:n.getBoundingClientRect().width}))}))
   const initial=await geometry();console.log('SETTINGS_INITIAL_GEOMETRY '+JSON.stringify({width,height,...initial}))
   assert.ok(initial.scrollWidth<=initial.clientWidth&&initial.scrollHeight<=initial.clientHeight,'Settings initial grid should fit without scrolling at target sizes')
   if(!touch){
    // Both longer settings labels may wrap on another host's fallback font.
    // Reproduce the worst-case two-line geometry without changing production CSS.
    const stress=await page.addStyleTag({content:'.system-settings-label{max-width:80px!important}'})
    const wrapped=await geometry();console.log('SETTINGS_WRAPPED_GEOMETRY '+JSON.stringify({width,height,...wrapped}))
    assert.ok(wrapped.labels.find(x=>x.label==='Backup & Restore').height>24&&wrapped.labels.find(x=>x.label==='Display & Offline').height>24,'Stress must make both long labels wrap')
    assert.ok(wrapped.scrollWidth<=wrapped.clientWidth&&wrapped.scrollHeight<=wrapped.clientHeight,'Settings must fit with both long labels on two lines')
    await stress.evaluate(el=>el.remove())
   }
  }
  if(touch){assert.ok(first.width>=width-2&&first.height>=height-2,'Phone settings should fill viewport')}
  else if(!baseline){assert.equal(first.width,540);assert.equal(first.height,400)}
  const update=btn(win,'Software Update');if(!baseline)assert.ok((await bounds(update)).height>=44)
  await snap(page,'settings-'+width)
  if(!baseline){if(touch)await update.tap();else await update.click();const panel=page.getByRole('dialog',{name:'Software Update',exact:true});await panel.waitFor();assert.ok(await btn(panel,'Check for updates').isVisible());await snap(page,'software-update-'+width);await btn(panel,'Close dialog').click();await panel.waitFor({state:'hidden'})}
  if(!touch){
   // The shared resize geometry, titlebar drag, max/restore and duplicate
   // guard must continue using normal windows rather than a fixed modal.
   const resize=btn(win,'Resize window with arrow keys')
   await resize.focus();await resize.press('ArrowRight');await resize.press('ArrowDown')
   await page.waitForFunction(({w,h})=>{const r=document.querySelector('[data-system-window="Settings"]').getBoundingClientRect();return r.width===w+16&&r.height===h+16},{w:first.width,h:first.height})
   const resized=await bounds(win),header=await bounds(win.locator('header'))
   await page.mouse.move(header.x+header.width/2,header.y+header.height/2);await page.mouse.down();await page.mouse.move(header.x+header.width/2+35,header.y+header.height/2+25,{steps:4});await page.mouse.up()
   const moved=await bounds(win);assert.ok(Math.abs(moved.x-resized.x-35)<3&&Math.abs(moved.y-resized.y-25)<3,JSON.stringify({resized,moved}))
   await btn(win,'Maximize / restore window').click();await page.waitForFunction(()=>document.querySelector('[data-system-window="Settings"]').classList.contains('maximized'))
   const max=await bounds(win);assert.ok(max.width>=width-2&&max.height>=height-2)
   await btn(win,'Maximize / restore window').click();await page.waitForFunction(()=>!document.querySelector('[data-system-window="Settings"]').classList.contains('maximized'))
   assert.deepEqual(await bounds(win),moved)
   await setting.click();assert.equal(await win.count(),1);assert.equal(await win.getAttribute('data-win'),key)
  }
  const minimize=win.locator('header button[aria-label="Minimize window"]:visible')
  if(touch)await minimize.tap();else await minimize.click()
  await win.waitFor({state:'hidden'})
  const dock=page.locator('#dock')
  if(!await dock.isVisible()){const reveal=btn(page,'Show open windows');if(touch)await reveal.tap();else await reveal.click()}
  const show=btn(dock,'Show Settings');await show.waitFor()
  if(touch)await show.tap();else await show.click()
  await win.waitFor({state:'visible'});assert.equal(await win.getAttribute('data-win'),key)
  assert.ok(await win.evaluate(el=>el.classList.contains('active')))
  const close=win.locator('header button[aria-label="Close window"]:visible')
  if(touch)await close.tap();else await close.click()
  await win.waitFor({state:'detached'})
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Settings')
  assert.equal(await desktop.locator('[data-file-id]').count(),0)
  if(touch||width<900)assert.equal(await page.locator('#dock-shell:visible').count(),0);else assert.equal(await page.locator('#dock-shell .dock-window').count(),0)
  console.log('SETTINGS_NATIVE '+JSON.stringify({width,height,baseline,window:first,grid:gridBounds,rows:rows.length,tiles:tileBoxes,label:labelGeometry,touch,resize:!touch,drag:!touch,maxRestore:!touch,minDockFocus:true}))
  await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
