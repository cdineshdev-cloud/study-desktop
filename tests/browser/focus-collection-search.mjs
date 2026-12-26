import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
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


async function verify(win,label,touch,trigger='Open '+label.toLowerCase(),inputRole='searchbox',max=340){
 const button=btn(win,trigger),search=win.getByRole(inputRole,{name:label,exact:true})
 await button.waitFor();assert.equal(await search.count(),0)
 if(touch){const r=await button.boundingBox();assert.ok(r.width>=44&&r.height>=44);await button.tap()}else await button.click()
 await search.waitFor();assert.ok(await search.evaluate(e=>e===document.activeElement))
 const geometry=await search.evaluate(e=>{const w=e.parentElement,b=w.getBoundingClientRect(),i=e.getBoundingClientRect(),s=w.querySelector(':scope>svg').getBoundingClientRect(),c=getComputedStyle(w),q=getComputedStyle(e);return {width:b.width,left:b.left,right:b.right,viewport:innerWidth,inputWidth:i.width,iconInside:s.left>=b.left&&s.right<=b.right,outerOutline:c.outlineStyle,innerOutline:q.outlineStyle,innerShadow:q.boxShadow}})
 assert.ok(geometry.width<=max+1&&geometry.left>=-1&&geometry.right<=geometry.viewport+1&&geometry.inputWidth>=44&&geometry.iconInside&&geometry.outerOutline==='solid'&&geometry.innerOutline==='none'&&geometry.innerShadow==='none',JSON.stringify({label,geometry}))
 await search.fill('தமிழ்');await search.press('Escape')
 if(label==='Search this folder'){assert.equal(await search.inputValue(),'தமிழ்');await btn(win,'Clear search').click()}else{await button.waitFor();await button.click();assert.equal(await search.inputValue(),'தமிழ்');await btn(win,'Clear '+label.toLowerCase()).click();await search.press('Escape')}
 await button.waitFor();assert.ok(await button.evaluate(e=>e===document.activeElement))
 return geometry.width
}
try{
 browser=await chromium.launch({headless:true})
 for(const width of [320,390,820,1280]){
  const touch=width<=820;context=await browser.newContext({viewport:{width,height:844},isMobile:touch,hasTouch:touch,deviceScaleFactor:1});const page=await context.newPage();page.setDefaultTimeout(25000);await page.goto(url);await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  const now=1700000000000, entries=[['terms','deck','Terms'],['notes','notes','Notes'],['concepts','concepts','Concepts'],['flows','flowcharts','Flows'],['sticky','stickies','Sticky']].map(([id,type,name])=>({id,type,name,parentId:'',updated:now,order:now}))
  entries.push(
   {id:'styled-note',type:'note',name:'Styled note',parentId:'notes',updated:now,order:1,html:'<p>cyber<strong>security</strong> தமிழ்<strong>மொழி</strong></p>'},
   {id:'ordinary-note',type:'note',name:'Ordinary note',parentId:'notes',updated:now,order:2,html:'<p>ordinary material</p>'},
   {id:'styled-card',type:'card',name:'Styled term',parentId:'terms',updated:now,order:1,trick:'Memory hook',html:'<p>cyber<strong>security</strong> தமிழ்<strong>மொழி</strong></p>'},
   {id:'ordinary-card',type:'card',name:'Ordinary term',parentId:'terms',updated:now,order:2,trick:'Memory hook',html:'<p>ordinary material</p>'})
  const fixture={version:2,entries,prefs:{id:'prefs',theme:'Focus',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
  await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'fixture.json'));await activateVerifiedFixture(page)
  for(const [id,label] of [['terms','Search terms'],['notes','Search notes'],['concepts','Search concepts'],['flows','Search flowcharts'],['sticky','Search sticky notes']]){
   const tile=page.locator('[data-file-id="'+id+'"] .file-tile');await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()
   const win=page.locator('.window.active:not([hidden])');await win.waitFor()
   const n=await verify(win,label,touch,undefined,undefined,280);console.log('FOCUS_COLLECTION_SEARCH_NATIVE '+JSON.stringify({width,touch,id,label,widthOfOuter:n}))
   if(id==='notes'||id==='terms'){
    const searchField=await collectionSearch(win,label)
    for(const q of ['cybersecurity','தமிழ்மொழி']){
     await searchField.fill(q)
     if(id==='notes'){await btn(win,'Open note Styled note').waitFor();await page.waitForFunction(()=>{const win=document.querySelector('.window.active');return win?.querySelectorAll('.notes-card').length===1&&win.querySelector('.notes-card').getAttribute('aria-label')==='Styled note note preview'&&!!win.querySelector('.notes-card button[aria-label="Open note Styled note"]')})}
     else await page.waitForFunction(()=>{const win=document.querySelector('.window.active');return win?.querySelectorAll('[data-card-id]').length===1&&win.querySelector('[data-card-id]').dataset.cardId==='styled-card'})
     console.log('STYLED_COLLECTION_SEARCH_NATIVE '+JSON.stringify({width,id,q,exact:true}))
    }
   }
   await btn(win,'Close window').click();await win.waitFor({state:'detached'})
  }
  await context.close();context=undefined
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
