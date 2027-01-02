import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Edit3, ExternalLink, Flame, PinOff, Trash2 } from 'lucide-react'
import {
 activeHabits,
 computeDayStats,
 computeStreakAndResilience,
 downloadTrackerJsonFile,
 getTrackerAccent,
 parseTrackerDocument,
 serializeTrackerDocument,
 todayDateKey,
 toggleHabitForDate,
 type TrackerDocument
} from './tracker-model'
import { getDailyTrackerQuote, localDayNumber } from './tracker-quotes'
import { TrackerIconDisplay, openTrackerEditor } from './tracker-wizard'
import { items, patch, toast, trashed, type Entry, type StudyChange } from '../../storage/store'
import { modal } from '../../shared/common'

function clampPos(x: number, y: number, w = 260, h = 320) {
 const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
 const vh = typeof window !== 'undefined' ? window.innerHeight : 800
 return {
  x: Math.max(8, Math.min(Math.max(8, vw - w - 8), Math.round(x))),
  y: Math.max(12, Math.min(Math.max(12, vh - h - 78), Math.round(y)))
 }
}

function TrackerStickyWidget({
 entry,
 doc,
 onOpen
}: {
 entry: Entry
 doc: TrackerDocument
 onOpen: (id: string) => void
}) {
 const todayKey = todayDateKey()
 const [pos, setPos] = useState(() => clampPos(doc.preferences.widgetPosition.x, doc.preferences.widgetPosition.y))
 const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null)
 const dragRef = useRef<{ id: number; startX: number; startY: number; ox: number; oy: number; moved: boolean } | null>(null)
 const holdRef = useRef<number>(0)

 useEffect(() => {
  if (!dragRef.current) setPos(clampPos(doc.preferences.widgetPosition.x, doc.preferences.widgetPosition.y))
 }, [doc.preferences.widgetPosition.x, doc.preferences.widgetPosition.y])

 useEffect(() => {
  if (!ctx) return
const onPointer = (e: PointerEvent) => {
 if (e.target instanceof Element && e.target.closest('.tracker-widget-menu')) return
 setCtx(null)
}
  const onKey = (e: KeyboardEvent) => {
   if (e.key === 'Escape') setCtx(null)
  }
  window.addEventListener('pointerdown', onPointer)
  window.addEventListener('keydown', onKey)
  return () => { window.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey) }
 }, [ctx])

 const habits = useMemo(() => activeHabits(doc), [doc])
 const completedSet = useMemo(() => new Set(doc.logs[todayKey]?.completedIds ?? []), [doc, todayKey])
 const dayStats = useMemo(() => computeDayStats(doc, todayKey), [doc, todayKey])
 const streak = useMemo(() => computeStreakAndResilience(doc, todayKey), [doc, todayKey])
 const quote = useMemo(() => getDailyTrackerQuote(localDayNumber(todayKey), doc.preferences.quoteSeedOffset), [todayKey, doc.preferences.quoteSeedOffset])
 const isMinimal = doc.meta.themeMode !== 'color'
 const accent = isMinimal ? '#ef233c' : getTrackerAccent(doc.meta.accentColor).hex

 const saveDoc = (next: TrackerDocument) => {
  void patch(entry.id, { answer: serializeTrackerDocument(next) }).catch(() => toast('Could not update tracker widget.'))
 }

 const openContext = (x: number, y: number) => {
  setCtx({ x: Math.max(8, Math.min(x, window.innerWidth - 190)), y: Math.max(8, Math.min(y, window.innerHeight - 170)) })
 }

 const startDrag = (e: React.PointerEvent<HTMLElement>) => {
  if (e.button !== 0 || (e.target as Element).closest('button')) return
  e.stopPropagation()
  dragRef.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, ox: pos.x, oy: pos.y, moved: false }
  if (e.pointerType === 'touch') {
   const cx = e.clientX, cy = e.clientY
   holdRef.current = window.setTimeout(() => {
    if (dragRef.current && !dragRef.current.moved) openContext(cx, cy)
   }, 520)
  }
  try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
 }
 const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
  const d = dragRef.current
  if (!d || d.id !== e.pointerId) return
  const dx = e.clientX - d.startX, dy = e.clientY - d.startY
  if (!d.moved && Math.hypot(dx, dy) < 6) return
  window.clearTimeout(holdRef.current)
  d.moved = true
  setPos(clampPos(d.ox + dx, d.oy + dy))
 }
 const endDrag = (e: React.PointerEvent<HTMLElement>) => {
  window.clearTimeout(holdRef.current)
  const d = dragRef.current
  if (!d || d.id !== e.pointerId) return
  dragRef.current = null
  try { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
  if (d.moved) {
   const next = clampPos(d.ox + (e.clientX - d.startX), d.oy + (e.clientY - d.startY))
   setPos(next)
   saveDoc({ ...doc, preferences: { ...doc.preferences, widgetPosition: next } })
  }
 }

 const handleDelete = () => {
  setCtx(null)
  modal('Delete Tracker?', <p>Move <strong>{doc.meta.title}.tracker</strong> to Trash? You can restore it from Trash later.</p>, 'Move to Trash', async () => {
   await patch(entry.id, { trash: Date.now() })
   toast(`Moved ${doc.meta.title}.tracker to Trash`)
  }, true)
 }

 return (
  <>
   <aside
    className={`tracker-desktop-widget ${isMinimal ? 'mode-minimal' : 'mode-color'}`}
    data-tracker-widget={entry.id}
    style={{ left: `${pos.x}px`, top: `${pos.y}px`, '--trk-accent': accent } as React.CSSProperties}
    aria-label={`${doc.meta.title} sticky widget`}
    onContextMenu={e => { e.preventDefault(); e.stopPropagation(); openContext(e.clientX, e.clientY) }}
   >
    <header
     className="tracker-widget-head"
     onPointerDown={startDrag}
     onPointerMove={moveDrag}
     onPointerUp={endDrag}
     onPointerCancel={endDrag}
     onDoubleClick={() => onOpen(entry.id)}
     title="Drag to move · Double-click to open · Right-click for options"
    >
     <span className="tracker-widget-icon" aria-hidden="true">
      <TrackerIconDisplay icon={doc.meta.icon} size={20} />
     </span>
     <strong className="truncate">{doc.meta.title}</strong>
     <span className="tracker-widget-count tracker-tabular">{dayStats.completed}/{dayStats.total}</span>
   </header>

    <div className="tracker-widget-progress" aria-hidden="true">
     <span style={{ width: `${dayStats.pct}%`, background: accent }} />
    </div>

    <ul className="tracker-widget-list" aria-label="Today's habits">
     {habits.map(h => {
      const checked = completedSet.has(h.id)
      return (
       <li key={h.id}>
        <button
         type="button"
         role="checkbox"
         aria-checked={checked}
         className={'tracker-widget-row' + (checked ? ' checked' : '')}
         onClick={() => saveDoc(toggleHabitForDate(doc, todayKey, h.id, undefined, todayKey))}
        >
         <span className="tracker-widget-check" aria-hidden="true">
          {checked && <Check size={12} strokeWidth={3} />}
         </span>
         <span className="truncate">{h.name}</span>
        </button>
       </li>
      )
     })}
    </ul>

    <footer className="tracker-widget-foot">
     <span className="tracker-widget-streak tracker-tabular" style={{ color: accent }}>
      <Flame size={12} aria-hidden="true" /> {streak.activeStreak}d
     </span>
     <span className="truncate" title={quote.text}>{quote.opener}</span>
    </footer>
   </aside>

   {ctx && (
    <div
     className="finder-menu tracker-widget-menu"
     role="menu"
     style={{ position: 'fixed', left: ctx.x, top: ctx.y, zIndex: 20050, pointerEvents: 'auto' }}
     onPointerDown={e => e.stopPropagation()}
    >
     <button type="button" role="menuitem" onClick={() => { setCtx(null); onOpen(entry.id) }}>
      <ExternalLink size={14} aria-hidden="true" /><span>Open Tracker</span>
     </button>
     <button type="button" role="menuitem" onClick={() => { setCtx(null); openTrackerEditor(entry) }}>
      <Edit3 size={14} aria-hidden="true" /><span>Edit Tracker</span>
     </button>
     <button type="button" role="menuitem" onClick={() => { setCtx(null); const n = downloadTrackerJsonFile(doc); toast(`Downloaded ${n}`) }}>
      <Download size={14} aria-hidden="true" /><span>Download .tracker</span>
     </button>
     <button type="button" role="menuitem" onClick={() => { setCtx(null); saveDoc({ ...doc, preferences: { ...doc.preferences, pinnedAsStickyWidget: false } }) }}>
      <PinOff size={14} aria-hidden="true" /><span>Unpin Widget</span>
     </button>
     <button type="button" role="menuitem" className="delete" onClick={handleDelete}>
      <Trash2 size={14} aria-hidden="true" /><span>Delete Tracker</span>
     </button>
    </div>
   )}
  </>
 )
}

export function TrackerDesktopWidgets({ onOpen }: { onOpen: (id: string) => void }) {
 const [rev, setRev] = useState(0)
 useEffect(() => {
  const onChange = (event: Event) => {
   const detail = (event as CustomEvent<StudyChange>).detail
   if (!detail || detail.kind === 'entries') setRev(n => n + 1)
  }
  window.addEventListener('study-change', onChange)
  return () => window.removeEventListener('study-change', onChange)
 }, [])

 const pinned = useMemo(() => {
  const out: Array<{ entry: Entry; doc: TrackerDocument }> = []
  for (const entry of items.values()) {
   if (entry.type !== 'tracker' || trashed(entry.id)) continue
   const doc = parseTrackerDocument(entry.answer, { id: entry.id, title: entry.name })
   if (doc?.preferences.pinnedAsStickyWidget) out.push({ entry, doc })
  }
  return out
 }, [rev])

 if (!pinned.length) return null
 return (
  <div className="tracker-widgets-layer" aria-label="Pinned habit tracker widgets">
   {pinned.map(({ entry, doc }) => (
    <TrackerStickyWidget key={entry.id} entry={entry} doc={doc} onOpen={onOpen} />
   ))}
  </div>
 )
}
