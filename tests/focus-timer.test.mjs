import test from 'node:test'
import assert from 'node:assert/strict'
import {duration,resetTimer,normalizeTimer,startTimer,pauseTimer,remainingTimer,timerLabel} from '../src/features/focus/focus-timer.ts'
test('focus and break defaults and precise wall-clock resume',()=>{
 const t=startTimer(resetTimer('focus'),1000)
 assert.equal(remainingTimer(t,61_000),24*60_000)
 const paused=pauseTimer(t,61_000)
 assert.equal(remainingTimer(paused,900_000),24*60_000)
 const resumed=startTimer(paused,900_000)
 assert.equal(remainingTimer(resumed,960_000),23*60_000)
 assert.equal(duration('break'),300_000)
})
test('expired timer restores complete, never silently starts next phase',()=>{
 const t=startTimer(resetTimer('break'),1000)
 const restored=normalizeTimer(JSON.parse(JSON.stringify(t)),500_000)
 assert.deepEqual(restored,{mode:'break',remainingMs:0,deadline:null})
 assert.equal(timerLabel(remainingTimer(restored)), '00:00')
 assert.equal(startTimer(restored,500_000).deadline,800_000)
})
test('invalid persisted data falls back; clock changes bounded to session duration',()=>{
 for(const value of [null,{}, {mode:'evil',remainingMs:1,deadline:null},{mode:'focus',remainingMs:Infinity,deadline:null},{mode:'break',remainingMs:300_001,deadline:null}]){
  assert.deepEqual(normalizeTimer(value,0),resetTimer())
 }
 assert.equal(remainingTimer(startTimer(resetTimer('break'),1000),-999999),300_000)
 assert.equal(timerLabel(1001),'00:02')
})
