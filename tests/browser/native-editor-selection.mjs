import assert from 'node:assert/strict'

// This is a real keyboard-input gate. ProseMirror resolves "Mod" from the
// page's navigator.platform, while TipTap's Apple keymap maps Ctrl+A to the
// start of a textblock. The Linux Playwright runner's ControlOrMeta alias is
// therefore not an appropriate proxy for an emulated Apple keyboard.
// Observe the focus, trusted modifier and editor selection without setting
// a synthetic DOM Range or dispatching synthetic editor input.
async function observeSelection(editor,previous=null){
 return editor.evaluate((el,previous)=>new Promise(resolve=>{
  // Allow native selectionchange/ProseMirror DOM synchronization, but never
  // retry a keyboard gesture. A non-progressing selection will fail.
  const deadline=performance.now()+400
  const read=()=>{
   const dom=document.getSelection(),within=node=>!!node&&el.contains(node),pm=el.editor?.state
   const state={active:document.activeElement===el,domText:dom?.toString()||'',domCollapsed:dom?.isCollapsed,anchorWithin:within(dom?.anchorNode),focusWithin:within(dom?.focusNode),anchorOffset:dom?.anchorOffset,focusOffset:dom?.focusOffset,editorText:pm?.doc.textBetween(pm.selection.from,pm.selection.to,'\n'),editorFrom:pm?.selection.from,editorTo:pm?.selection.to,html:el.innerHTML}
   if(previous===null||(state.editorText!==previous&&state.domText===state.editorText)||performance.now()>=deadline)resolve(state)
   else requestAnimationFrame(read)
  }
  requestAnimationFrame(read)
 }),previous)
}
export async function selectAllRichText(editor,expected){
 assert.ok(expected.length>0,'Keyboard formatting fixture must be nonempty')
 const platform=await editor.evaluate(el=>{
  const platform=navigator.platform||''
  const controller=new AbortController(),events=[]
  const trace={controller,events}
  el.__studyNativeSelectionTrace=trace
  el.addEventListener('keydown',event=>events.push(event),{capture:true,signal:controller.signal})
  return {platform,userAgent:navigator.userAgent,appleMod:/Mac|iP(hone|[oa]d)/.test(platform),touchPoints:navigator.maxTouchPoints,appleKeymap:/Mac/.test(platform)||['iPad Simulator','iPhone Simulator','iPod Simulator','iPad','iPhone','iPod'].includes(platform)||(navigator.userAgent.includes('Mac')&&'ontouchend' in document)}
 })
 const shortcut=platform.appleMod?'Meta+a':'Control+a'
 // Linux WebKit touch emulation reports a Linux navigator.platform but a
 // Macintosh UA and touch, enabling TipTap's Apple-specific Ctrl+A binding.
 // The native test on that mixed environment must still exercise actual
 // formatting selection; it is not evidence of an iOS Select All shortcut.
 const mixedKeymap=platform.appleKeymap&&!platform.appleMod
 const mode=mixedKeymap?'mixed-emulation-caret-and-shift-arrows':'native-select-all-shortcut'
 let steps=0
 try{
  await editor.press(shortcut)
  let selection=await observeSelection(editor)
  if(mixedKeymap){
   const start=selection,context=JSON.stringify({platform,mode,shortcut,...start})
   assert.ok(start.active&&start.anchorWithin&&start.focusWithin&&start.domCollapsed&&start.domText===''&&start.editorText===''&&start.editorFrom===1&&start.editorTo===1,'Mixed-keymap Ctrl+A did not move to the start of the fixture '+context)
   // Each Shift+Right extends to the next native caret position. Complex
   // Unicode may advance multiple UTF-16 units at once, so require strict
   // prefix progress rather than one key per code point. The expected text
   // itself bounds the total number of gestures.
   while(selection.editorText!==expected&&steps<expected.length){
    const previous=selection.editorText
    await editor.press('Shift+ArrowRight');steps++
    selection=await observeSelection(editor,previous)
    const trace=JSON.stringify({platform,mode,steps,previous,...selection})
    assert.ok(selection.active&&selection.anchorWithin&&selection.focusWithin&&selection.editorFrom===start.editorFrom&&typeof selection.editorText==='string'&&selection.editorText.length>previous.length&&expected.startsWith(selection.editorText)&&selection.domText===selection.editorText,'Native Shift+Right did not extend the exact fixture prefix '+trace)
   }
  }
  const allEvents=await editor.evaluate(el=>(el.__studyNativeSelectionTrace?.events||[]).map(e=>({key:e.key,code:e.code,trusted:e.isTrusted,ctrl:e.ctrlKey,meta:e.metaKey,alt:e.altKey,shift:e.shiftKey,defaultPrevented:e.defaultPrevented})))
  const arrows=allEvents.filter(e=>e.key==='ArrowRight')
  const arrowSummary={expected:steps,observed:arrows.length,allTrustedShiftRight:arrows.every(e=>e.trusted&&e.shift&&!e.alt&&!e.ctrl&&!e.meta),first:arrows[0],last:arrows.at(-1)}
  const events=mixedKeymap?allEvents.filter(e=>e.key.toLowerCase()==='a'):allEvents
  const diagnostics={platform,mode,shortcut,selectAllShortcutVerified:!mixedKeymap,steps,arrowSummary,...selection,events},context=JSON.stringify(diagnostics)
  assert.ok(events.some(e=>e.trusted&&e.key.toLowerCase()==='a'&&e.meta===platform.appleMod&&e.ctrl!==platform.appleMod&&!e.alt&&!e.shift),'Trusted native modifier not delivered '+context)
  if(mixedKeymap)assert.ok(steps>0&&steps<=expected.length&&arrowSummary.observed===steps&&arrowSummary.allTrustedShiftRight,'Trusted native selection gestures missing '+context)
  assert.ok(selection.active&&selection.anchorWithin&&selection.focusWithin&&!selection.domCollapsed,'Native keyboard did not select text inside the active editor '+context)
  assert.equal(selection.domText,expected,'Native DOM selection is not the exact rich text '+context)
  assert.equal(selection.editorText,expected,'TipTap selection is not the exact rich text '+context)
  assert.ok(selection.editorTo>selection.editorFrom,'TipTap editor selection collapsed '+context)
  return diagnostics
 }finally{
  await editor.evaluate(el=>{el.__studyNativeSelectionTrace?.controller.abort();delete el.__studyNativeSelectionTrace}).catch(()=>{})
 }
}
