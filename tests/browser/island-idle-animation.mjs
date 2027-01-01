/** Native idle face geometry, sparse expressions and accessible preference.
 * Real timer/dirty/export integration also runs in dynamic-island.mjs. */
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),screens=process.env.STUDY_IDLE_CAT_SCREENSHOTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/'
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const snap=async(page,name)=>{if(screens){await mkdir(screens,{recursive:true});await page.screenshot({path:join(screens,name+'.png')})}}
const box=async l=>{const r=await l.boundingBox();assert.ok(r);return r}
// Native touch taps can report the application’s intentional pressed state
// for a short time after click: global button:active translateY(.5px), and
// mobile :hover uses a different authored capsule color. Only sample settled
// geometry after the pressed state is released, and independently prove the
// correct color for whichever actual hover state the browser reports.
const settledPill=page=>page.waitForFunction(()=>{const p=document.querySelector('.dynamic-island:not(.expanded) .island-pill');return !!p&&!p.matches(':active')&&getComputedStyle(p).transform==='none'})
const fixedLayout=async pill=>pill.evaluate(el=>{const r=el.getBoundingClientRect(),host=el.closest('.dynamic-island'),h=host.getBoundingClientRect(),s=getComputedStyle(host),p=getComputedStyle(el,'::before'),b=getComputedStyle(el),inset=p.position==='absolute'&&p.content!=='none'&&p.content!=='normal',hit=y=>el.contains(document.elementFromPoint(r.x+r.width/2,y)),hover=el.matches(':hover');const token=b.getPropertyValue(hover?'--island-hover':'--island-surface').trim(),hex=token.startsWith('#')?token.slice(1):'',normal=hex.length===3?[...hex].map(x=>x+x).join(''):hex,expectedPaint=inset?(hover?'rgb(37, 37, 39)':'rgb(17, 17, 19)'):(normal.length===6?'rgb('+[0,2,4].map(i=>parseInt(normal.slice(i,i+2),16)).join(', ')+')':token);return {localX:r.x-h.x,localY:r.y-h.y,width:r.width,height:r.height,hostWidth:h.width,hostHeight:h.height,top:s.top,left:s.left,position:s.position,transform:s.transform,buttonTransform:b.transform,active:el.matches(':active'),hover,paintHeight:inset?r.height-parseFloat(p.top)-parseFloat(p.bottom):r.height,paintColor:inset?p.backgroundColor:b.backgroundColor,expectedPaint,paintRadius:inset?p.borderTopLeftRadius:b.borderTopLeftRadius,hitTop:hit(r.y+2),hitCenter:hit(r.y+r.height/2),hitBottom:hit(r.bottom-2)}})
function assertSettledLayout(actual,expected){
 for(const v of [actual,expected]){assert.equal(v.active,false,'Idle geometry sampled before touch release');assert.equal(v.buttonTransform,'none','Idle button unexpectedly transformed');assert.equal(v.paintColor,v.expectedPaint,'Idle paint must exactly match the current authored resting/hover palette');assert.ok(v.hitTop&&v.hitCenter&&v.hitBottom,'Idle Island must retain all three actual hit points')}
 const stable=({hover,paintColor,expectedPaint,...rest})=>rest
 assert.deepEqual(stable(actual),stable(expected),'Settled Island fixed DOM geometry, anchor, hit or paint extent changed during calm/blink')
}
// Actual rendered-pixel motion (not mere expression names). Reopening the
// pill remounts a fresh face; motion inside its first calm frame must begin
// before 1 second, independently of the 30 semantic expression timer.
async function assertLively(page,pill,face,activation,tag){
 await activation();await page.getByRole('region',{name:'Activity and focus timer'}).waitFor();await activation();await face.waitFor()
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='running')
 const start=await face.evaluate(()=>performance.now());await settledPill(page)
 const [initial,layout,clip]=await Promise.all([box(pill),fixedLayout(pill),box(face)]),samples=[]
 while(true){
  const elapsed=await face.evaluate(()=>performance.now()-0)-start;if(elapsed>=940)break
  const state=await face.evaluate(el=>{const eye=el.querySelector('.island-cat-blink-eye'),move=el.querySelector('.island-cat-pupil-motion');return{expression:el.dataset.expression,shape:eye?getComputedStyle(eye).transform:'none',glance:move?getComputedStyle(move).transform:'none',animations:el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length}})
  const png=await page.screenshot({animations:'allow',clip});samples.push({elapsed, ...state,png,hash:createHash('sha256').update(png).digest('hex')})
  await page.waitForTimeout(25)
 }
 const stable=samples.filter(s=>s.expression==='calm'),changed=stable.find(s=>s.hash!==stable[0]?.hash)
 assert.ok(stable.length>=2&&changed&&changed.elapsed<1000,JSON.stringify(stable.map(({png,...r})=>r)))
 const delta=await page.evaluate(async images=>{
  async function pixels(base64){const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),im=await createImageBitmap(new Blob([bytes],{type:'image/png'})),c=new OffscreenCanvas(im.width,im.height),g=c.getContext('2d');g.drawImage(im,0,0);const a=g.getImageData(0,0,c.width,c.height).data;im.close();return a}
  const baseline=await pixels(images[0]);let max=0
  for(const image of images.slice(1)){const a=await pixels(image);let count=0;for(let i=0;i<a.length;i+=4)if(Math.max(Math.abs(a[i]-baseline[i]),Math.abs(a[i+1]-baseline[i+1]),Math.abs(a[i+2]-baseline[i+2]))>=22)count++;max=Math.max(max,count)}return max
 },stable.map(s=>s.png.toString('base64')))
 assert.ok(delta>=4,'First calm frame must have visually measurable motion pixels: '+delta)
 if(screens){await mkdir(screens,{recursive:true});for(const [i,s] of stable.entries())await writeFile(join(screens,'idle-frame-'+tag+'-'+String(i).padStart(2,'0')+'-'+Math.round(s.elapsed)+'ms.png'),s.png)}
 const blink=await page.waitForFunction(()=>{const e=document.querySelector('.island-cat-blink-eye');return !!e&&new DOMMatrixReadOnly(getComputedStyle(e).transform).d<.4},undefined,{timeout:7000})
 assert.ok(blink);await settledPill(page);const finalLayout=await fixedLayout(pill),finalVisual=await box(pill);assertSettledLayout(finalLayout,layout);assert.deepEqual(finalVisual,initial,'Settled Island visual geometry changed');console.log('IDLE_GEOMETRY_NATIVE '+JSON.stringify({tag,initial,finalVisual,layout,finalLayout}))
 await snap(page,'idle-lively-'+tag)
 console.log('IDLE_LIVELY_NATIVE '+JSON.stringify({tag,firstChangedMs:Math.round(changed.elapsed),maxChangedPixels:delta,distinctCalmRasters:new Set(stable.map(s=>s.hash)).size,stablePill:initial,regularBlink:true,firstExpression:'calm'}))
}
let browser
try{
 browser=await chromium.launch({headless:true})
 const context=await browser.newContext({viewport:{width:1280,height:800},colorScheme:'light',reducedMotion:'no-preference'})
 const page=await context.newPage();page.setDefaultTimeout(30000);await page.goto(url)
 const pill=page.locator('.island-pill'),face=pill.locator('.island-idle-cat'),panel=page.getByRole('region',{name:'Activity and focus timer'})
 const key='study-desktop.island-idle-animation.v1'
 await face.waitFor();await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='running')
 assert.equal(await pill.getAttribute('aria-label'),'Dynamic Island: Focus');assert.equal(await face.getAttribute('aria-hidden'),'true')
 const initial=await box(pill),faceBounds=await box(face)
 assert.equal(initial.width,100);assert.equal(initial.height,34);assert.ok(faceBounds.width<initial.width&&faceBounds.height<initial.height)
 const expected=['calm','blink','look-left','look-right','curious-left','curious-right','perk-up','happy']
 const reactionCount=Number(await face.getAttribute('data-reaction-count'))
 assert.ok(reactionCount>=100,'Robot face must provide 100+ reactions, got '+reactionCount)
 await face.evaluate(el=>{
  window.__idleCycle=[]
  const capture=()=>{const mood=el.dataset.expression;if(mood===window.__idleCycle.at(-1)?.mood)return
   const rect=el.closest('button').getBoundingClientRect()
   window.__idleCycle.push({mood,signature:el.innerHTML,geometry:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}})
  }
  capture();window.__idleCycleObserver=new MutationObserver(capture);window.__idleCycleObserver.observe(el,{attributes:true,attributeFilter:['data-expression']})
 })
 if(screens){
  // Observe the sequence independently so saving screenshots cannot hide a short blink.
  for(const mood of expected.filter(m=>m!=='blink')){
   await page.waitForFunction(m=>window.__idleCycle.some(r=>r.mood===m),mood,{timeout:15000})
   if(await face.getAttribute('data-expression')===mood)await snap(page,'idle-desktop-'+mood)
  }
 }
 await page.waitForFunction(expected=>expected.every(m=>window.__idleCycle.some(r=>r.mood===m)),expected,{timeout:30000})
 const sequence=await page.evaluate(()=>window.__idleCycle)
 assert.deepEqual(sequence.slice(0,expected.length).map(r=>r.mood),expected)
 assert.equal(new Set(sequence.slice(0,expected.length).map(r=>r.signature)).size,expected.length)
 for(const frame of sequence.slice(0,expected.length))assert.deepEqual(frame.geometry,initial,'Idle expression must not shift pill geometry')
 await page.evaluate(()=>window.__idleCycleObserver.disconnect())
 console.log('IDLE_REACTION_SEQUENCE',JSON.stringify(sequence.slice(0,expected.length).map(({signature,...rest})=>rest)))
 await assertLively(page,pill,face,()=>pill.click(),'1280')
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='paused')
 await page.waitForTimeout(4500);assert.equal(await face.getAttribute('data-expression'),'calm');assert.equal(await face.evaluate(e=>e.getAnimations({subtree:true}).length),0)
 // Original minimalist eyes, mouth and the two requested side hair
 // paths must retain both foreground and pupil contrast in forced colors.
 const catPaint=()=>face.evaluate(c=>{const style=e=>getComputedStyle(e),p=c.closest('button'),eye=c.querySelector('[data-cat-part="eye"]'),pupil=c.querySelector('[data-cat-part="pupil"]'),frames=[...c.querySelectorAll('[data-robot-frame]')],actual=style(p),pseudo=getComputedStyle(p,'::before');return {eye:style(eye).fill,pupil:style(pupil).fill,leftFrame:style(frames[0]).stroke,rightFrame:style(frames[1]).stroke,pill:pseudo.content==='none'||pseudo.content==='normal'?actual.backgroundColor:pseudo.backgroundColor,forcedAdjust:style(c).forcedColorAdjust,artwork:c.dataset.artwork,viewBox:c.getAttribute('viewBox'),reactionCount:Number(c.dataset.reactionCount)}})

 const luminance=v=>{const rgb=v.startsWith('color(srgb')?v.match(/(?:\d*\.)?\d+/g).slice(-3).map(Number):v.match(/\d+/g).slice(0,3).map(n=>Number(n)/255);return rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)}
 const ratio=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
 // Media emulation updates the browser before the app receives the change
 // event. Wait for the System theme and paused face before comparing paints.
 const setPalette=async(forcedColors,colorScheme)=>{
  await page.emulateMedia({forcedColors,colorScheme,reducedMotion:'reduce'})
  await page.waitForFunction(({forcedColors,colorScheme})=>{
   const root=document.documentElement
   return matchMedia('(forced-colors: '+forcedColors+')').matches&&
    matchMedia('(prefers-color-scheme: '+colorScheme+')').matches&&
    root.dataset.theme==='System'&&root.classList.contains('dark')===(colorScheme==='dark')&&
    document.querySelector('.island-idle-cat')?.dataset.motion==='paused'
  },{forcedColors,colorScheme})
 }
 await setPalette('none','light')
 const ordinary=await catPaint()
 const friendly=await face.evaluate(el=>({eyes:[...el.querySelectorAll('[data-cat-part="eye"]')].map(e=>e.tagName.toLowerCase()),tufts:[...el.querySelectorAll('[data-robot-frame]')].map(e=>({side:e.dataset.robotFrame,path:e.getAttribute('d')}))}))
 assert.deepEqual(friendly.eyes,['ellipse','ellipse']);assert.deepEqual(friendly.tufts.map(t=>t.side),['left','right']);assert.ok(friendly.tufts.every(t=>typeof t.path==='string'&&t.path.length>=6))
 assert.equal(ordinary.artwork,'robot-face-v2');assert.equal(ordinary.viewBox,'0 0 68 24');assert.ok(ordinary.reactionCount>=100)
 assert.ok(Math.min(ratio(ordinary.eye,ordinary.pill),ratio(ordinary.pupil,ordinary.eye),ratio(ordinary.leftFrame,ordinary.pill),ratio(ordinary.rightFrame,ordinary.pill))>=3,'Ordinary robot art contrast '+JSON.stringify(ordinary))
 for(const colorScheme of ['dark','light']){
  await setPalette('active',colorScheme)
  const paint=await catPaint(),ratios=[ratio(paint.eye,paint.pill),ratio(paint.pupil,paint.eye),ratio(paint.leftFrame,paint.pill),ratio(paint.rightFrame,paint.pill)];assert.ok(Math.min(...ratios)>=3&&paint.forcedAdjust!=='none','Forced-color robot paint '+JSON.stringify({colorScheme,paint,ratios}));assert.equal(await face.evaluate(e=>e.getAnimations({subtree:true}).length),0);await snap(page,'idle-forced-'+colorScheme);console.log('IDLE_FORCED_COLOR '+JSON.stringify({colorScheme,paint,ratios}))
 }
 await setPalette('none','light');assert.deepEqual(await catPaint(),ordinary,'Normal palette must remain unchanged')
 await page.emulateMedia({reducedMotion:'no-preference'})
 // Headless pages may never actually background; explicitly simulate only
 // the browser visibility signal, not application mood/timer state.
 await page.evaluate(()=>{window.__idleHidden=true;Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__idleHidden?'hidden':'visible'});document.dispatchEvent(new Event('visibilitychange'))})
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='paused')
 await page.waitForTimeout(4500);assert.equal(await face.getAttribute('data-expression'),'calm');assert.equal(await face.evaluate(e=>e.getAnimations({subtree:true}).length),0)
 await page.evaluate(()=>{delete document.visibilityState;delete window.__idleHidden;document.dispatchEvent(new Event('visibilitychange'))})
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='running')
 await pill.click();await panel.waitFor();assert.equal(await face.count(),0)
 const toggle=panel.getByRole('switch',{name:'Idle animation',exact:true});assert.equal(await toggle.getAttribute('aria-checked'),'true');assert.ok((await box(toggle)).height>=44)
 const settings=panel.getByRole('group',{name:'Island quick settings',exact:true});assert.equal(await settings.getByRole('switch').count(),2)
 const disc=async(sw,on)=>{const g=await sw.locator('.island-toggle-disc').evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {w:r.width,h:r.height,radius:parseFloat(s.borderTopLeftRadius),paint:s.backgroundColor}});assert.equal(g.w,g.h);assert.ok(g.w>=44&&g.radius>=24);assert.equal(g.paint,on?'rgb(35, 101, 216)':'rgb(220, 225, 232)');assert.equal(await sw.locator('.island-idle-toggle-state').innerText(),on?'On':'Off')}
 await disc(toggle,true);await disc(settings.getByRole('switch',{name:'Fullscreen'}),false)

 await snap(page,'idle-control-center')
 await toggle.focus();await toggle.press('Space');assert.equal(await toggle.getAttribute('aria-checked'),'false');await disc(toggle,false)
 await pill.click();await panel.waitFor({state:'hidden'});assert.equal(await face.count(),0);assert.equal(await pill.locator('.island-summary').innerText(),'Focus')
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),'off')
 await page.reload();await pill.waitFor();assert.equal(await face.count(),0)
 await pill.click();await panel.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false')
 await btn(panel,'Start timer').click();await btn(panel,'Pause timer').waitFor();await pill.click();assert.equal(await face.count(),0)
 await pill.click();await panel.waitFor();await btn(panel,'Pause timer').click();await btn(panel,'Resume timer').waitFor();await btn(panel,'Reset timer').click();assert.equal(await panel.locator('.island-time').innerText(),'25:00')
 await toggle.click();assert.equal(await toggle.getAttribute('aria-checked'),'true');await disc(toggle,true);await pill.click();await face.waitFor()
 // Explicitly turning the mascot on is its own device-local preference.
 // OS Reduce Motion still suppresses continuous CSS motion, but a deliberate
 // cat opt-in may show discrete reactions on desktop, just as on mobile.
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='running')
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.expression!=='calm')
 assert.equal(await face.evaluate(e=>e.getAnimations({subtree:true}).length),0)
 await page.reload();await face.waitFor()
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='running')
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.expression!=='calm')
 console.log('IDLE_EXPLICIT_DESKTOP_OS_REDUCE_VERIFIED')

 // Actual app Reduce Motion setting (independent of OS preference) must
 // freeze mood as well, without removing the idle switch.
 await openDesktopActions(page);await openSettingsTile(page,'Display & Offline')
 const display=page.getByRole('dialog',{name:'Display & Offline'});await display.waitFor();const reduce=display.getByRole('checkbox',{name:'Reduce motion'});await reduce.check()
 await btn(display,'Apply').click();await display.waitFor({state:'hidden'});await closeSettingsWindow(page)
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='paused')
 await page.waitForTimeout(4500);assert.equal(await face.getAttribute('data-expression'),'calm');assert.equal(await face.evaluate(e=>e.getAnimations({subtree:true}).length),0)
 console.log('IDLE_DESKTOP '+JSON.stringify({seen:sequence.slice(0,expected.length).map(r=>r.mood),distinctGeometry:new Set(sequence.slice(0,expected.length).map(r=>r.signature)).size,reactionCount,initial,faceBounds,persisted:true,osReduce:true,appReduce:true,simulatedHiddenVisibility:true,actualTimerWithAnimationOff:true}))
 await context.close()
 for(const width of [320,390]){
  const mobile=await browser.newContext({viewport:{width,height:844},hasTouch:true,isMobile:true,reducedMotion:'no-preference'})
  const p=await mobile.newPage();await p.goto(url)
  const button=p.locator('.island-pill'),cat=button.locator('.island-idle-cat'),pop=p.getByRole('region',{name:'Activity and focus timer'})
  await cat.waitFor();const geometry=await button.evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el,'::before'),f=el.querySelector('svg').getBoundingClientRect();return{width:r.width,height:r.height,painted:r.height-parseFloat(s.top)-parseFloat(s.bottom),hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+2)),faceInside:f.left>=r.left&&f.right<=r.right&&f.top>=r.top&&f.bottom<=r.bottom}})
  assert.equal(geometry.width,108);assert.ok(geometry.height===44&&geometry.painted>=27&&geometry.painted<=32&&geometry.hit&&geometry.faceInside,JSON.stringify(geometry))
  await assertLively(p,button,cat,()=>button.tap(),String(width))
  await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='paused');assert.equal(await cat.evaluate(e=>e.getAnimations({subtree:true}).length),0);await snap(p,'idle-mobile-'+width)
  const b=await box(button);await p.touchscreen.tap(b.x+b.width/2,b.y+2);await pop.waitFor()
  const sw=pop.getByRole('switch',{name:'Idle animation'});assert.ok((await box(sw)).height>=44);await sw.tap();assert.equal(await sw.getAttribute('aria-checked'),'false')
  await button.tap();await pop.waitFor({state:'hidden'});await settledPill(p);assert.equal(await cat.count(),0);assert.deepEqual(await box(button),b)
  console.log('IDLE_PHONE '+JSON.stringify({width,geometry,accessibleSwitch:true,offRestoresFocus:true}))
  await mobile.close()
 }
 console.log('ISLAND_IDLE_ANIMATION_PASS')
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
