import {collectionSearch} from '../collection-search-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Synthetic actual Chromium full collection visual export gate. No user data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})

async function prepare(page,touch){
 await page.goto(url);await page.locator('#files').waitFor()
 const raster=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
 const image='<figure data-asset="red" data-media="image" data-width="30" data-caption="QA linked raster"></figure>'
 const fixture={version:2,entries:[
 row('terms','','deck','QA Terms'),row('term-a','terms','card','Alpha term',{answer:'Exact Alpha meaning',trick:'Exact Alpha memory',html:'<p>Alpha extra</p>'}),row('term-b','terms','card','Beta term',{answer:'Exact Beta meaning தமிழ்',trick:'Exact Beta memory தமிழ்',html:'<p><strong>Beta extra தமிழ்</strong></p>'+image}),
 row('concepts','','concepts','QA Concepts'),row('concept-a','concepts','concept','Alpha concept',{label:'Topic',trick:'Alpha concept memory',html:'<p>Alpha concept extra</p>'}),row('concept-b','concepts','concept','Beta concept',{label:'Topic',answer:'Beta concept explanation தமிழ்',trick:'Beta concept memory தமிழ்',html:'<p><em>Beta concept extra தமிழ்</em></p>'+image})],
 prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'qa-red.png',mime:'image/png',data:raster}]}
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'});await backup.waitFor();await backup.locator('summary').filter({hasText:'Import older backup'}).click();const pick=page.waitForEvent('filechooser');await btn(backup,'Import older backup').click();await (await pick).setFiles({name:'card-menu.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
 const replace=page.getByRole('dialog',{name:'Replace this desktop?'});await replace.waitFor();await btn(replace,'Replace').click();await btn(page,'QA Terms.terms — Terms File').waitFor()
 await page.evaluate(()=>{window.__cardExports=[];new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n instanceof HTMLIFrameElement&&n.title==='Local note export')n.addEventListener('load',()=>{const a=n.contentDocument?.querySelector('article');if(!a)return;window.__cardExports.push({text:a.textContent,images:[...a.querySelectorAll('img')].map(i=>i.getAttribute('src'))});n.contentWindow.print=()=>{n.contentWindow.dispatchEvent(new Event('afterprint'))}})}).observe(document.body,{childList:true})})
}
const active=(page,id)=>page.locator('.window.active:not([hidden])[data-entry-id="'+id+'"]')
const menu=(page,name)=>page.getByRole('menu',{name:'Actions for '+name,exact:true})
const item=(m,name)=>m.getByRole('menuitem',{name,exact:true})
async function open(page,id,label,touch=false){const tile=btn(page,label);await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick();const win=active(page,id);await win.waitFor();return win}
async function close(win){await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})}
async function pixels(page,bytes){
 return page.evaluate(async b64=>{const b=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),v=>v.charCodeAt(0))],{type:'image/png'}));try{const c=new OffscreenCanvas(200,Math.ceil(b.height/4)),ctx=c.getContext('2d');ctx.drawImage(b,0,0,c.width,c.height);const d=ctx.getImageData(0,0,c.width,c.height).data;let red=0,ink=0;for(let i=0;i<d.length;i+=4){if(d[i]>210&&d[i+1]<80&&d[i+2]<100)red++;if(d[i]<180&&d[i+1]<180&&d[i+2]<180)ink++}return {red,ink}}finally{b.close()}},bytes.toString('base64'))
}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true})
 let page=await context.newPage();page.setDefaultTimeout(30000);await prepare(page,false)
 const desktopResults=[]
 let win=await open(page,'terms','QA Terms.terms — Terms File')
 await win.getByRole('switch',{name:'Flashcard mode'}).check()
 const term=win.locator('[data-card-id="term-b"]'),termFace=term.locator('.term-paper');await termFace.waitFor();assert.equal(await termFace.getAttribute('data-side'),'question')
 await termFace.click({button:'right'});let m=menu(page,'Beta term');await m.waitFor()
 assert.deepEqual(await m.getByRole('menuitem').allTextContents(),['Open details','Edit term','Pronounce','Duplicate term','Move term','Save as PDF','Save as PNG','Move term to Trash'])
 const dl=page.waitForEvent('download');await item(m,'Save as PNG').click();const png=await dl,bytes=await readFile(await png.path());assert.equal(png.suggestedFilename(),'Beta term.png');assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 const ink=await pixels(page,bytes);assert.ok(ink.red>100&&ink.ink>50)
 const captured=await page.evaluate(()=>window.__cardExports.at(-1));for(const text of ['Exact Beta meaning தமிழ்','Exact Beta memory தமிழ்','Beta extra தமிழ்'])assert.ok(captured.text.includes(text));assert.ok(!captured.text.includes('Alpha extra'));assert.equal(await termFace.getAttribute('data-side'),'question');desktopResults.push({termsPng:ink})
 await term.focus();await term.press('Shift+F10');m=menu(page,'Beta term');await m.waitFor();await item(m,'Open details').click();const details=page.getByRole('dialog',{name:'Beta term'});await details.waitFor();assert.ok((await details.innerText()).includes('Beta extra தமிழ்'));await btn(details,'Close dialog').click()
 await close(win)
 win=await open(page,'concepts','QA Concepts.concept — Concept File')
 await btn(win,'Flashcard').click();const concept=win.locator('[data-card-id="concept-b"]'),conceptFace=concept.locator('.collection-turn-face');await conceptFace.waitFor();assert.equal(await conceptFace.getAttribute('data-side'),'question')
 await conceptFace.click({button:'right'});m=menu(page,'Beta concept');await m.waitFor();await item(m,'Save as PDF').click()
 await page.waitForFunction(()=>window.__cardExports.some(x=>x.text.includes('Beta concept explanation தமிழ்')))
 const printed=await page.evaluate(()=>window.__cardExports.find(x=>x.text.includes('Beta concept explanation தமிழ்')));for(const text of ['Beta concept memory தமிழ்','Beta concept extra தமிழ்','Topic'])assert.ok(printed.text.includes(text));assert.ok(printed.images.some(x=>x?.startsWith('data:image/png')));assert.ok(!printed.text.includes('Alpha concept extra'));assert.equal(await conceptFace.getAttribute('data-side'),'question');desktopResults.push({conceptPdfPrepared:true})
 await btn(win,'Flashcard').click();const edit=btn(concept,'Edit Beta concept');await edit.focus();await edit.press('Shift+F10');m=menu(page,'Beta concept');await m.waitFor();await item(m,'Duplicate concept').click()
 const duplicate=btn(win,'Open concept: Beta concept copy');await duplicate.waitFor();const copy=duplicate.locator('xpath=ancestor::article[1]');await copy.click({button:'right'});m=menu(page,'Beta concept copy');await m.waitFor();await item(m,'Move concept to Trash').click();const confirm=page.getByRole('dialog',{name:'Move concept to Trash?'});await confirm.waitFor();await btn(confirm,'Move to Trash').click();await duplicate.waitFor({state:'detached'});assert.ok(await btn(win,'Open concept: Beta concept').isVisible());await close(win)
 await context.close()
 context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});page=await context.newPage();page.setDefaultTimeout(30000);await prepare(page,true)
 const cdp=await context.newCDPSession(page)
 async function hold(locator){await locator.scrollIntoViewIfNeeded();const b=await locator.boundingBox();assert.ok(b);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+b.height/2}]});await page.waitForTimeout(650);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
 const mobileResults=[]
 for(const [id,label,cardId,name,mode,faceSelector,flipLabel] of [['terms','QA Terms.terms — Terms File','term-b','Beta term','terms','.term-paper','Tap here to flip Beta term'],['concepts','QA Concepts.concept — Concept File','concept-b','Beta concept','concept','.collection-turn-face','Tap here to flip — to details: Beta concept']]){
  win=await open(page,id,label,true)
  if(mode==='terms')await win.getByRole('switch',{name:'Flashcard mode'}).check();else await btn(win,'Flashcard').tap()
  const card=win.locator('[data-card-id="'+cardId+'"]'),face=card.locator(faceSelector),flip=btn(card,flipLabel);await face.waitFor()
  const side=await face.getAttribute('data-side');await hold(flip);m=menu(page,name);await m.waitFor()
  assert.equal(await face.getAttribute('data-side'),side,'long press must not flip the card')
  await item(m,'Open details').tap();const detail=page.getByRole('dialog',{name:mode==='terms'?name:'Concept details'});await detail.waitFor();await btn(detail,'Close dialog').tap();assert.equal(await face.getAttribute('data-side'),side)
  await flip.tap();await card.locator(faceSelector+'[data-side="answer"]').waitFor();mobileResults.push({id,longPressMenu:true,noAccidentalFlip:true,dedicatedFlipWorks:true});await close(win)
 }
 console.log('TERM_CONCEPT_CARD_MENUS_VERIFIED '+JSON.stringify({desktop:desktopResults,mobile:mobileResults,keyboard:true,exactDuplicateTrash:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
