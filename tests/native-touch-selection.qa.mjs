/** Focused routing regression for native selection; trusted pointer traces
 * are represented explicitly here. Actual mobile gestures belong to browser QA. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {nativeEditableTarget,createTouchSelectionTracker} from '../src/desktop/native-touch-selection.ts'
const req=createRequire(join(resolve(process.argv[2]),'..','package.json'))
const {JSDOM}=req('jsdom')
const dom=new JSDOM('<input id="title"><input id="other"><button id="action">Action</button><textarea id="body"></textarea><div id="editor" contenteditable="true"><p id="text">தமிழ் hello</p><span id="disabled" contenteditable="false">not editable</span></div><div id="plain" contenteditable="plaintext-only">plain</div><div id="reader">readable</div>')
const doc=dom.window.document,el=id=>doc.getElementById(id)
Object.assign(globalThis,{window:dom.window,Element:dom.window.Element,Node:dom.window.Node})
let coarse=true
window.matchMedia=()=>({matches:coarse})
for(const id of ['title','body','editor','plain'])assert.equal(nativeEditableTarget(el(id)),el(id))
assert.equal(nativeEditableTarget(el('text').firstChild),el('editor'))
for(const id of ['disabled','reader','action'])assert.equal(nativeEditableTarget(el(id)),null)
const tracker=createTouchSelectionTracker(),pointer=(target,pointerType='touch',isTrusted=true)=>({target,pointerType,isTrusted,pointerId:1,isPrimary:true,button:pointerType==='mouse'?2:0})
const context=(target,pointerType='mouse',extra={})=>({target,pointerType,isTrusted:true,...extra})
assert.equal(tracker.nativeEditorSelection(),true)
tracker.pointerDown(pointer(el('text')))
assert.equal(tracker.nativeContext(context(el('text'))),true,'mouse-type context after trusted touch must be native')
assert.equal(tracker.nativeContext(context(el('title'))),false,'different editing host is not stale touch')
tracker.pointerEnd(pointer(el('text')))
assert.equal(tracker.nativeContext(context(el('editor'))),true,'contextmenu may follow pointerup')
assert.equal(tracker.nativeContext(context(el('editor'),'mouse',{isTrusted:false})),false,'synthetic event cannot establish native origin')
tracker.pointerDown(pointer(el('editor'),'mouse'))
assert.equal(tracker.nativeContext(context(el('editor'))),false,'real right-click on hybrid remains app context')
assert.equal(tracker.nativeEditorSelection(),false,'mouse selection keeps desktop Add to Terms')
tracker.pointerDown(pointer(el('title')))
tracker.keyboard({isTrusted:true})
assert.equal(tracker.nativeContext(context(el('title'))),false,'keyboard clears stale gesture')
assert.equal(tracker.nativeContext(context(el('title'),'touch')),true,'explicit native touch context')
assert.equal(tracker.nativeContext(context(el('body'),'mouse',{sourceCapabilities:{firesTouchEvents:true}})),true,'browser-reported touch-generated mouse context')
assert.equal(tracker.nativeContext(context(el('reader'),'touch')),false,'non-editable surfaces remain separately routed')
coarse=false
assert.equal(createTouchSelectionTracker().nativeEditorSelection(),false)
console.log('PASS native touch-origin routing and editor selection modality')
dom.window.close()
