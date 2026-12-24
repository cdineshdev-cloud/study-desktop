/** Local wall-clock Pomodoro state. A suspended tab does not drift or
 * continuously write storage. No background notifications or remote calls. */
export const FOCUS_TIMER_KEY='study.desktop.focus-timer.v1'
export type TimerMode='focus'|'break'
export type FocusTimer={mode:TimerMode,remainingMs:number,deadline:number|null}
export const duration=(mode:TimerMode)=>(mode==='focus'?25:5)*60_000
export const resetTimer=(mode:TimerMode='focus'):FocusTimer=>({mode,remainingMs:duration(mode),deadline:null})
export function remainingTimer(timer:FocusTimer,now=Date.now()){return Math.max(0,Math.min(duration(timer.mode),timer.deadline===null?timer.remainingMs:timer.deadline-now))}
/** Advance only an actually running timer. Carry the original deadline
 * across the automatic break so suspended tabs/reopening do not grant extra
 * time, and never restart a completed or explicitly paused timer. */
export function advanceTimer(timer:FocusTimer,now=Date.now()):FocusTimer{
 if(timer.deadline===null||now<timer.deadline)return timer
 if(timer.mode==='focus'){
  const deadline=timer.deadline+duration('break')
  if(now<deadline)return {mode:'break',remainingMs:duration('break'),deadline}
  return resetTimer()
 }
 return resetTimer()
}
export function normalizeTimer(raw:unknown,now=Date.now()):FocusTimer{
 if(!raw||typeof raw!=='object')return resetTimer()
 const x=raw as Partial<FocusTimer>
 if((x.mode!=='focus'&&x.mode!=='break')||typeof x.remainingMs!=='number'||!Number.isFinite(x.remainingMs)||x.remainingMs<0||x.remainingMs>duration(x.mode)||!(x.deadline===null||typeof x.deadline==='number'&&Number.isFinite(x.deadline)))return resetTimer()
 const timer=advanceTimer(x as FocusTimer,now)
 if(timer.deadline===null)return {...timer}
 // Bound a backwards wall-clock correction just as before.
 return {...timer,deadline:now+remainingTimer(timer,now)}
}
export function startTimer(timer:FocusTimer,now=Date.now()):FocusTimer{
 if(timer.deadline!==null)return timer
 const left=timer.remainingMs>0?timer.remainingMs:duration(timer.mode)
 return {...timer,remainingMs:left,deadline:now+left}
}
export function pauseTimer(timer:FocusTimer,now=Date.now()):FocusTimer{const current=advanceTimer(timer,now);return {...current,remainingMs:remainingTimer(current,now),deadline:null}}
export function timerLabel(ms:number){const seconds=Math.ceil(Math.max(0,ms)/1000);return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')}
