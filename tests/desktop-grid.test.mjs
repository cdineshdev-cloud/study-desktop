import assert from 'node:assert/strict'
import test from 'node:test'
import {desktopSlotPlan,movedDesktopSlots,desktopSlotAt,createTrailingClickGate,sparseDesktopTarget,adjacentDesktopSlot} from '../src/desktop/desktop-grid.ts'
test('one folder can occupy an actual blank slot rather than compacting to index 0',()=>{
 const rows=[{id:'a',slot:0}],next=movedDesktopSlots(rows,'a',7)
 assert.equal(next.get('a'),7)
 assert.equal(desktopSlotPlan([{id:'a',slot:7}]).get('a'),7)
 assert.deepEqual(rows,[{id:'a',slot:0}])
})
test('same-slot drops are a no-op and out-of-bounds drops refuse',()=>{
 const rows=[{id:'a',slot:4}]
 assert.equal(movedDesktopSlots(rows,'a',4),null)
 assert.equal(movedDesktopSlots(rows,'a',288),null)
 assert.equal(movedDesktopSlots(rows,'a',-1),null)
 assert.equal(movedDesktopSlots(rows,'missing',0),null)
})
test('occupied cell swaps positions without overwriting or shifting unrelated files',()=>{
 const rows=[{id:'a',slot:0},{id:'b',slot:4},{id:'c',slot:9}],next=movedDesktopSlots(rows,'a',4)
 assert.deepEqual([...next.entries()].sort(),[['a',4],['b',0],['c',9]])
 assert.equal(new Set(next.values()).size,3)
})
test('legacy missing, duplicate and huge slots normalize to vacant cells deterministically',()=>{
 const rows=[{id:'first',slot:1},{id:'dup',slot:1},{id:'missing'},{id:'huge',slot:Date.now()}]
 assert.deepEqual([...desktopSlotPlan(rows)], [['first',1],['dup',0],['missing',2],['huge',3]])
})
test('grid hit testing snaps on actual resolved column/row geometry and excludes outside/dock positions',()=>{
 const shape={widths:[80,80,80],row:100,gapX:8,gapY:6,left:106,top:100,rect:{left:0,right:362,top:80,bottom:740}}
 assert.equal(desktopSlotAt(shape,140,130),0)
 assert.equal(desktopSlotAt(shape,320,450),11)
 assert.equal(desktopSlotAt(shape,194,206),4)
 assert.equal(desktopSlotAt(shape,320,741),null)
 assert.equal(desktopSlotAt(shape,320,90),null)
})

test('new tap is never swallowed after drag, keyboard bypasses, trailing click consumes once',()=>{
 const gate=createTrailingClickGate();gate.arm(100)
 assert.equal(gate.consume(0,110),false,'assistive/keyboard click bypasses')
 assert.equal(gate.consume(1,120),true,'one compatibility click is suppressed')
 assert.equal(gate.consume(1,130),false,'the token cannot suppress a second click')
 gate.arm(140);gate.reset();assert.equal(gate.consume(1,141),false,'new pointerdown permits immediate fresh tap')
 gate.arm(200);assert.equal(gate.consume(1,1201),false,'expired token ignored')
})
test('sparse directional keys use actual columns and nearest occupied cell, not first-row item count',()=>{
 const slots=new Map([['source',0],['diagonal',5],['lower-aligned',6],['far',15]])
 assert.equal(sparseDesktopTarget(slots,'source',3,'ArrowDown'),'lower-aligned')
 assert.equal(sparseDesktopTarget(slots,'lower-aligned',3,'ArrowUp'),'source')
 assert.equal(sparseDesktopTarget(slots,'source',3,'ArrowLeft'),'source')
 assert.equal(sparseDesktopTarget(slots,'far',3,'Home'),'source')
 assert.equal(sparseDesktopTarget(slots,'source',3,'End'),'far')
})
test('sparse direction is deterministic under equal distances and no wrap',()=>{
 const slots=new Map([['right-below',8],['origin',4],['left-below',6],['right-same',5]])
 assert.equal(sparseDesktopTarget(slots,'origin',3,'ArrowDown'),'left-below')
 assert.equal(sparseDesktopTarget(slots,'origin',3,'ArrowRight'),'right-same')
 assert.equal(sparseDesktopTarget(slots,'right-same',3,'ArrowRight'),'right-same')
})

test('keyboard slot steps are exact and bounded, never wrap a row',()=>{
 assert.equal(adjacentDesktopSlot(0,7,'ArrowLeft'),null)
 assert.equal(adjacentDesktopSlot(0,7,'ArrowUp'),null)
 assert.equal(adjacentDesktopSlot(6,7,'ArrowRight'),null)
 assert.equal(adjacentDesktopSlot(7,7,'ArrowLeft'),null)
 assert.equal(adjacentDesktopSlot(287,7,'ArrowDown'),null)
 assert.equal(adjacentDesktopSlot(287,7,'ArrowRight'),null)
 assert.equal(adjacentDesktopSlot(285,7,'ArrowRight'),286)
 assert.equal(adjacentDesktopSlot(3,7,'ArrowDown'),10)
 assert.equal(adjacentDesktopSlot(10,7,'ArrowUp'),3)
 assert.equal(adjacentDesktopSlot(288,7,'ArrowLeft'),null)
})
