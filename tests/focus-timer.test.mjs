import test from 'node:test'
import assert from 'node:assert/strict'
import {duration,resetTimer,normalizeTimer,advanceTimer,startTimer,pauseTimer,remainingTimer,timerLabel} from '../src/features/focus/focus-timer.ts'
test('focus and break defaults and precise wall-clock resume',()=>{
 const t=startTimer(resetTimer('focus'),1000)
 assert.equal(remainingTimer(t,61_000),24*60_000)
 const paused=pauseTimer(t,61_000)
 assert.equal(remainingTimer(paused,900_000),24*60_000)
 const resumed=startTimer(paused,900_000)
 assert.equal(remainingTimer(resumed,960_000),23*60_000)
 assert.equal(duration('break'),300_000)
})
test('expired break returns idle Focus, never starts another phase',()=>{
 const t=startTimer(resetTimer('break'),1000)
 const restored=normalizeTimer(JSON.parse(JSON.stringify(t)),500_000)
 assert.deepEqual(restored,resetTimer())
 assert.equal(timerLabel(remainingTimer(restored)), '25:00')
 assert.equal(startTimer(restored,500_000).deadline,2_000_000)
})
test('invalid persisted data falls back; clock changes bounded to session duration',()=>{
 for(const value of [null,{}, {mode:'evil',remainingMs:1,deadline:null},{mode:'focus',remainingMs:Infinity,deadline:null},{mode:'break',remainingMs:300_001,deadline:null}]){
  assert.deepEqual(normalizeTimer(value,0),resetTimer())
 }
 assert.equal(remainingTimer(startTimer(resetTimer('break'),1000),-999999),300_000)
 assert.equal(timerLabel(1001),'00:02')
})

test('Focus expiry starts the entire break at its exact deadline, even after suspension',()=>{
 const focus=startTimer(resetTimer(),1000),end=focus.deadline
 assert.equal(advanceTimer(focus,end-1),focus)
 const breakTimer=advanceTimer(focus,end)
 assert.deepEqual(breakTimer,{mode:'break',remainingMs:300_000,deadline:end+300_000})
 assert.equal(remainingTimer(breakTimer,end),300_000)
 assert.deepEqual(normalizeTimer(focus,end+123_456),breakTimer)
 assert.equal(remainingTimer(breakTimer,end+123_456),176_544)
 assert.deepEqual(normalizeTimer(focus,end+300_000),resetTimer())
 assert.deepEqual(normalizeTimer(focus,end+50*60_000),resetTimer())
 assert.deepEqual(advanceTimer(breakTimer,end+300_000),resetTimer())
})
test('Paused or historic completed timers never start; pause crossing boundary cannot resurrect Focus',()=>{
 const focus=startTimer(resetTimer(),1000),end=focus.deadline
 const paused=pauseTimer(focus,end-1000)
 assert.equal(advanceTimer(paused,end+400_000),paused)
 assert.deepEqual(normalizeTimer(paused,end+400_000),paused)
 const historic={mode:'focus',remainingMs:0,deadline:null}
 assert.deepEqual(normalizeTimer(historic,end+400_000),historic)
 const pausedBreak=pauseTimer(focus,end+1000)
 assert.deepEqual(pausedBreak,{mode:'break',remainingMs:299_000,deadline:null})
 assert.deepEqual(startTimer(pausedBreak,end+90_000),{...pausedBreak,deadline:end+389_000})
})
