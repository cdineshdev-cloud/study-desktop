import assert from 'node:assert/strict'

// This is a real keyboard-input gate. ProseMirror resolves "Mod" from the
// page's navigator.platform, while TipTap's Apple keymap maps Ctrl+A to the
// start of a textblock. The Linux Playwright runner's ControlOrMeta alias is
// therefore not an appropriate proxy for an emulated Apple keyboard.
// Observe the focus, trusted modifier and editor selection without setting
// a synthetic DOM Range or dispatching synthetic editor input.
export async function selectAllRichText(editor,expected){
 const platform=await editor.evaluate(el=>{
  const platform=navigator.platform||''
  const controller=new AbortController(),events=[]
  const trace={controller,events}
  el.__studyNativeSelectionTrace=trace
  el.addEventListener('keydown',event=>events.push(event),{capture:true,signal:controller.signal})
  return {platform,userAgent:navigator.userAgent,appleMod:/Mac|iP(hone|[oa]d)/.test(platform),touchPoints:navigator.maxTouchPoints,appleKeymap:/Mac/.test(platform)||['iPad Simulator','iPhone Simulator','iPod Simulator','iPad','iPhone','iPod'].includes(platform)||(navigator.userAgent.includes('Mac')&&'ontouchend' in document)}
 })
 const shortcut=platform.appleMod?'Meta+a':'Control+a'
 try{
  await editor.press(shortcut)
  const selection=await editor.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>{
   const dom=document.getSelection(),within=node=>!!node&&el.contains(node),pm=el.editor?.state
   const trace=el.__studyNativeSelectionTrace
   trace?.controller.abort()
   resolve({active:document.activeElement===el,domText:dom?.toString()||'',domCollapsed:dom?.isCollapsed,anchorWithin:within(dom?.anchorNode),focusWithin:within(dom?.focusNode),anchorOffset:dom?.anchorOffset,focusOffset:dom?.focusOffset,editorText:pm?.doc.textBetween(pm.selection.from,pm.selection.to,'\n'),editorFrom:pm?.selection.from,editorTo:pm?.selection.to,html:el.innerHTML,events:(trace?.events||[]).map(e=>({key:e.key,code:e.code,trusted:e.isTrusted,ctrl:e.ctrlKey,meta:e.metaKey,alt:e.altKey,shift:e.shiftKey,defaultPrevented:e.defaultPrevented}))})
  })))
  const diagnostics={platform,shortcut,...selection},context=JSON.stringify(diagnostics)
  assert.ok(selection.events.some(e=>e.trusted&&e.key.toLowerCase()==='a'&&e.meta===platform.appleMod&&e.ctrl!==platform.appleMod&&!e.alt&&!e.shift),'Trusted native Select All modifier not delivered '+context)
  assert.ok(selection.active&&selection.anchorWithin&&selection.focusWithin&&!selection.domCollapsed,'Native Select All did not select text inside the active editor '+context)
  assert.equal(selection.domText,expected,'Native DOM selection is not the exact rich text '+context)
  assert.equal(selection.editorText,expected,'TipTap selection is not the exact rich text '+context)
  assert.ok(selection.editorTo>selection.editorFrom,'TipTap editor selection collapsed '+context)
  return diagnostics
 }finally{
  await editor.evaluate(el=>{el.__studyNativeSelectionTrace?.controller.abort();delete el.__studyNativeSelectionTrace}).catch(()=>{})
 }
}
