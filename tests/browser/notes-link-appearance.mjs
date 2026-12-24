import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
/** Actual saved/preview Notes links: local synthetic destination only. */
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),screens=process.env.STUDY_NOTE_LINK_SCREENSHOTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(req.method==='GET'&&leaf==='link-target'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end('<!doctype html><title>Synthetic safe link destination</title><p>Local test destination</p>')}if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/',destination=url+'link-target',origin=new URL(url).origin
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const row=(id,parentId,type,name,extra={})=>({id,parentId,type,name,updated:1700000000000,order:1700000000000,...extra})
const fixture=theme=>({version:2,entries:[row('notes','','notes','Link QA'),row('note','notes','note','Link fixture',{html:'<p>தமிழ் <a href="'+destination+'" rel="noopener noreferrer" target="_blank"><span style="color:#a32233">Reference link</span></a></p><p>Unsafe label: <a href="javascript:void(0)" rel="noopener noreferrer" target="_blank">Unsafe fixture</a></p><p>Preserved <strong>formatting</strong></p>'})],prefs:{id:'prefs',theme,wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]})
const contrast=(a,b)=>{const l=c=>{const v=c.slice(0,3).map(x=>{const s=x/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};const x=l(a),y=l(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
const appearance=async l=>{const result=await l.evaluate(el=>{const c=getComputedStyle(el),parse=s=>s.match(/[\d.]+/g)?.map(Number)||[];let bg;for(let p=el;p;p=p.parentElement){const s=getComputedStyle(p).backgroundColor,v=parse(s);if(v.length>=3&&(v.length===3||v[3]>=.95)){bg=s;break}}return {color:parse(c.color),background:parse(bg||getComputedStyle(document.body).backgroundColor),decoration:c.textDecorationLine,childColor:el.firstElementChild?getComputedStyle(el.firstElementChild).color:c.color,linkColor:c.color,href:el.getAttribute('href'),target:el.getAttribute('target'),rel:el.getAttribute('rel')}})
 assert.ok(result.color[2]>result.color[0]&&result.color[2]>result.color[1],JSON.stringify(result))
 assert.equal(result.childColor,result.linkColor,'Nested formatting must not hide link blue')
 assert.match(result.decoration,/underline/);assert.equal(result.href,destination)
 assert.equal(result.target,'_blank');assert.match(result.rel,/noopener/);assert.match(result.rel,/noreferrer/)
 const ratio=contrast(result.color,result.background);assert.ok(ratio>=4.5,JSON.stringify({ratio,result}));return {...result,ratio}
}
const clickLocal=async(context,l,touch)=>{const popupEvent=context.waitForEvent('page');if(touch)await l.tap();else await l.click();const popup=await popupEvent;await popup.waitForURL(destination);await popup.getByText('Local test destination',{exact:true}).waitFor();await popup.close()}
const stored=page=>page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});try{return await new Promise((resolve,reject)=>{const r=db.transaction('entries','readonly').objectStore('entries').get('note');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{db.close()}})
const snap=async(page,name)=>{if(screens){await mkdir(screens,{recursive:true});await page.screenshot({path:join(screens,name+'.png')})}}
let browser
try{
 browser=await chromium.launch({headless:true})
 const themes=(process.env.STUDY_NOTE_LINK_THEMES||'Light,Dark,Focus,Retro').split(',')
 for(const [i,theme] of themes.entries()){
  const touch=i%2===1,width=touch?390:1280,height=touch?844:900
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'})
  const external=[];await context.route('**/*',r=>{const u=new URL(r.request().url());if(/^https?:$/.test(u.protocol)&&u.origin!==origin){external.push(u.href);return r.abort()}return r.continue()})
  const page=await context.newPage();page.setDefaultTimeout(30000);await page.goto(url);await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  await btn(backup,'Import Study Desktop backup').click()
  await (await chooser).setFiles(await portableFixture(fixture(theme),'link-fixture.json'))
  await backup.getByRole('alert').filter({hasText:/unsafe or unsupported rich text/}).waitFor({state:'visible'})
  const safe=fixture(theme);safe.entries[1].html=safe.entries[1].html.replace(' href="javascript:void(0)"','')
  const safePick=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click()
  await (await safePick).setFiles(await portableFixture(safe,'link-fixture-safe.dc'))
  await activateVerifiedFixture(page);
  const tile=btn(page,'Link QA.notes — Notes File');await tile.waitFor()
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme)
  if(touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active[data-entry-id="notes"]');await win.waitFor();await btn(win,'Open note Link fixture').click()
  const reader=win.locator('.notes-reader-body .rich'),readLink=reader.getByRole('link',{name:'Reference link'})
  await readLink.waitFor();assert.equal(await reader.getByRole('link',{name:'Unsafe fixture'}).count(),0)
  const inertAnchor=reader.locator('a:not([href])').filter({hasText:'Unsafe fixture'});assert.ok(await inertAnchor.evaluate(el=>getComputedStyle(el).color===getComputedStyle(el.parentElement).color&&getComputedStyle(el).textDecorationLine==='none'),'Sanitized non-link must look like ordinary text')
  const before=await stored(page),readProof=await appearance(readLink)
  assert.match(before.html,/Preserved <strong>formatting/);await snap(page,'notes-link-reader-'+theme.replaceAll(' ','-'))
  await clickLocal(context,readLink,touch)
  await btn(win,'Edit note').click();const editor=win.locator('.notes-editor-fields .tiptap'),editLink=editor.getByRole('link',{name:'Reference link'});await editLink.waitFor()
  const editProof=await appearance(editLink)
  const pageCount=context.pages().length
  if(touch)await editLink.tap();else await editLink.click()
  assert.equal(context.pages().length,pageCount,'Ordinary editing click must not navigate')
  assert.equal(await editor.evaluate(el=>el.contains(document.activeElement)),true)
  await snap(page,'notes-link-editor-'+theme.replaceAll(' ','-'))
  await btn(win,'Preview draft').click();const preview=win.locator('.notes-draft-preview .rich'),previewLink=preview.getByRole('link',{name:'Reference link'});await previewLink.waitFor()
  const previewProof=await appearance(previewLink);await clickLocal(context,previewLink,touch)
  await btn(win,'Cancel note editing').click();await reader.waitFor();assert.deepEqual(await stored(page),before,'Reading/previewing/cancelling must leave saved HTML and metadata exact')
  assert.deepEqual(external,[],'No third-party traffic')
  console.log('NOTES_LINK '+JSON.stringify({theme,width,touch,reader:readProof.ratio,editor:editProof.ratio,preview:previewProof.ratio,blue:readProof.linkColor,clickReader:true,clickPreview:true,editNoNavigation:true,exactSaved:true}))
  await context.close()
 }
 console.log('NOTES_LINK_APPEARANCE_PASS')
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
