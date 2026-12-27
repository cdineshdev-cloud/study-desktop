/** Actual cross-origin native window lifecycle, completely synthetic frame. */
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),parent='https://project-8bwkj.vercel.app',pod='https://dc-podcast-streaming-app-hygu.vercel.app',oldPod='https://dc-podcast-streaming-app.vercel.app',pages='https://cdineshdev-cloud.github.io',path='/embed/study-desktop'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.json':'application/json'}
const child=`<!doctype html><html><body><button id="play">Play synthetic fixture</button><button id="fullscreen" onclick="document.getElementById(\'nested-video\').requestFullscreen().catch(e=>window.fullscreenError=e.name)">Full screen fixture</button><nav style="position:fixed;bottom:0;left:0;right:0;height:64px;display:flex;align-items:center;justify-content:flex-end"><button id="library" style="width:33%;height:44px">Library</button></nav><script>
document.getElementById('library').onclick=()=>{window.libraryOpened=true};
window.mountFullscreenFixture=()=>{const f=document.createElement('iframe');f.id='nested-video';f.src='https://www.youtube.com/embed/synthetic01';f.allow='fullscreen';f.allowFullscreen=true;f.style.cssText='width:240px;height:220px';document.body.append(f)};
window.commands=[];window.hellos=0;window.currentVideo=null;window.emitVideo=()=>{window.currentVideo={type:'study-desktop-pod-video-state',v:1,playing:true,loading:false,failed:false,hasTrack:true,title:'Synthetic visible video',canPrevious:false,canNext:false,canSeek:true,elapsedSeconds:5,durationSeconds:50,rate:1,rates:[1],playbackEpoch:17};parent.postMessage(window.currentVideo,${JSON.stringify(parent)})};window.token=Math.random();window.allowReady=false;window.emit=()=>parent.postMessage({type:'study-desktop-pod-ready',v:1},${JSON.stringify(parent)});
window.addEventListener('message',e=>{if(e.origin!==${JSON.stringify(parent)}||e.source!==parent)return;if(['study-desktop-pod-command','study-desktop-pod-video-command'].includes(e.data?.type))commands.push(e.data);if(JSON.stringify(e.data)===JSON.stringify({type:'study-desktop-pod-hello',v:1})){hellos++;if(allowReady){emit();if(currentVideo)parent.postMessage(currentVideo,${JSON.stringify(parent)})}}});
document.getElementById('play').onclick=()=>{window.played=true;parent.postMessage({type:'study-desktop-pod-state',v:1,playing:true,loading:false,failed:false,hasTrack:true,title:'Synthetic fixture',canPrevious:false,canNext:false,canSeek:true,elapsedSeconds:0,durationSeconds:20},${JSON.stringify(parent)})}
</script></body></html>`
let requests=0,oldRequests=0
async function routes(context,host){await context.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===host){let leaf=decodeURIComponent(u.pathname);if(host===pages)leaf=leaf.replace(/^\/study-desktop\/?/,'/');leaf=leaf.slice(1)||'index.html';if(leaf.includes('..'))return route.abort();try{return await route.fulfill({body:await readFile(join(dist,leaf)),contentType:mime[extname(leaf)]||'application/octet-stream'})}catch{return route.fulfill({status:404,body:'not found'})}}if(u.origin===oldPod){oldRequests++;return route.abort()}if(u.origin==='https://www.youtube.com'&&u.pathname==='/embed/synthetic01')return route.fulfill({contentType:'text/html',body:'<!doctype html><button onclick="document.documentElement.requestFullscreen().catch(e=>window.fullscreenError=e.name)">Native full screen fixture</button>'});if(u.origin===pod&&u.pathname==='/'&&u.search==='?view=downloads')return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Synthetic Downloads</h1>'});if(u.origin===pod&&u.pathname===path){requests++;return route.fulfill({contentType:'text/html',body:child})}return route.abort()})}
const snapshot=page=>page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const q=indexedDB.open(pointer?.active.name||'study-desktop');q.onsuccess=()=>ok(q.result);q.onerror=()=>bad(q.error)});try{return await Promise.all(['entries','positions','assets'].map(name=>new Promise((ok,bad)=>{const q=db.transaction(name,'readonly').objectStore(name).getAll();q.onsuccess=()=>ok(q.result);q.onerror=()=>bad(q.error)})))}finally{db.close()}})
const browser=await chromium.launch({headless:true})
try{
 for(const width of [320,390,1280]){
  const touch=width<500,ctx=await browser.newContext({viewport:{width,height:780},hasTouch:touch,isMobile:touch,colorScheme:touch?'light':'dark',serviceWorkers:'block'});await routes(ctx,parent)
  const page=await ctx.newPage();await page.addInitScript(()=>{
   const Native=window.IntersectionObserver
   window.IntersectionObserver=class extends Native{
    constructor(callback,options){super((entries,observer)=>{
     if(entries.some(entry=>entry.target instanceof HTMLIFrameElement&&entry.target.closest('.pod-system-window')&&entry.intersectionRatio<.5))window.podHiddenSeen=true;
     if(window.delayPodVisible&&entries.some(entry=>entry.target instanceof HTMLIFrameElement&&entry.target.closest('.pod-system-window')&&entry.intersectionRatio>=.5)){
      window.delayPodVisible=false;window.releasePodVisible=()=>{window.releasePodVisible=null;callback(entries,observer)}
     }else callback(entries,observer)
    },options)}
   }
  });try{await page.goto(parent+'/');const desktop=page.locator('#desktop .finder-desktop[role="region"]');await desktop.waitFor();assert.equal(await page.evaluate(()=>navigator.onLine),true,'Synthetic host lifecycle starts in online browser');const studyColor=touch?'#f4f7fc':'#202839';await page.waitForFunction(color=>document.querySelector('meta[name=theme-color]')?.content===color,studyColor);const initial=await snapshot(page),before=requests
  const icon=desktop.getByRole('button',{name:'Pod',exact:true}),box=await icon.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=width)
  const activate=l=>touch?l.tap():l.click()
  let openPod=()=>activate(icon)
  if(width===1280){
   // Existing v1 local groups without Pod still load with their historical
   // membership. The approved new system:Pod member moves its icon into the
   // group, without changing the host window, loading a frame or writing DB.
   await openDesktopActions(page);await page.getByRole('menuitem',{name:'Create App Group',exact:true}).click()
   const create=page.getByRole('dialog',{name:'Create App Group',exact:true});await create.waitFor();assert.equal(await create.getByRole('checkbox',{name:'Pod',exact:true}).count(),1)
   await create.getByRole('textbox',{name:'App Group name'}).fill('Existing v1 shortcut fixture');await create.getByRole('checkbox',{name:'Settings',exact:true}).check();await create.getByRole('button',{name:'Create App Group',exact:true}).click();await create.waitFor({state:'hidden'})
   const group=desktop.getByRole('button',{name:'Open App Group Existing v1 shortcut fixture'});await group.waitFor();await group.click();const popup=page.getByRole('dialog',{name:'App Groups',exact:true});await popup.waitFor();await popup.getByRole('button',{name:'Open Settings',exact:true}).waitFor();assert.equal(await popup.getByRole('button',{name:'Open Pod',exact:true}).count(),0)
   const groupState=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('study.desktop.app-groups.v1:study-desktop')))
   const previous=await groupState();assert.equal(previous.version,1);assert.deepEqual(previous.groups.map(g=>g.shortcuts),[['system:Settings']])
   assert.equal(requests,before);assert.deepEqual(await snapshot(page),initial)
   await popup.getByRole('button',{name:'Rename / edit shortcuts',exact:true}).click();await popup.getByRole('checkbox',{name:'Pod',exact:true}).check();await popup.getByRole('button',{name:'Save App Group',exact:true}).click()
   const groupedIcon=popup.getByRole('button',{name:'Open Pod',exact:true});await groupedIcon.waitFor();assert.equal(await groupedIcon.count(),1);assert.equal(await icon.count(),0);const groupedBox=await groupedIcon.boundingBox();assert.ok(groupedBox.width>=44&&groupedBox.height>=44&&groupedBox.x>=0&&groupedBox.x+groupedBox.width<=width)
   const next=await groupState();assert.equal(next.version,1);assert.deepEqual(next.groups,[{...previous.groups[0],shortcuts:['system:Settings','system:Pod']}]);assert.deepEqual(await snapshot(page),initial);assert.equal(requests,before)
   await popup.getByRole('button',{name:'Close dialog',exact:true}).click();await popup.waitFor({state:'hidden'})
   openPod=async()=>{await group.click();await groupedIcon.waitFor();await groupedIcon.click();await popup.waitFor({state:'hidden'})}
   console.log('PASS existing App Groups v1 entries preserved; Pod grouped exclusively without frame/network')
  }
  assert.equal(requests,before);await openPod()
  const win=page.locator('[data-system-window="Pod"]'),iframe=win.locator('iframe'),shell=win.locator('.pod-system-window');await iframe.waitFor({state:'attached'})
  assert.equal(await iframe.getAttribute('src'),pod+path);assert.equal(await iframe.getAttribute('sandbox'),'allow-scripts allow-same-origin');assert.equal(await iframe.getAttribute('referrerpolicy'),'no-referrer')
  const frame=await (await iframe.elementHandle()).contentFrame();await frame.waitForFunction(()=>typeof window.hellos==='number'&&window.hellos>0)
  await page.evaluate(({origin,oldOrigin})=>{const f=document.querySelector('iframe');for(const refused of ['https://wrong.example',oldOrigin])window.dispatchEvent(new MessageEvent('message',{origin:refused,source:f.contentWindow,data:{type:'study-desktop-pod-ready',v:1}}));window.dispatchEvent(new MessageEvent('message',{origin,source:window,data:{type:'study-desktop-pod-ready',v:1}}))},{origin:pod,oldOrigin:oldPod})
  await frame.evaluate(()=>{parent.postMessage({type:'study-desktop-pod-ready',v:2},'https://project-8bwkj.vercel.app');parent.postMessage({type:'study-desktop-pod-ready',v:1,url:'https://evil.example'},'https://project-8bwkj.vercel.app')})
  await page.waitForTimeout(200);assert.equal(await shell.getAttribute('data-connected'),'false')
  await frame.evaluate(()=>{window.allowReady=true});await shell.locator('iframe').waitFor({state:'visible'});assert.equal(await shell.getAttribute('data-connected'),'true');assert.equal(requests,before+1);assert.equal(oldRequests,0,'Retired Pod origin must not receive a request')
  const podColor=touch?'#ffffff':'#090c0a'
  await page.waitForFunction(color=>document.querySelector('meta[name=theme-color]')?.content===color,podColor)
  const chrome=await page.evaluate(()=>{
   const win=document.querySelector('[data-system-window="Pod"]'),body=win.querySelector('.pod-system-window'),header=win.querySelector(':scope > header'),trigger=document.querySelector('#dock-trigger'),dash=trigger?.querySelector('.dock-handle-dash'),island=document.querySelector('.island-pill'),box=el=>el?.getBoundingClientRect()
   return {online:navigator.onLine,theme:document.documentElement.dataset.theme,meta:document.querySelector('meta[name=theme-color]')?.content,systemBar:getComputedStyle(document.documentElement).getPropertyValue('--study-system-bar'),window:getComputedStyle(win).backgroundColor,body:getComputedStyle(body).backgroundColor,header:getComputedStyle(header).backgroundColor,dashTop:dash&&trigger?box(dash).top-box(trigger).top:null,dashHeight:box(trigger)?.height,islandBottom:box(island)?.bottom,dockVisible:!!document.querySelector('#dock:not([hidden])')}
  })
  assert.equal(chrome.online,true);assert.equal(chrome.theme,'System');assert.equal(chrome.meta,podColor);assert.equal(chrome.systemBar.trim(),podColor)
  const rgb=touch?'rgb(255, 255, 255)':'rgb(9, 12, 10)'
  assert.equal(chrome.window,rgb);assert.equal(chrome.body,rgb);assert.equal(chrome.header,touch?rgb:'rgb(17, 22, 18)')
  if(touch){
   assert.ok(Math.abs(chrome.dashTop-6)<1);assert.ok(chrome.dashHeight>=44)
   const nav=await frame.locator('nav').boundingBox();assert.ok(nav&&chrome.islandBottom<=nav.y+1,'Island must clear the synthetic bottom navigation')
   await frame.getByRole('button',{name:'Library',exact:true}).tap();assert.equal(await frame.evaluate(()=>window.libraryOpened),true)
  }else assert.equal(chrome.dockVisible,true)
  console.log('POD_CHROME_NATIVE',width,JSON.stringify(chrome))
  // The canonical Pod frame alone may delegate fullscreen to its official
  // nested player. Camera, microphone, location, payment and display capture
  // stay denied. Exercise both child and grandchild real user gestures.
  assert.match(await iframe.getAttribute('allow'),/fullscreen https:\/\/dc-podcast-streaming-app-hygu\.vercel\.app/)
  assert.equal(await iframe.getAttribute('allowfullscreen'),'')
  for(const feature of ['camera','microphone','geolocation','payment','display-capture'])assert.match(await iframe.getAttribute('allow'),new RegExp(feature+" 'none'"))
  if(width===1280){
   await frame.evaluate(()=>window.mountFullscreenFixture())
   const nested=frame.locator('#nested-video')
   await frame.getByRole('button',{name:'Full screen fixture'}).click()
   await page.waitForFunction(()=>document.fullscreenElement===document.querySelector('[data-system-window="Pod"] iframe'))
   await frame.waitForFunction(()=>document.fullscreenElement===document.getElementById('nested-video'))
   const fullRect=await nested.boundingBox(),view=await page.evaluate(()=>({w:innerWidth,h:innerHeight}));assert.ok(fullRect&&Math.abs(fullRect.width-view.w)<2&&Math.abs(fullRect.height-view.h)<2)
   await page.evaluate(()=>document.exitFullscreen());await page.waitForFunction(()=>document.fullscreenElement===null)
   await nested.contentFrame().getByRole('button',{name:'Native full screen fixture'}).click()
   await page.waitForFunction(()=>document.fullscreenElement===document.querySelector('[data-system-window="Pod"] iframe'))
   await nested.contentFrame().locator('html:fullscreen').waitFor()
   await page.evaluate(()=>document.exitFullscreen());await page.waitForFunction(()=>document.fullscreenElement===null)
   await nested.evaluate(el=>el.remove())
   console.log('PASS real nested fullscreen: Pod button and official iframe gesture; restricted permissions unchanged')
  }
  const downloads=win.getByRole('link',{name:/Offline downloads/});assert.equal(await downloads.getAttribute('href'),pod+'/?view=downloads');assert.equal(await downloads.getAttribute('rel'),'noopener noreferrer');assert.ok((await downloads.boundingBox()).height>=44);
  const identity=await frame.evaluate(()=>token);await frame.getByRole('button',{name:'Play synthetic fixture'}).click();assert.equal(await frame.evaluate(()=>played),true)
  const childTabPromise=page.waitForEvent('popup');await downloads.click();const childTab=await childTabPromise;await childTab.getByRole('heading',{name:'Synthetic Downloads'}).waitFor();assert.equal(childTab.url(),pod+'/?view=downloads');await frame.waitForFunction(()=>commands.some(c=>c.action==='pause'));await childTab.close()
  const header=win.locator(':scope > header');await page.evaluate(()=>window.podHiddenSeen=false);await activate(header.getByRole('button',{name:'Minimize window',exact:true}).filter({visible:true}));await win.waitFor({state:'hidden'});assert.equal(await iframe.count(),1);await page.waitForFunction(color=>document.querySelector('meta[name=theme-color]')?.content===color,studyColor)
  await page.waitForFunction(()=>window.podHiddenSeen===true);await page.evaluate(()=>window.delayPodVisible=true);await openPod();await win.waitFor({state:'visible'});await page.waitForFunction(color=>document.querySelector('meta[name=theme-color]')?.content===color,podColor);assert.equal(await page.locator('[data-system-window="Pod"]').count(),1);assert.equal(await frame.evaluate(()=>token),identity);assert.equal(requests,before+1)
  assert.match(await page.locator('.island-pill').getAttribute('aria-label')||'',/Synthetic fixture/)
  // Visible video minimize uses the exact same browsing context and keeps a
  // real-size player viewport available; audio minimize above remains hidden.
  await page.waitForFunction(()=>typeof window.releasePodVisible==='function')
  const helloBefore=await frame.evaluate(()=>hellos);await frame.evaluate(()=>window.emitVideo())
  // Refusal while the geometry proof is deliberately held is correct.
  await page.waitForTimeout(100)
  assert.ok(!(await page.locator('.island-pill').getAttribute('aria-label')||'').includes('Synthetic visible video'))
  await page.evaluate(()=>window.releasePodVisible())
  await page.waitForFunction(()=>document.querySelector('.island-pill')?.getAttribute('aria-label')?.includes('Synthetic visible video'))
  assert.ok(await frame.evaluate(()=>hellos)>helloBefore,'restored visibility must request a fresh snapshot after the delayed observer');
  const beforeVideoCommands=await frame.evaluate(()=>commands.filter(c=>c.type==='study-desktop-pod-video-command').length)
  await activate(header.getByRole('button',{name:'Minimize window',exact:true}).filter({visible:true}))
  await win.locator(':scope > .pod-floating-header').waitFor()
  const floatRect=await iframe.boundingBox(),outer=await win.boundingBox()
  assert.ok(floatRect&&floatRect.width>=200&&floatRect.height>=200&&floatRect.x>=0&&floatRect.x+floatRect.width<=width&&floatRect.y>=0&&floatRect.y+floatRect.height<=780)
  assert.ok(outer.width<=332&&outer.height<=368)
  assert.equal(await iframe.count(),1);assert.equal(await frame.evaluate(()=>token),identity);assert.equal(requests,before+1)
  await page.waitForTimeout(200)
  assert.equal(await frame.evaluate(()=>commands.filter(c=>c.type==='study-desktop-pod-video-command').length),beforeVideoCommands,'visible minimize must not send pause')
  await activate(win.getByRole('button',{name:'Restore Pod window',exact:true}))
  await win.locator(':scope > .pod-floating-header').waitFor({state:'detached'})
  assert.equal(await frame.evaluate(()=>token),identity);assert.equal(requests,before+1)
  console.log('PASS visible video floating/restored, single iframe, geometry and no pause command',width,JSON.stringify(floatRect))

  await activate(header.getByRole('button',{name:'Close window',exact:true}).filter({visible:true}));await win.waitFor({state:'detached'});await page.waitForFunction(color=>document.querySelector('meta[name=theme-color]')?.content===color,studyColor);assert.equal(await iframe.count(),0);assert.deepEqual(await snapshot(page),initial)
  await openPod();await iframe.waitFor({state:'attached'});const newFrame=await(await iframe.elementHandle()).contentFrame();await newFrame.waitForFunction(()=>typeof window.hellos==='number'&&window.hellos>0);assert.equal(requests,before+2);assert.notEqual(await newFrame.evaluate(()=>token),identity)
  await newFrame.evaluate(()=>window.allowReady=true);await page.waitForFunction(()=>document.querySelector('.pod-system-window')?.getAttribute('data-connected')==='true');const offlineIdentity=await newFrame.evaluate(()=>token);await ctx.setOffline(true);assert.equal(await iframe.count(),1);assert.equal(await shell.getAttribute('data-connected'),'true');assert.equal(await newFrame.evaluate(()=>token),offlineIdentity);assert.equal(await downloads.getAttribute('href'),pod+'/?view=downloads');assert.deepEqual(await snapshot(page),initial)
  if(width===1280){
   // Moving Pod out after exercising its grouped lifecycle restores the
   // original desktop launcher without an extra frame or data write.
   await activate(header.getByRole('button',{name:'Close window',exact:true}).filter({visible:true}));await win.waitFor({state:'detached'})
   const group=desktop.getByRole('button',{name:'Open App Group Existing v1 shortcut fixture'}),popup=page.getByRole('dialog',{name:'App Groups',exact:true});await group.click();await popup.getByRole('button',{name:'Rename / edit shortcuts',exact:true}).click();await popup.getByRole('checkbox',{name:'Pod',exact:true}).uncheck();await popup.getByRole('button',{name:'Save App Group',exact:true}).click();await popup.getByRole('button',{name:'Open Settings',exact:true}).waitFor();assert.equal(await popup.getByRole('button',{name:'Open Pod',exact:true}).count(),0);await popup.getByRole('button',{name:'Close dialog',exact:true}).click();await popup.waitFor({state:'hidden'});await icon.waitFor();assert.deepEqual(await snapshot(page),initial);assert.equal(requests,before+2)
  }
  console.log('PASS native Pod system window',width,'lazy exact frame, invalid and previous-origin readiness refused, same frame minimized, cleanup, DB unchanged')
  }finally{await ctx.close()}
 }
 const before=requests,ctx=await browser.newContext({viewport:{width:1280,height:780},serviceWorkers:'block'});await routes(ctx,pages);const page=await ctx.newPage();await page.goto(pages+'/study-desktop/');await page.locator('#desktop').getByRole('button',{name:'Pod',exact:true}).click();const win=page.locator('[data-system-window="Pod"]');await win.getByText('Pod in Study Desktop is available on the primary Study Desktop site only.').waitFor();assert.equal(await win.locator('iframe').count(),0);assert.equal(requests,before);assert.equal(oldRequests,0,'No previous-origin requests on any product route');assert.equal(await win.getByRole('link',{name:'Open Pod separately'}).getAttribute('href'),pod+'/');await ctx.close();console.log('PASS Pages fallback no frame/network')
}finally{await browser.close()}
