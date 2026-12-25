/** Isolated native caret/format-state regression. Never opens real user data.
 * Playwright fill on <input type=color> is the supported form operation, NOT
 * a physical OS color dialog test; trusted keyboard selection is separate.
 * Run STUDY_COLOR_BASELINE=1 to prove mismatch on exact unmodified runtime. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile, stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const baseline=process.env.STUDY_COLOR_BASELINE==='1',dist=resolve(process.argv[2]||'dist')
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(!['GET','HEAD'].includes(req.method)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/',stamp=1700000000000
const row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
const first={text:'Alpha red',color:'#b42331',highlight:'#ffe090'},second={text:'Beta blue',color:'#203fa0',highlight:'#bae7c8'},third={text:'Gamma pink',color:'#942b80',highlight:'#fbd0dd'}
const authored=[first,second,third],html=authored.map(x=>'<p><span style="color: '+x.color+'"><mark data-color="'+x.highlight+'" style="background-color: '+x.highlight+'; color: inherit">'+x.text+'</mark></span></p>').join('')+'<p>Plain text</p>'
const fixture={version:2,entries:[row('notes','','notes','Color Notes'),row('note','notes','note','Color fixture',{html}),row('stickies','','stickies','Color Stickies'),row('sticky','stickies','note','Color fixture',{html,label:'Study Desktop Sticky Note v1',color:'yellow'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const readMarks=editor=>editor.evaluate(el=>{const ed=el.editor,state=ed.state,selection=state.selection,hex=value=>{if(typeof value!=='string')return null;if(/^#[a-f0-9]{6}$/i.test(value))return value.toLowerCase();const match=value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i);return match?'#'+match.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):value};return {dom:document.getSelection()?.toString()||'',pm:state.doc.textBetween(selection.from,selection.to),from:selection.from,to:selection.to,color:hex(ed.getAttributes('textStyle').color),highlight:hex(ed.getAttributes('highlight').color),active:document.activeElement===el}})
let browser,context
try{
 browser=await chromium.launch({headless:true})
 for(const width of [320,390]){
  context=await browser.newContext({viewport:{width,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
  const page=await context.newPage(),errors=[],outside=[]
  page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{if(r.request().url().startsWith(url)||r.request().url().startsWith('blob:'))return r.continue();outside.push(r.request().url());return r.abort()})
  await page.goto(url);await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'color-state.dc'));await activateVerifiedFixture(page)
  for(const kind of ['sticky','note']){
   const notes=kind==='note',owner=notes?'notes':'stickies',tile=notes?'Color Notes.notes — Notes File':'Color Stickies.sticky — Sticky File'
   await btn(page,tile).tap()
   const win=page.locator('.window.active[data-entry-id="'+owner+'"]');await win.waitFor()
   const openEditor=async()=>{if(notes){await btn(win,'Edit note').click()}else await btn(win,'Edit sticky: Color fixture').click()}
   if(notes)await btn(win,'Open note Color fixture').click()
   await openEditor()
   const editor=win.getByRole('textbox',{name:notes?'Rich text content':'Sticky text',exact:true});await editor.waitFor()
   if(notes)await btn(win,'More formatting').click()
   const color=win.locator('input[type=color][aria-label="Text color"]'),highlight=win.locator('input[type=color][aria-label="Highlight color"]')
   await color.waitFor();await highlight.waitFor()
   const trace=[]
   const dismissEditorMenu=async()=>{const menu=page.getByRole('menu',{name:'Editor actions',exact:true});if(await menu.isVisible()){await menu.getByRole('menuitem').first().press('Escape');await menu.waitFor({state:'hidden'})}}
   const select=async x=>{
    await dismissEditorMenu()
    const line=editor.locator('p').filter({hasText:x.text})
    await line.scrollIntoViewIfNeeded();await line.tap()
    // Real keyboard selection, no DOM Range/ProseMirror command.
    await editor.press('Home');await editor.press('Shift+End')
    await page.waitForFunction(text=>{const el=document.querySelector('.window.active .editor.tiptap');const sel=el?.editor?.state.selection;return !!sel&&el.editor.state.doc.textBetween(sel.from,sel.to)===text&&document.getSelection()?.toString()===text},x.text)
    const marks=await readMarks(editor);assert.equal(marks.pm,x.text);assert.equal(marks.dom,x.text);assert.ok(marks.active&&marks.to>marks.from)
    return marks
   }
   const observe=async (x,phase)=>{
    const marks=await select(x);assert.equal(marks.color,x.color);assert.equal(marks.highlight,x.highlight)
    const result={phase,text:x.text,marks:{color:marks.color,highlight:marks.highlight},picker:{color:await color.inputValue(),highlight:await highlight.inputValue()}}
    result.match=result.marks.color===result.picker.color&&result.marks.highlight===result.picker.highlight;trace.push(result);console.log('COLOR_SELECTION '+JSON.stringify({width,kind,...result}))
   }
   for(const x of authored)await observe(x,'authored')
   // Apply chosen colors through the actual public native input. Advancing
   // to differently colored text must reset that picker before reapplying.
   const chosen={color:'#6c306c',highlight:'#dbe9af'}
   await select(first);await color.fill(chosen.color);await highlight.fill(chosen.highlight)
   await observe({...first,...chosen},'first applied')
   await observe(second,'next selection')
   const repeatedBefore={color:await color.inputValue(),highlight:await highlight.inputValue()}
   await color.fill(chosen.color);await highlight.fill(chosen.highlight)
   const repeatedActual=await select(second)
   // Browser automation may dispatch change even if value was already
   // identical. Record rather than overstate native OS dialog reproducibility.
   const repeatedApplied=repeatedActual.color===chosen.color&&repeatedActual.highlight===chosen.highlight
   if(!baseline)assert.ok(repeatedApplied,'Repeated chosen formatting did not apply to second span')
   console.log('EDITOR_COLOR_STATE '+JSON.stringify({width,kind,baseline,trace,repeatedBefore,repeatedActual,repeatedApplied}))
   if(baseline)assert.ok(trace.some(x=>!x.match),'Expected current uncontrolled picker mismatch')
   else assert.ok(trace.every(x=>x.match),'Picker does not reflect the selected authored marks')
   const expectedSecond={...second,color:repeatedActual.color,highlight:repeatedActual.highlight}
   if(!baseline){
    const defaultText=notes?'#000000':'#222222'
    const plain=await select({text:'Plain text'});assert.equal(plain.color,null);assert.equal(plain.highlight,null)
    assert.equal(await color.inputValue(),defaultText);assert.equal(await highlight.inputValue(),'#fff090')
    await editor.press('Control+a')
    await page.waitForFunction(()=>{const el=document.querySelector('.window.active .editor.tiptap'),sel=el?.editor?.state.selection;return !!sel&&!sel.empty&&el.editor.state.doc.textBetween(sel.from,sel.to,'\n').includes('Plain text')&&document.getSelection()?.toString().includes('Alpha red')})
    assert.equal(await color.inputValue(),defaultText);assert.equal(await highlight.inputValue(),'#fff090')
   }
   await dismissEditorMenu();await btn(win,notes?'Save note':'Save sticky').click()
   await btn(win,notes?'Edit note':'Edit sticky: Color fixture').waitFor()
   await openEditor();await editor.waitFor()
   if(notes)await btn(win,'More formatting').click()
   await color.waitFor();await highlight.waitFor()
   for(const x of [{...first,...chosen},expectedSecond,third]){
    const line=editor.locator('p').filter({hasText:x.text});await line.waitFor()
    const actual=await line.evaluate(el=>{const hex=value=>{const m=value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i);return m?'#'+m.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):value.toLowerCase()};const span=el.querySelector('span[style]'),mark=el.querySelector('mark[data-color]');return{color:hex(span.style.color),highlight:mark.dataset.color.toLowerCase(),text:el.textContent}})
    assert.deepEqual(actual,{color:x.color,highlight:x.highlight,text:x.text})
   }
   assert.equal(await editor.locator('p').filter({hasText:'Plain text'}).locator('span[style],mark').count(),0,'unformatted text preserved')
   await dismissEditorMenu();await btn(win,notes?'Cancel note editing':'Cancel sticky').click()
   await btn(win,'Close window').click();await win.waitFor({state:'detached'})
   console.log('EDITOR_COLOR_SAVE_REOPEN '+JSON.stringify({width,kind,unchangedThird:true,exactPersisted:true,nativeColorDialog:false}))
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[])
  await context.close();context=null
 }
 console.log('EDITOR_COLOR_STATE '+(baseline?'BASELINE_PROVED':'PASS'))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
