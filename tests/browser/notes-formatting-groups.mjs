import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Native Notes-only rich formatting groups using synthetic local fixtures. */
import assert from 'node:assert/strict'
import {verifyUiContrast} from './ui-contrast-probe.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),screens=process.env.STUDY_NOTES_FORMAT_SCREENSHOTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/'
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const row=(id,parentId,type,name,extra={})=>({id,parentId,type,name,updated:1700000000000,order:1700000000000,...extra})
const fixture={version:2,entries:[row('notes','','notes','QA Notes'),row('note','notes','note','Toolbar fixture',{html:'<p>தமிழ் Heading</p><p>Table placeholder</p><p>InlineExample</p><p>const sample = 7;</p><p>Reference link</p><figure data-media="audio" data-src="https://example.invalid/legacy.mp3"></figure><figure data-media="video" data-src="https://example.invalid/legacy.mp4"></figure>'+Array.from({length:28},(_,i)=>'<p>Writing paragraph '+i+' — தமிழில் படிக்க.</p>').join('')})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
const snap=async(page,name)=>{if(screens){await mkdir(screens,{recursive:true});await page.screenshot({path:join(screens,name+'.png')})}}
let browser
try{
 browser=await chromium.launch({headless:true})
 for(const [width,height,touch] of [[1280,900,false],[390,844,true],[320,780,true]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'})
  const page=await context.newPage();page.setDefaultTimeout(30000)
  await page.route('https://example.invalid/**',r=>r.abort())
  await page.goto(url);await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  await btn(backup,'Import Study Desktop backup').click()
  const theme=width===1280?'Glassmorphism Light':width===390?'Glassmorphism Dark':'Bubble Glass'
  await (await chooser).setFiles(await portableFixture({...fixture,prefs:{...fixture.prefs,theme}},'toolbar-fixture.json'))
  await activateVerifiedFixture(page);await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme)
  const tile=btn(page,'QA Notes.notes — Notes File');await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active[data-entry-id="notes"]');await win.waitFor()
  await btn(win,'Open note Toolbar fixture').click();await btn(win,'Edit note').click()
  const toolbar=win.getByRole('toolbar',{name:'Formatting',exact:true}),body=win.getByRole('textbox',{name:'Rich text content'})
  await body.waitFor();await toolbar.waitFor()
  const layout=await win.evaluate(el=>{const host=el.querySelector('.notes-collection'),h=el.querySelector('.notes-editor-header'),t=el.querySelector('.notes-main-tools'),r=h.getBoundingClientRect(),title=h.querySelector('.notes-title-input').getBoundingClientRect(),save=h.querySelector('[aria-label="Save note"]').getBoundingClientRect();return {header:getComputedStyle(h).position,toolbar:getComputedStyle(t).position,rows:t.querySelectorAll('.notes-toolbar-row').length,titleContained:title.left>=r.left&&title.right<=r.right,saveContained:save.left>=r.left&&save.right<=r.right,overflow:host.scrollWidth-host.clientWidth}})
  assert.deepEqual(layout,{header:'sticky',toolbar:'sticky',rows:2,titleContained:true,saveContained:true,overflow:0})
  // Use an authored long synthetic note; scroll the real writing pane.
  const sticky=await win.evaluate(async el=>{const host=el.querySelector('.notes-collection'),header=el.querySelector('.notes-editor-header'),toolbar=el.querySelector('.notes-main-tools');host.scrollTop=200;await new Promise(requestAnimationFrame);const h=header.getBoundingClientRect(),t=toolbar.getBoundingClientRect(),r=host.getBoundingClientRect(),result={scrollTop:host.scrollTop,headerAtTop:h.top>=r.top-1&&h.top-r.top<=parseFloat(getComputedStyle(host).paddingTop)+host.clientTop+2,toolbarBelow:Math.abs(t.top-h.bottom)<3};host.scrollTop=0;await new Promise(requestAnimationFrame);return result})
  assert.ok(sticky.scrollTop>=180&&sticky.headerAtTop&&sticky.toolbarBelow,JSON.stringify(sticky))


  const size=toolbar.getByRole('combobox',{name:'Font size',exact:true}),style=toolbar.getByRole('combobox',{name:'Text style',exact:true}),more=btn(toolbar,'More formatting')
  assert.equal(await win.locator('.notes-advanced-tools').count(),0)
  const geo=await toolbar.evaluate(el=>{const r=el.getBoundingClientRect();return {toolbar:{left:r.left,right:r.right,width:r.width},controls:[...el.querySelectorAll('.notes-primary-format select,.notes-primary-format button')].map(c=>{const r=c.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {name:c.getAttribute('aria-label'),left:r.left,right:r.right,height:r.height,hit:c.contains(hit)}})}})
  assert.ok(geo.controls.every(c=>c.left>=geo.toolbar.left-1&&c.right<=geo.toolbar.right+1&&c.hit&&(!touch||c.height>=43.9)),JSON.stringify(geo))
  const primaryActions=['Bold','Italic','Underline','Strikethrough','Highlight','Bullets','Numbered list','Checklist','Undo','Redo','Quote','Copy selected text','Paste text','Insert image','Link diagram (flowchart)','Table','Inline code','Code block','Insert link','Preview draft','Add sticky (queued linked draft)']
  for(const label of primaryActions)assert.ok(await btn(toolbar,label).isVisible(),'Missing primary action: '+label)
  const legacyRefs=()=>body.evaluate(el=>el.editor.getJSON().content.filter(n=>n.type==='media').map(n=>[n.attrs.media,n.attrs.src]))
  const expectedRefs=[['audio','https://example.invalid/legacy.mp3'],['video','https://example.invalid/legacy.mp4']]
  assert.deepEqual(await legacyRefs(),expectedRefs)
  const sizeTextFits=()=>size.evaluate(el=>{const style=getComputedStyle(el),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');ctx.font=style.font;return el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)>=ctx.measureText(el.selectedOptions[0].textContent).width})
  assert.ok(await sizeTextFits(),'Font size text must be legible without ellipsis')
  await snap(page,'notes-format-'+width);await verifyUiContrast(toolbar,'select,button','Notes primary '+theme)
  const pickLine=async text=>{
   const line=body.locator('p,h1,h2,h3,pre').filter({hasText:text}).first()
   await line.scrollIntoViewIfNeeded()
   // Establish exact DOM selection even when the line wraps in mobile. The
   // test still invokes all formatting commands through actual toolbar UI;
   // verify TipTap has observed the same selection, not only the DOM range.
   await line.evaluate(el=>{el.closest('.tiptap').focus();const r=document.createRange();r.selectNodeContents(el);const selection=document.getSelection();selection.removeAllRanges();selection.addRange(r);document.dispatchEvent(new Event('selectionchange'))})
   await page.waitForFunction(text=>{const el=document.querySelector('.window.active .editor.tiptap');const ed=el?.editor;if(!ed)return false;const s=ed.state.selection;return ed.state.doc.textBetween(s.from,s.to)===text&&document.getSelection()?.toString()===text},text)
  }
  await pickLine('தமிழ் Heading');await style.selectOption('2');await body.locator('h2').waitFor();await pickLine('தமிழ் Heading');await size.selectOption('24px')
  await body.locator('h2 span[style*="font-size: 24px"]').waitFor();assert.ok(await sizeTextFits())
  const draftBefore=await body.evaluate(el=>{window.__qaNoteEditor=el.editor;return {html:el.editor.getHTML(),selection:el.editor.state.selection.toJSON()}})
  await btn(toolbar,'Preview draft').click();await win.getByLabel('Note draft preview',{exact:true}).waitFor();assert.equal(await body.isVisible(),false)
  await btn(toolbar,'Edit draft').click();await body.waitFor()
  const draftAfter=await body.evaluate(el=>({same:el.editor===window.__qaNoteEditor,html:el.editor.getHTML(),selection:el.editor.state.selection.toJSON()}))
  assert.deepEqual(draftAfter,{same:true,...draftBefore},'Preview/Edit must keep the same unsaved editor and selected range')
  await btn(toolbar,'Undo').click();assert.notEqual(await body.evaluate(el=>el.editor.getHTML()),draftBefore.html)
  await btn(toolbar,'Redo').click();assert.equal(await body.evaluate(el=>el.editor.getHTML()),draftBefore.html,'Preview/Edit must retain actual undo/redo history')
  // Queued sticky toolbar entry must reveal its actual fields on a long note,
  // then return to the previous writing place when cancelled.
  const priorScroll=await win.locator('.notes-collection').evaluate(el=>el.scrollTop)
  await btn(toolbar,'Add sticky (queued linked draft)').click()
  const queued=win.getByRole('region',{name:'Queue linked sticky',exact:true});await queued.waitFor()
  const queuedBody=queued.getByRole('textbox',{name:'Sticky text',exact:true});await queuedBody.waitFor()
  await page.waitForFunction(()=>document.activeElement?.matches('.sticky-collection-editor[aria-label="Sticky text"]'))
  const visible=await queuedBody.evaluate(el=>{const r=el.getBoundingClientRect(),host=el.closest('.notes-collection').getBoundingClientRect();const y=Math.min(r.bottom-2,host.bottom-2);return y>Math.max(r.top,host.top)&&el.contains(document.elementFromPoint(r.left+r.width/2,y))})
  assert.ok(visible,'Queued sticky editor must be exposed at a real visible hit point')
  assert.ok(await btn(win,'Save note').isDisabled())
  await btn(queued,'Cancel queued sticky').click();await queued.waitFor({state:'detached'})
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Add sticky (queued linked draft)')
  assert.ok(Math.abs(await win.locator('.notes-collection').evaluate(el=>el.scrollTop)-priorScroll)<3,'Cancel queued sticky restores previous document scroll')


  await more.click()
  const advanced=win.locator('.notes-advanced-tools');await advanced.waitFor()
  assert.deepEqual(await advanced.getByRole('group').evaluateAll(g=>g.map(x=>x.getAttribute('aria-label'))),['Text','Paragraph','Table','Code','Links & media','Editing'])
  assert.equal(await advanced.getByRole('button',{name:'Add table row',exact:true}).count(),0)
  for(const label of primaryActions)assert.equal(await btn(advanced,label).count(),0,'Duplicated primary action in advanced: '+label)
  for(const kind of ['audio','video','youtube'])assert.equal(await btn(advanced,'Insert '+kind+' URL').count(),0,'New media URL action must not be offered')
  await pickLine('தமிழ் Heading');await btn(advanced,'Text color palette').click();await btn(advanced,'Set text color #1565c0').click()
  await body.locator('h2 span[style*="color:"]').waitFor();await btn(advanced,'Clear text color').click()
  assert.equal(await body.locator('h2 span[style*="font-size: 24px"]').count(),1,'Removing color also removed chosen size')
  await snap(page,'notes-advanced-'+width);await verifyUiContrast(advanced,'button,legend','Notes advanced '+theme)
  await pickLine('Table placeholder');await body.press('End');await body.press('Enter')
  const tables=body.locator('table'),tableTools=advanced.getByRole('group',{name:'Table',exact:true})
  await btn(toolbar,'Table').click();await tables.waitFor();assert.equal(await tables.locator('tr').count(),3)
  await tables.locator('th').first().click()
  await btn(tableTools,'Add table row').click();assert.equal(await tables.locator('tr').count(),4)
  await btn(tableTools,'Add column').click();assert.equal(await tables.locator('tr').first().locator('th,td').count(),4)
  await btn(tableTools,'Delete table row').click();assert.equal(await tables.locator('tr').count(),3)
  await btn(tableTools,'Delete column').click();assert.equal(await tables.locator('tr').first().locator('th,td').count(),3)
  await snap(page,'notes-table-tools-'+width)
  await btn(tableTools,'Delete table').click();await tables.waitFor({state:'detached'})
  await pickLine('Table placeholder');await body.press('End');await body.press('Enter');await btn(toolbar,'Table').click();await tables.waitFor()
  const code=advanced.getByRole('group',{name:'Code',exact:true})
  await pickLine('InlineExample');await btn(toolbar,'Inline code').click();await body.locator('p code').filter({hasText:'InlineExample'}).waitFor()
  await pickLine('const sample = 7;');await btn(toolbar,'Code block').click();await body.locator('pre code').filter({hasText:'const sample = 7;'}).waitFor()
  const linkGroup=advanced.getByRole('group',{name:'Links & media',exact:true})
  await pickLine('Reference link');await btn(toolbar,'Insert link').click()
  const linkDialog=page.getByRole('dialog',{name:'Insert hyperlink',exact:true});await linkDialog.waitFor();await linkDialog.locator('input[inputmode=url]').fill('example.invalid/reference');await btn(linkDialog,'Insert').click();await linkDialog.waitFor({state:'hidden'})
  const reference=body.locator('a[href="https://example.invalid/reference"]');await reference.waitFor();assert.equal(await reference.textContent(),'Reference link')
  await pickLine('Reference link');await btn(toolbar,'Insert link').click()
  const editLink=page.getByRole('dialog',{name:'Edit hyperlink',exact:true});await editLink.waitFor()
  assert.equal(await editLink.locator('input[inputmode=url]').inputValue(),'https://example.invalid/reference')
  await editLink.locator('input[inputmode=url]').fill('https://example.invalid/edited');await btn(editLink,'Save link').click();await editLink.waitFor({state:'hidden'})
  const edited=body.locator('a[href="https://example.invalid/edited"]');await edited.waitFor();assert.equal(await edited.textContent(),'Reference link');assert.equal(await reference.count(),0)
  await pickLine('Reference link');await btn(linkGroup,'Remove link').click();await edited.waitFor({state:'detached'})
  assert.equal(await body.locator('p').filter({hasText:'Reference link'}).innerText(),'Reference link')
  await pickLine('Reference link');await btn(toolbar,'Insert link').click();await linkDialog.waitFor();await linkDialog.locator('input[inputmode=url]').fill('https://example.invalid/reference');await btn(linkDialog,'Insert').click();await linkDialog.waitFor({state:'hidden'});await reference.waitFor()
  assert.deepEqual(await legacyRefs(),expectedRefs,'Existing media references must survive unrelated edits')
  await btn(win,'Save note').click();await win.locator('.notes-reader-body .rich').waitFor()
  const saved=win.locator('.notes-reader-body .rich')
  assert.equal(await saved.locator('table tr').count(),3)
  assert.equal(await saved.locator('h2 span[style*="font-size: 24px"]').count(),1)
  assert.equal(await saved.locator('pre code').count(),1);assert.equal(await saved.locator('p code').count(),1)
  assert.equal(await saved.locator('a[href="https://example.invalid/reference"]').count(),1)
  const html=await saved.innerHTML();assert.match(html,/தமிழ்/)
  for(const [kind,src] of expectedRefs)assert.equal(await saved.locator('figure[data-media="'+kind+'"][data-src="'+src+'"]').count(),1,'Legacy URL lost from saved reader')
  await btn(win,'Edit note').click();await body.waitFor()
  assert.equal(await body.locator('table tr').count(),3);assert.ok(await body.locator('h2 span[style*="font-size: 24px"]').isVisible());assert.equal(await body.locator('pre code').count(),1)
  assert.deepEqual(await legacyRefs(),expectedRefs,'Existing media references lost on reopening');await btn(win,'Cancel note editing').click()
  console.log('NOTES_FORMATTING_GROUPS '+JSON.stringify({width,height,touch,theme,geo,groups:true,tableCrud:true,code:true,noNewMediaUrls:true,legacyMediaRefsPreserved:true,smartLinkEditUnlink:true,saveReopen:true,tamil:true}))
  await context.close()
 }
 console.log('NOTES_FORMATTING_GROUPS PASS')
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
