/** Native Chromium verifies actual theme changes and first-paint bootstrap.
 * OS chrome pixels are outside headless browser and are NOT claimed tested. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow,openNewFiles} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix

const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=page=>page.locator('.window.active:not([hidden])')
const ready=page=>page.locator('#desktop .finder-desktop[role="region"]').waitFor()
const shot=async(page,name)=>{if(process.env.STUDY_GLASS_SCREENSHOTS){const dir=resolve(process.env.STUDY_GLASS_SCREENSHOTS);await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,name+'.png')})}}
async function theme(page,name){
 await openDesktopActions(page);await openSettingsTile(page,'Themes')
 const d=page.getByRole('dialog',{name:'Themes'});await d.waitFor()
 assert.deepEqual(await d.locator('input[name=theme]').evaluateAll(inputs=>inputs.map(x=>x.value)),['System','Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia'])
 const preview=d.locator('[data-theme-preview='+JSON.stringify(name==='System'?'Glassmorphism Dark':name)+']');if(name==='Sepia'){const paint=await preview.evaluate(el=>({paper:getComputedStyle(el).getPropertyValue('--mini-bg').trim(),card:getComputedStyle(el).getPropertyValue('--mini-card').trim()}));assert.deepEqual(paint,{paper:'#eee1cb',card:'#fff5e2'})}else assert.match(await preview.evaluate(el=>getComputedStyle(el).backgroundImage),/radial-gradient/)
 if(name!=='System')await shot(page,name.replace(' ','-')+'-gallery-'+page.viewportSize().width)
 await d.getByRole('radio',{name:name+' theme',exact:true}).check();await btn(d,'Apply').click();await d.waitFor({state:'hidden'});await page.waitForFunction(n=>document.documentElement.dataset.theme===n,name)
 await closeSettingsWindow(page)
}
async function create(page,scope,type,name){
 if(scope===page)await openDesktopActions(page);else await btn(scope,'Create item').click()
 await page.getByRole('menuitem',{name:await openNewFiles(page,'New '+type),exact:true}).click()
 const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await btn(d,'Create').click();await d.waitFor({state:'hidden'})
}
async function named(page,name){await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);return active(page)}
const close=async(win)=>{const key=await win.getAttribute('data-win');await btn(win,'Close window').click();await win.page().locator('[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})}
const openTile=async(scope,label,touch)=>{const b=btn(scope,label);if(touch)await b.tap();else await b.dblclick()}
async function contrast(locator,backdrop=[0,0,0,255]){
 return locator.evaluate((el,background)=>{
  const pixel=color=>{const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]}
  const mix=(a,b)=>{const t=a[3]/255;return [0,1,2].map(i=>a[i]*t+b[i]*(1-t)).concat(255)}
  const lum=a=>[.2126,.7152,.0722].reduce((n,w,i)=>{const c=a[i]/255;return n+w*(c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4))},0)
  const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)
  const chain=[];for(let n=el;n&&n!==document.body;n=n.parentElement)chain.unshift(n)
  let bg=background
  for(const n of chain){const css=getComputedStyle(n);bg=mix(pixel(css.backgroundColor),bg);if(n.classList.contains('window')){const pseudo=getComputedStyle(n,'::before');if(pseudo.display!=='none'&&pseudo.content!=='none')bg=mix(pixel(pseudo.backgroundColor),bg)}}
  const style=getComputedStyle(el),fg=pixel(style.color),border=pixel(style.borderTopColor)
  return {text:ratio(fg,bg),boundary:ratio(mix(border,bg),bg),bg,fg,raw:style.backgroundColor,opacity:style.opacity}
 },backdrop)
}
async function windowGlass(win){
 return win.evaluate(el=>{const a=getComputedStyle(el),p=getComputedStyle(el,'::before'),panel=getComputedStyle(el.querySelector(':scope>.panel'));return {bg:a.backgroundColor,pseudo:p.backgroundColor,blur:p.backdropFilter,op:p.display,content:p.content,panel:panel.backgroundColor,ink:a.color}})
}
async function wallpaperBleed(page,win){
 const panel=win.locator('.finder-window>.scroll')
 // A single pixel a few px below the toolbar lies inside the blur kernel of
 // the underlying desktop icon/label and Finder chrome. Their rasterization
 // varies across Chromium versions and fonts. Verify repeated blank interior
 // regions instead, using DOM hit testing to exclude controls or text.
 const {clip,points}=await panel.evaluate(el=>{
  const box=el.getBoundingClientRect(),left=Math.ceil(Math.max(0,box.left)),top=Math.ceil(Math.max(0,box.top)),right=Math.floor(Math.min(innerWidth,box.right)),bottom=Math.floor(Math.min(innerHeight,box.bottom))
  const clip={x:left,y:top,width:right-left,height:bottom-top},points=[]
  for(const fy of [.18,.32,.72,.86])for(const fx of [.2,.5,.8]){
   const x=Math.round(clip.width*fx),y=Math.round(clip.height*fy)
   if(x<5||y<5||x>=clip.width-5||y>=clip.height-5)continue
   const hit=document.elementFromPoint(left+x,top+y)
   if(!hit||!el.contains(hit)||hit.closest('button,input,textarea,select,svg,h1,h2,h3,p,[role="button"]'))continue
   points.push({x,y})
  }
  return {clip,points}
 })
 assert.ok(points.length>=6,'Expected several blank, visible Finder content regions: '+JSON.stringify({clip,points}))
 const original=await page.evaluate(()=>document.body.getAttribute('style'))
 async function sample(color){
  await page.evaluate(async color=>{document.body.style.backgroundImage='none';document.body.style.backgroundColor=color;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))},color)
  const png=await page.screenshot({clip,scale:'css'})
  return page.evaluate(async({b64,points,clip})=>{
   const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:'image/png'}))
   const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height
   const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0);bitmap.close()
   if(c.width!==clip.width||c.height!==clip.height)throw Error('Wallpaper probe screenshot changed CSS dimensions.')
   // Median of a 9×9 patch avoids rasterization noise/isolated glyph edges.
   return points.map(({x,y})=>{const d=ctx.getImageData(x-4,y-4,9,9).data;return [0,1,2,3].map(channel=>Array.from({length:81},(_,i)=>d[i*4+channel]).sort((a,b)=>a-b)[40])})
  },{b64:png.toString('base64'),points,clip})
 }
 try{
  const redPatches=await sample('#e05a45'),bluePatches=await sample('#3566d8')
  const regions=points.map((point,i)=>{const red=redPatches[i],blue=bluePatches[i],delta=red.slice(0,3).reduce((sum,v,j)=>sum+Math.abs(v-blue[j]),0);return {...point,red,blue,delta,pass:red[0]>blue[0]&&blue[2]>red[2]&&delta>=12}})
  const passing=regions.filter(region=>region.pass).length
  const median=patches=>[0,1,2,3].map(channel=>patches.map(patch=>patch[channel]).sort((a,b)=>a-b)[Math.floor(patches.length/2)])
  const red=median(redPatches),blue=median(bluePatches),delta=red.slice(0,3).reduce((sum,v,i)=>sum+Math.abs(v-blue[i]),0)
  assert.ok(passing>=Math.ceil(regions.length*2/3)&&red[0]>blue[0]&&blue[2]>red[2]&&delta>=12,JSON.stringify({red,blue,delta,passing,regions}))
  return {red,blue,delta,passing,regions}
 }
 finally{await page.evaluate(s=>s===null?document.body.removeAttribute('style'):document.body.setAttribute('style',s),original)}
}
let browser,context
try{
 browser=await chromium.launch({headless:true})
 for(const chosen of (process.env.STUDY_GLASS_THEME?[process.env.STUDY_GLASS_THEME]:['Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia']))for(const width of [320,390,820,1280]){
  const glassTheme=chosen==='Glassmorphism Light'||chosen==='Glassmorphism Dark',chrome=chosen==='Glassmorphism Dark'?'#20364d':chosen==='Glassmorphism Light'?'#edf5fb':chosen==='Sepia'?'#eee1cb':'#fff3e5';const touch=width!==1280;context=await browser.newContext({viewport:{width,height:width===820?1180:800},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',serviceWorkers:'allow'})
  const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await ready(page)
  const wallpaper=await page.evaluate(()=>document.body.style.backgroundImage)
  await theme(page,chosen)
  assert.equal(await page.evaluate(()=>document.body.style.backgroundImage),wallpaper);assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'),chrome)
  await create(page,page,'Folder','Glass folder')
  if(chosen==='Bubble Glass'){
   const icon=btn(page,'Glass folder — Folder').locator('.fileicon')
   const art=await icon.evaluate(el=>{const s=getComputedStyle(el),p=getComputedStyle(el,'::before');return{gradient:s.backgroundImage,radius:s.borderRadius,mask:p.maskImage,old:getComputedStyle(el.querySelector('.fileicon-art')).display}})
   assert.match(art.gradient,/radial-gradient/);assert.match(art.mask,/data:image/);assert.equal(art.old,'none')
   const masks=await page.locator('#desktop .desktop-system-shortcuts svg[data-system-art]').evaluateAll(nodes=>nodes.map(n=>({key:n.dataset.systemArt,mask:getComputedStyle(n.parentElement,'::before').maskImage,opacity:getComputedStyle(n).opacity})))
   assert.equal(masks.length,6);assert.ok(masks.every(v=>v.opacity==='0'&&v.mask.includes('data:image')));assert.equal(new Set(masks.map(v=>v.mask)).size,6)
   if(width===390||width===1280)await shot(page,'Bubble-Glass-desktop-'+width)
  }
  await openTile(page,'Glass folder — Folder',touch);let win=await named(page,'Glass folder')
  if(width===820||width===1280){const b=btn(win,'Maximize / restore window');if(width===820)await b.click()}
  const glass=await windowGlass(win),supports=await page.evaluate(()=>CSS.supports('backdrop-filter','blur(1px)'))
  if(glassTheme&&supports&&(!touch||width<=650)){assert.equal(glass.blur,touch?'blur(10px)':'blur(20px)');assert.equal(glass.content,'""')}
  else assert.equal(glass.blur,'none')
  // Bound contrast against both worst-case wallpaper colors, not just a
  // pleasing default image. The actual computed tint/foreground are used.
  const bleed=glassTheme?await wallpaperBleed(page,win):null
  const title=win.locator(':scope>header>strong'),titleDark=await contrast(title),titleLight=await contrast(title,[255,255,255,255])
  assert.ok(titleDark.text>=4.5&&titleLight.text>=4.5,JSON.stringify({titleDark,titleLight,glass}))
  const footer=win.locator('.finder-window>footer'),statusDark=await contrast(footer),statusLight=await contrast(footer,[255,255,255,255]);assert.ok(statusDark.text>=4.5&&statusLight.text>=4.5)
  const search=btn(win,'Search folder');await search.click();const input=win.getByRole('textbox',{name:'Search this folder'});await input.waitFor();assert.ok(await input.evaluate(el=>document.activeElement===el))
  const border=await contrast(input.locator('..'));assert.ok(border.text>=4.5&&border.boundary>=3,JSON.stringify(border))
  await input.press('Escape');await input.waitFor({state:'detached'})
  if(width===1280)await shot(page,chosen.replace(' ','-')+'-finder-desktop');if(width===390)await shot(page,chosen.replace(' ','-')+'-finder-mobile')
  await create(page,win,'Terms File (.terms)','Glass terms');win=await named(page,'Glass terms.terms')
  await btn(win,'Add term').click();const dlg=page.getByRole('dialog',{name:'Add term'});await dlg.waitFor();const field=dlg.getByRole('textbox',{name:'Text',exact:true})
  const f=await contrast(field);assert.ok(f.text>=4.5&&f.boundary>=3,JSON.stringify(f));const save=btn(dlg,'Save')
  await field.fill('தமிழ் Glass');await dlg.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('Memory தமிழ்');await dlg.locator('.editor.tiptap').waitFor()
  const editorContrast=await contrast(dlg.locator('.editor-surface'));assert.ok(editorContrast.text>=4.5)
  const primary=await contrast(save);assert.ok(primary.text>=4.5,JSON.stringify(primary))
  if(width===390||width===1280)await shot(page,chosen.replace(' ','-')+'-term-editor-'+width)
  await save.click();await dlg.waitFor({state:'hidden'});await win.getByRole('switch',{name:'Flashcard mode'}).check();const front=win.locator('.term-paper[data-side=question]');await front.waitFor()
  const frontContrast=await contrast(front);assert.ok(frontContrast.text>=4.5)
  await btn(win,'Tap here to flip தமிழ் Glass').click();const back=win.locator('.term-paper[data-side=answer]');await back.waitFor();const backContrast=await contrast(back);assert.ok(backContrast.text>=4.5)
  await close(win);win=await named(page,'Glass folder')
  await create(page,win,'Notes File (.notes)','Glass notes');win=await named(page,'Glass notes.notes')
  await btn(win,'New note').click();await win.getByRole('textbox',{name:'Note title'}).fill('தமிழ் Study');await win.locator('.editor.tiptap').fill('Comfortable reading தமிழ்')
  await btn(win,'Save note').click();await btn(win,'Edit note').waitFor()
  const note=win.locator('.notes-reader-body'),n=await contrast(note);assert.ok(n.text>=4.5,JSON.stringify(n));if(width===390||width===1280)await shot(page,chosen.replace(' ','-')+'-notes-reader-'+width)
  // Required fallback for users who request less transparency/high contrast.
  await page.emulateMedia({contrast:'more'});assert.ok(await page.evaluate(()=>matchMedia('(prefers-contrast: more)').matches))
  const reduced=await windowGlass(win);if(glassTheme)assert.equal(reduced.op,'none');if(chosen==='Sepia')assert.ok(reduced.op==='none'||reduced.content==='none');assert.equal(reduced.blur,'none');if(chosen==='Sepia'){const readable=await contrast(note);assert.ok(readable.text>=4.5,JSON.stringify(readable))}else assert.equal(reduced.bg,chosen==='Glassmorphism Dark'?'rgb(32, 54, 77)':chosen==='Glassmorphism Light'?'rgb(237, 245, 251)':'rgb(255, 244, 232)')
  await page.emulateMedia({contrast:'no-preference'})
  const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]})
  const transparencySupported=await page.evaluate(()=>matchMedia('(prefers-reduced-transparency: reduce)').matches)
  if(transparencySupported){const v=await windowGlass(win);if(glassTheme)assert.equal(v.op,'none');if(chosen==='Sepia')assert.ok(v.op==='none'||v.content==='none');if(chosen==='Sepia'){assert.equal(v.blur,'none');const readable=await contrast(note);assert.ok(readable.text>=4.5,JSON.stringify(readable))}else assert.equal(v.bg,chosen==='Glassmorphism Dark'?'rgb(32, 54, 77)':chosen==='Glassmorphism Light'?'rgb(237, 245, 251)':'rgb(255, 244, 232)')}
  await cdp.send('Emulation.setEmulatedMedia',{features:[]})
  await page.emulateMedia({forcedColors:'active'});const forced=await windowGlass(win);if(glassTheme)assert.equal(forced.op,'none');if(chosen==='Sepia')assert.ok(forced.op==='none'||forced.content==='none');assert.equal(forced.blur,'none');await page.emulateMedia({forcedColors:'none'})
  await close(win);win=await named(page,'Glass folder');await close(win)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await page.reload();await ready(page);assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),chosen);assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'),chrome)
  await theme(page,'System');assert.equal(await page.evaluate(()=>document.body.style.backgroundImage),wallpaper);assert.deepEqual(errors,[])
  console.log('GLASS_THEME_NATIVE '+JSON.stringify({chosen,width,touch,glass,bleed,titleDark:titleDark.text,titleLight:titleLight.text,statusDark:statusDark.text,fieldText:f.text,fieldBoundary:f.boundary,searchBoundary:border.boundary,primary:primary.text,front:frontContrast.text,back:backContrast.text,notes:n.text,contrastMore:true,reducedTransparency:transparencySupported,forcedColors:true,wallpaperPreserved:true,restored:true}))
  await context.close();context=undefined
 }
 console.log('GLASSMORPHISM_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
