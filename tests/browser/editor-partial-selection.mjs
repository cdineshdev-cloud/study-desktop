/** Native partial-range formatting gate for all shared learning editors.
 * Uses fresh browser contexts, synthetic local fixture rows, trusted keyboard
 * range extension and real mouse/touch toolbar activations. A mobile CDP
 * long-hold probe distinguishes real native word selection from unsupported
 * emulation; physical Android/iOS handles are not being simulated by JS.
 * Playwright's color input fill is a form-level change, not an OS picker test.
 */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(!['GET','HEAD'].includes(req.method)||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,stamp=1700000000000
const plain='Left color தமிழ் right',guard='Guard untouched.',html='<p>'+plain+'</p><p>'+guard+'</p>'
const row=(id,parentId,type,name,extra={})=>({id,parentId,type,name,updated:stamp,order:stamp,...extra})
const rows=[row('terms','','deck','Partial Terms'),row('term','terms','card','Partial term',{answer:'Meaning unchanged',trick:'Memory unchanged',html}),row('notes','','notes','Partial Notes'),row('note','notes','note','Partial note',{html}),row('concepts','','concepts','Partial Concepts'),row('concept','concepts','concept','Partial concept',{label:'Topic',answer:'Concept unchanged',trick:'Memory unchanged',html}),row('stickies','','stickies','Partial Stickies'),row('sticky','stickies','note','Partial sticky',{label:'Study Desktop Sticky Note v1',color:'yellow',html})]
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const activate=(locator,touch)=>touch?locator.tap():locator.click()
const readStore=page=>page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected DB creation'))}});try{return await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets'],'readonly'),a=tx.objectStore('entries').getAll(),b=tx.objectStore('assets').getAll();tx.oncomplete=()=>ok({entries:a.result.sort((x,y)=>x.id.localeCompare(y.id)),assets:b.result});tx.onabort=()=>bad(tx.error);tx.onerror=()=>bad(tx.error)})}finally{db.close()}})
async function seed(page){await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.evaluate(async rows=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected DB creation'))}});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite'),s=tx.objectStore('entries'),count=s.count();count.onsuccess=()=>{if(count.result!==0){tx.abort();return}for(const row of rows)s.put(row)};tx.oncomplete=ok;tx.onabort=()=>bad(Error('Synthetic test context was not fresh'));tx.onerror=()=>bad(tx.error)})}finally{db.close()}},rows);await page.reload();await page.locator('#desktop .finder-desktop[role="region"]').waitFor()}
async function openEditor(page,kind,touch){const owner={term:'terms',note:'notes',concept:'concepts',sticky:'stickies'}[kind],label={term:'Partial Terms.terms — Terms File',note:'Partial Notes.notes — Notes File',concept:'Partial Concepts.concept — Concept File',sticky:'Partial Stickies.sticky — Sticky File'}[kind]
 const tile=btn(page,label);await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()
 const win=page.locator('.window.active:not([hidden])[data-entry-id="'+owner+'"]');await win.waitFor()
 if(kind==='note')await activate(btn(win,'Open note Partial note'),touch)
 const editLabel={term:'Edit Partial term',note:'Edit note',concept:'Edit Partial concept',sticky:'Edit sticky: Partial sticky'}[kind]
 let scope=kind==='term'?page.getByRole('dialog',{name:'Edit term',exact:true}):win
 const edit=async()=>{await activate(btn(win,editLabel),touch);await scope.locator('.editor.tiptap').waitFor()}
 await edit()
 const editor=scope.locator('.editor.tiptap'),bar=scope.getByRole('toolbar',{name:'Formatting',exact:true}),save=async()=>{await activate(btn(scope,kind==='note'?'Save note':kind==='sticky'?'Save sticky':'Save'),touch);await editor.waitFor({state:'hidden'});await btn(win,editLabel).waitFor()}
 const close=async()=>{await activate(btn(scope,kind==='note'?'Cancel note editing':kind==='sticky'?'Cancel sticky':kind==='concept'?'Cancel concept edit':'Cancel'),touch);await editor.waitFor({state:'hidden'});await activate(btn(win,'Close window'),touch);await win.waitFor({state:'hidden'})}
 return {editor,bar,scope,edit,save,close}
}
// Observe browser/ProseMirror selection without changing either.
const selection=(editor,previous=null)=>editor.evaluate((el,previous)=>new Promise(resolve=>{const deadline=performance.now()+400;const read=()=>{const state=el.editor.state,s=state.selection,dom=document.getSelection(),inside=n=>!!n&&el.contains(n),value={from:s.from,to:s.to,selected:state.doc.textBetween(s.from,s.to),dom:dom?.toString()||'',domInside:inside(dom?.anchorNode)&&inside(dom?.focusNode),active:document.activeElement===el,collapsed:s.empty};if(previous===null||(value.from!==previous.from||value.to!==previous.to)&&value.selected===value.dom||performance.now()>=deadline)resolve(value);else requestAnimationFrame(read)};requestAnimationFrame(read)}),previous)
async function waitSelection(page,editor,word){await page.waitForFunction(({word,selector})=>{const el=[...document.querySelectorAll(selector)].find(e=>e.getClientRects().length&&!e.closest('[hidden],[inert]'));const ed=el?.editor,s=ed?.state.selection;return !!s&&ed.state.doc.textBetween(s.from,s.to)===word&&document.getSelection()?.toString()===word&&el.contains(document.getSelection()?.anchorNode)}, {word,selector:'.editor.tiptap'});const result=await selection(editor);assert.equal(result.selected,word,JSON.stringify(result));assert.equal(result.dom,word,JSON.stringify(result));assert.ok(!result.collapsed&&result.domInside,JSON.stringify(result));return result}
function wordStart(word){const start=plain.indexOf(word);assert.ok(start>=0);return start+1}
async function partialKeySelection(page,editor,word,touch){
 const paragraph=editor.locator('p').first();await paragraph.scrollIntoViewIfNeeded();await activate(paragraph,touch)
 const platform=await page.evaluate(()=>navigator.platform||'');await page.keyboard.press(/Mac|iP(hone|[oa]d)/.test(platform)?'Meta+Home':'Control+Home')
 let s=await selection(editor)
 // Native selectionchange is asynchronous; wait for the observed caret
 // after touch and keyboard events before validating or navigating.
 if(!s.collapsed&&s.dom===''){await page.waitForFunction(()=>{const el=[...document.querySelectorAll('.editor.tiptap')].find(e=>e===document.activeElement);return el?.editor.state.selection.empty&&document.getSelection()?.isCollapsed});s=await selection(editor)}
 // Some Chromium runtimes map Ctrl+Home to a platform/window shortcut.
 // Fall back to bounded genuine arrow navigation, not injected selection.
 for(let i=0;s.active&&s.collapsed&&s.from>1&&i<plain.length+guard.length+4;i++){const before=s.from;await page.keyboard.press('ArrowLeft');s=await selection(editor,s);assert.ok(s.from<before,'Native caret did not move left: '+JSON.stringify(s))}
 assert.ok(s.active&&s.collapsed&&s.from===1,'Expected native document-start caret: '+JSON.stringify(s))
 const target=wordStart(word)
 for(let i=0;s.from!==target&&i<plain.length;i++){assert.ok(s.from<target&&s.collapsed,JSON.stringify(s));const before=s.from;await page.keyboard.press('ArrowRight');s=await selection(editor,s);assert.ok(s.from>before,'Native caret did not advance: '+JSON.stringify(s))}
 assert.equal(s.from,target,'Native caret missed target')
 for(let i=0;s.selected!==word&&i<word.length;i++){const before=s.to;await page.keyboard.press('Shift+ArrowRight');s=await selection(editor,s);assert.ok(s.from===target&&s.to>before&&word.startsWith(s.selected),'Native partial selection did not grow by prefix: '+JSON.stringify(s))}
 assert.equal(s.selected,word);return waitSelection(page,editor,word)
}
// Uses a DOM Range only to read word geometry for actual CDP touchscreen
// coordinates. Never calls Selection.addRange or changes editor selection.
async function touchWordProbe(page,cdp,editor,word){const line=editor.locator('p').first();await line.scrollIntoViewIfNeeded();const point=await line.evaluate((el,word)=>{const it=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);for(let n=it.nextNode();n;n=it.nextNode()){const i=n.textContent.indexOf(word);if(i<0)continue;const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+word.length);const b=r.getBoundingClientRect();return{x:(b.left+b.right)/2,y:(b.top+b.bottom)/2,hit:el.contains(document.elementFromPoint((b.left+b.right)/2,(b.top+b.bottom)/2))}}throw Error('Missing fixture word')},word);assert.ok(point.hit,JSON.stringify(point));await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});await page.waitForTimeout(800);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(250)
 const result=await selection(editor),menu=page.getByRole('menu',{name:'Editor actions',exact:true});assert.equal(await menu.count(),0,'Touch long-hold must not be replaced by app Select All / Editor actions menu: '+JSON.stringify(result));
 if(result.dom!==word){if(result.dom.trim()===word)return{mode:'trusted-touch-word-plus-browser-space',result};assert.equal(result.dom,'','Touch selected unintended text: '+JSON.stringify(result));return{mode:'native-selection-not-exposed-by-emulation',result}}
 await waitSelection(page,editor,word);return{mode:'trusted-touch-selected-exact-word',result}
}
const readMarks=editor=>editor.evaluate(el=>{const {doc}=el.editor.state,blocks=[];doc.descendants(node=>{if(!node.isTextblock)return;const chars=[];node.descendants(child=>{if(child.isText)for(const ch of child.text)chars.push({ch,marks:Object.fromEntries(child.marks.map(m=>[m.type.name,Object.fromEntries(Object.entries(m.attrs).filter(([,v])=>v!=null))]))});return true});blocks.push(chars);return false});return blocks})
const normColor=value=>{if(typeof value!=='string')return value;const m=value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i);return m?'#'+m.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):value.toLowerCase()}
async function assertFormatting(editor,word,expected,otherWord,otherExpected={}){const blocks=await readMarks(editor),text=blocks.map(b=>b.map(c=>c.ch).join(''));assert.deepEqual(text,[plain,guard],'Formatting changed or removed text');const a=Array.from(plain.slice(0,plain.indexOf(word))).length,b=a+Array.from(word).length;
 const c=otherWord?Array.from(plain.slice(0,plain.indexOf(otherWord))).length:-1,d=otherWord?c+Array.from(otherWord).length:-1
 for(const [index,char] of blocks[0].entries()){
  const want=index>=a&&index<b?expected:otherWord&&index>=c&&index<d?otherExpected:{};const actual=Object.fromEntries(Object.entries(char.marks).map(([k,v])=>[k,typeof v.color==='string'?normColor(v.color):true]));assert.deepEqual(actual,want,JSON.stringify({index,char,expected:want}))
 }
 assert.ok(blocks[1].every(c=>Object.keys(c.marks).length===0),'Unselected guard paragraph was styled')
}
const requireControl=async(loc,touch)=>{await loc.waitFor({state:'visible'});assert.ok(await loc.isEnabled(),'Control disabled: '+await loc.getAttribute('aria-label'));if(touch){const rect=await loc.boundingBox();assert.ok(rect&&rect.width>=43.9&&rect.height>=43.9,'Mobile control not 44px: '+JSON.stringify({label:await loc.getAttribute('aria-label'),rect}))}}
let browser,context
try{
 browser=await chromium.launch({headless:true})
 for(const [width,height,touch] of [[1280,800,false],[390,844,true],[320,780,true]].filter(([width])=>!process.env.STUDY_PARTIAL_EDITOR_WIDTH||String(width)===process.env.STUDY_PARTIAL_EDITOR_WIDTH)){
  context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',deviceScaleFactor:1})
  const page=await context.newPage(),errors=[],outside=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{if(r.request().url().startsWith(url)||r.request().url().startsWith('blob:'))return r.continue();outside.push(r.request().url());return r.abort()})
  await seed(page);let before=await readStore(page),cdp=touch?await context.newCDPSession(page):null
  for(const kind of ['term','note','concept','sticky'].filter(kind=>!process.env.STUDY_PARTIAL_EDITOR_KIND||kind===process.env.STUDY_PARTIAL_EDITOR_KIND)){
   const {editor,bar,scope,edit,save,close}=await openEditor(page,kind,touch),markWord='color',tamilWord='தமிழ்'
   const image=btn(scope,'Insert image');if(kind==='term'||kind==='concept')assert.equal(await image.count(),0,'Terms and Concepts must not offer an Add image insertion control');if(kind==='note')assert.ok(await image.isVisible(),'Notes still needs image insertion')
   const touchSelection=touch?await touchWordProbe(page,cdp,editor,markWord):{mode:'desktop-native-keyboard-selection'}
   if(touchSelection.mode!=='trusted-touch-selected-exact-word')await partialKeySelection(page,editor,markWord,touch)
   for(const [label,mark] of [['Bold','bold'],['Italic','italic'],['Underline','underline'],['Strikethrough','strike']]){
    const control=btn(bar,label);await requireControl(control,touch);await activate(control,touch);await waitSelection(page,editor,markWord);assert.equal(await control.getAttribute('aria-pressed'),'true',label+' active state');await assertFormatting(editor,markWord,{[mark]:true});
    // Apply same command again, without reselecting. Exactly the selected
    // mark must disappear and the original text/range must survive.
    await activate(control,touch);await waitSelection(page,editor,markWord);assert.equal(await control.getAttribute('aria-pressed'),'false',label+' inactive state');await assertFormatting(editor,markWord,{})
   }
   if(kind==='note')await activate(btn(bar,'More formatting'),touch)
   const color=scope.locator('input[type=color][aria-label="Text color"]'),highlight=scope.locator('input[type=color][aria-label="Highlight color"]'),clearColor=btn(scope,'Clear text color'),clearHighlight=btn(scope,'Clear highlight')
   await color.waitFor();await highlight.waitFor();assert.equal(await clearColor.count(),0);assert.equal(await clearHighlight.count(),0)
   // Emulates keyboard/picker focus transfer; fill is the native HTML
   // color input's supported form operation, not a physical OS dialog.
   await color.focus();await color.fill('#b42331');await waitSelection(page,editor,markWord);await assertFormatting(editor,markWord,{textStyle:'#b42331'});await requireControl(clearColor,touch);await activate(clearColor,touch);await waitSelection(page,editor,markWord);await assertFormatting(editor,markWord,{})
   await highlight.focus();await highlight.fill('#ffe090');await waitSelection(page,editor,markWord);await assertFormatting(editor,markWord,{highlight:'#ffe090'});await requireControl(clearHighlight,touch);await activate(clearHighlight,touch);await waitSelection(page,editor,markWord);await assertFormatting(editor,markWord,{})
   // Real quick palette interactions are not native OS color inputs; test
   // one tap to open, one tap to select, then clear the exact same range.
   for(const [triggerName,swatchName,want,clear] of [['Text color palette','Set text color #1565c0',{textStyle:'#1565c0'},clearColor],['Highlight color palette','Set highlight color #a8d8ff',{highlight:'#a8d8ff'},clearHighlight]]){const trigger=btn(scope,triggerName);await requireControl(trigger,touch);await activate(trigger,touch);const swatch=btn(scope,swatchName);await requireControl(swatch,touch);await activate(swatch,touch);await swatch.waitFor({state:'hidden'});await waitSelection(page,editor,markWord);await assertFormatting(editor,markWord,want);await requireControl(clear,touch);await activate(clear,touch);await waitSelection(page,editor,markWord);await assertFormatting(editor,markWord,{})}
   // Focused original-report acceptance on a real 390px Note. The
   // shared mark engine is already exercised above for every editor/width.
   if(width===390&&kind==='note'){
    const bold=btn(bar,'Bold'),italic=btn(bar,'Italic'),underline=btn(bar,'Underline'),quote=btn(bar,'Quote'),exit=btn(scope,'Exit quote or code')
    await partialKeySelection(page,editor,plain,touch);await activate(bold,touch);await waitSelection(page,editor,plain);await assertFormatting(editor,plain,{bold:true})
    await partialKeySelection(page,editor,markWord,touch);await activate(bold,touch);await waitSelection(page,editor,markWord)
    // Every character except the removed word is still bold. Since the
    // paragraph is mixed, whole-range Bold first normalizes ON, then OFF.
    await assertFormatting(editor,markWord,{},plain,{bold:true})
    await partialKeySelection(page,editor,plain,touch);assert.equal(await bold.getAttribute('aria-pressed'),'false')
    await activate(bold,touch);await waitSelection(page,editor,plain);await assertFormatting(editor,plain,{bold:true})
    await activate(bold,touch);await waitSelection(page,editor,plain);await assertFormatting(editor,plain,{})
    await partialKeySelection(page,editor,markWord,touch)
    for(const control of [bold,italic,underline]){await activate(control,touch);await waitSelection(page,editor,markWord)}
    await color.focus();await color.fill('#203fa0');await waitSelection(page,editor,markWord)
    await highlight.focus();await highlight.fill('#dbe9af');await waitSelection(page,editor,markWord)
    const stacked={bold:true,italic:true,underline:true,textStyle:'#203fa0',highlight:'#dbe9af'}
    await assertFormatting(editor,markWord,stacked)
    await activate(italic,touch);await waitSelection(page,editor,markWord)
    const {italic:_removed,...remaining}=stacked;await assertFormatting(editor,markWord,remaining)
    for(const control of [clearHighlight,clearColor,bold,underline]){await activate(control,touch);await waitSelection(page,editor,markWord)}
    await assertFormatting(editor,markWord,{})
    // A collapsed caret toggles the current stored mark without modifying
    // existing content. Actual typing reflects it, undo/redo round-trips.
    const ranged=await selection(editor);await page.keyboard.press('ArrowLeft');const caret=await selection(editor,ranged);assert.ok(caret.collapsed,JSON.stringify(caret));assert.equal(await bold.getAttribute('aria-pressed'),'false')
    await activate(bold,touch);assert.equal(await bold.getAttribute('aria-pressed'),'true');await assertFormatting(editor,markWord,{})
    await page.keyboard.insertText('X');assert.equal(await editor.locator('strong').textContent(),'X')
    await activate(btn(bar,'Undo'),touch);await assertFormatting(editor,markWord,{})
    await activate(btn(bar,'Redo'),touch);assert.equal(await editor.locator('strong').textContent(),'X')
    await activate(btn(bar,'Undo'),touch);await assertFormatting(editor,markWord,{})
    // The exit action moves into the following normal paragraph; the
    // quoted/code paragraph and exact bilingual text remain intact.
    await partialKeySelection(page,editor,markWord,touch);await activate(quote,touch);await editor.locator('blockquote').waitFor()
    assert.equal(await editor.locator('blockquote').textContent(),plain);await requireControl(exit,touch);await activate(exit,touch)
    assert.ok(await editor.evaluate(el=>el.editor.state.selection.empty&&el.editor.state.selection.$from.parent.type.name==='paragraph'&&el.editor.state.selection.$from.parent.textContent==='Guard untouched.'))
    await activate(btn(bar,'Undo'),touch);await editor.locator('blockquote').waitFor({state:'detached'});await assertFormatting(editor,markWord,{})
    await partialKeySelection(page,editor,markWord,touch);await activate(btn(scope,'Code block'),touch);await editor.locator('pre').waitFor()
    assert.equal(await editor.locator('pre code').textContent(),plain);await requireControl(exit,touch);await activate(exit,touch)
    assert.ok(await editor.evaluate(el=>el.editor.state.selection.empty&&el.editor.state.selection.$from.parent.type.name==='paragraph'&&el.editor.state.selection.$from.parent.textContent==='Guard untouched.'))
    await activate(btn(bar,'Undo'),touch);await editor.locator('pre').waitFor({state:'detached'});await assertFormatting(editor,markWord,{})
    console.log('PARTIAL_EDITOR_STACKED_MIXED_CARET_QUOTE_CODE_PASS')
   }
   // Leave distinct formatting on English and Tamil range; surrounding
   // text and neighboring paragraph must remain completely unformatted.
   await activate(btn(bar,'Bold'),touch);await highlight.focus();await highlight.fill('#dbe9af');await waitSelection(page,editor,markWord);
   await partialKeySelection(page,editor,tamilWord,touch);await activate(btn(bar,'Italic'),touch);await color.focus();await color.fill('#203fa0');await waitSelection(page,editor,tamilWord);const english={bold:true,highlight:'#dbe9af'},tamil={italic:true,textStyle:'#203fa0'};await assertFormatting(editor,markWord,english,tamilWord,tamil)
   await save();const after=await readStore(page);assert.deepEqual(after.assets,before.assets);assert.deepEqual(after.entries.filter(r=>r.id!==kind),before.entries.filter(r=>r.id!==kind),'Formatting modified another collection/item');assert.notEqual(after.entries.find(r=>r.id===kind).html,before.entries.find(r=>r.id===kind).html);before=after;
   await edit();await editor.waitFor();await assertFormatting(editor,markWord,english,tamilWord,tamil)
   // Removal still works after a persisted document is reopened, without
   // deleting and typing back styled text. Exercise exact marked ranges.
   await partialKeySelection(page,editor,markWord,touch);await activate(btn(bar,'Bold'),touch);if(kind==='note')await activate(btn(bar,'More formatting'),touch);await requireControl(clearHighlight,touch);await activate(clearHighlight,touch);await waitSelection(page,editor,markWord);await assertFormatting(editor,markWord,{},tamilWord,tamil)
   await partialKeySelection(page,editor,tamilWord,touch);await activate(btn(bar,'Italic'),touch);await requireControl(clearColor,touch);await activate(clearColor,touch);await waitSelection(page,editor,tamilWord);await assertFormatting(editor,markWord,{})
   await save();const final=await readStore(page);assert.deepEqual(final.assets,before.assets);assert.deepEqual(final.entries.filter(r=>r.id!==kind),before.entries.filter(r=>r.id!==kind));before=final;await edit();await assertFormatting(editor,markWord,{});await close();
   console.log('PARTIAL_EDITOR_FORMATTING_PASS '+JSON.stringify({width,kind,touch,touchSelection:touchSelection.mode,exactEnglishAndTamil:true,allFourMarkToggleOnOff:true,colorAndHighlightClear:true,quickPalettes:true,saveReopenAndRemove:true,nativeColorDialog:false}))
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);await cdp?.detach();await context.close();context=null
 }
 console.log('PARTIAL_EDITOR_FORMATTING PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
