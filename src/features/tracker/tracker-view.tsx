import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
 Award,
 Calendar,
 Check,
 ChevronLeft,
 ChevronRight,
 Flame,
 Pin,
 ShieldCheck,
 Sparkles
} from 'lucide-react'
import {
 TRACKER_MANIFESTO_LINE,
 TRACKER_MANIFESTO_SVG_URI,
 activeHabits,
 addDays,
 applyGraceDay,
 availableTrackerYears,
 buildMonthlyActivity,
 buildYearCalendar,
 canApplyGraceDay,
 canMarkDate,
 computeDayStats,
 computeMilestones,
 computeStreakAndResilience,
 computeXpAndRank,
 formatDisplayDate,
 formatShortDate,
 getTrackerAccent,
 isGraceDay,
 parseTrackerDocument,
 removeGraceDay,
 serializeTrackerDocument,
 setDailyNote,
 todayDateKey,
 toggleHabitForDate,
 type HeatmapCell,
 type TrackerDocument
} from './tracker-model'
import { getDailyTrackerQuote, localDayNumber } from './tracker-quotes'
import { TrackerIconDisplay } from './tracker-wizard'
import { patch, toast, type Entry } from '../../storage/store'

const WEEKDAYS = ['', 'Mon', '', 'Wed', '', 'Fri', '']

function ProgressRing({ pct, strokeColor, size = 60 }: { pct: number; strokeColor: string; size?: number }) {
 const stroke = 5
 const r = (size - stroke) / 2
 const circ = 2 * Math.PI * r
 const offset = circ - (Math.min(100, Math.max(0, pct)) / 100) * circ
 return (
  <svg className="tracker-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
   <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth={stroke} />
   <circle
    cx={size / 2}
    cy={size / 2}
    r={r}
    fill="none"
    stroke={strokeColor}
    strokeWidth={stroke}
    strokeLinecap="round"
    strokeDasharray={circ}
    strokeDashoffset={offset}
    transform={`rotate(-90 ${size / 2} ${size / 2})`}
   />
   <text x="50%" y="50%" dy="0.35em" textAnchor="middle" fill="#f5f5f5" fontSize="14" fontWeight="700">
    {pct}%
   </text>
  </svg>
 )
}

export default function TrackerView({ entry }: { entry: Entry }) {
 const todayKey = todayDateKey()
 const [doc, setDoc] = useState<TrackerDocument | null>(() =>
  parseTrackerDocument(entry.answer, { id: entry.id, title: entry.name })
 )
 const [selectedDate, setSelectedDate] = useState<string>(todayKey)
 const [categoryFilter, setCategoryFilter] = useState<string>('All')
 const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
 const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number } | null>(null)

 const saveTimer = useRef<number>(0)
 const pendingDoc = useRef<TrackerDocument | null>(null)
 const lastSyncedRaw = useRef<string>(entry.answer ?? '')

 useEffect(() => {
  if (!entry.answer || entry.answer === lastSyncedRaw.current) return
  if (pendingDoc.current) return
  const parsed = parseTrackerDocument(entry.answer, { id: entry.id, title: entry.name })
  if (parsed) {
   lastSyncedRaw.current = entry.answer
   setDoc(parsed)
  }
 }, [entry.answer, entry.id, entry.name])

 const persistNow = useCallback(async (next: TrackerDocument) => {
  const serialized = serializeTrackerDocument(next)
  lastSyncedRaw.current = serialized
  try {
   await patch(entry.id, { answer: serialized })
   setSaveStatus('saved')
  } catch {
   setSaveStatus('error')
   toast('Could not save tracker progress.')
  } finally {
   if (pendingDoc.current === next) pendingDoc.current = null
  }
 }, [entry.id])

 const commitDoc = useCallback((next: TrackerDocument, immediate = false) => {
  setDoc(next)
  pendingDoc.current = next
  setSaveStatus('saving')
  window.clearTimeout(saveTimer.current)
  if (immediate) {
   void persistNow(next)
  } else {
   saveTimer.current = window.setTimeout(() => {
    const target = pendingDoc.current
    if (target) void persistNow(target)
   }, 250)
  }
 }, [persistNow])

 useEffect(() => {
  return () => {
   window.clearTimeout(saveTimer.current)
   const pending = pendingDoc.current
   if (pending) {
    pendingDoc.current = null
    void patch(entry.id, { answer: serializeTrackerDocument(pending) }).catch(() => {})
   }
  }
 }, [entry.id])

 const habits = useMemo(() => doc ? activeHabits(doc) : [], [doc])
 const dayStats = useMemo(() => doc ? computeDayStats(doc, selectedDate) : null, [doc, selectedDate])
 const streak = useMemo(() => doc ? computeStreakAndResilience(doc, todayKey) : null, [doc, todayKey])
 const xpInfo = useMemo(() => doc ? computeXpAndRank(doc) : null, [doc])
 const milestones = useMemo(() => computeMilestones(streak?.bestStreak ?? 0), [streak?.bestStreak])
 const years = useMemo(() => doc ? availableTrackerYears(doc, new Date().getFullYear()) : [new Date().getFullYear()], [doc])
 const selectedYear = doc?.preferences.selectedYear ?? new Date().getFullYear()
 const calendar = useMemo(() => doc ? buildYearCalendar(doc, selectedYear, todayKey) : null, [doc, selectedYear, todayKey])
 const monthlyActivity = useMemo(() => doc ? buildMonthlyActivity(doc, selectedYear) : [], [doc, selectedYear])
 const dailyQuote = useMemo(() => {
  const offset = doc?.preferences.quoteSeedOffset ?? 0
  return getDailyTrackerQuote(localDayNumber(selectedDate), offset)
 }, [selectedDate, doc?.preferences.quoteSeedOffset])

 const categories = useMemo(() => {
  const set = new Set<string>()
  for (const h of habits) set.add(h.category)
  return ['All', ...set]
 }, [habits])

 const completedSet = useMemo(() => new Set(doc?.logs[selectedDate]?.completedIds ?? []), [doc, selectedDate])
 const filteredHabits = useMemo(
  () => categoryFilter === 'All' ? habits : habits.filter(h => h.category === categoryFilter),
  [habits, categoryFilter]
 )
 const nextUnchecked = useMemo(() => habits.find(h => !completedSet.has(h.id)) ?? null, [habits, completedSet])

 const handleTogglePin = () => {
  if (!doc) return
  const nextPin = !doc.preferences.pinnedAsStickyWidget
  commitDoc({
   ...doc,
   preferences: { ...doc.preferences, pinnedAsStickyWidget: nextPin }
  }, true)
  toast(nextPin ? 'Pinned tracker sticky widget to Desktop' : 'Unpinned tracker widget')
 }

 const handleCellHover = (e: React.MouseEvent<HTMLButtonElement> | React.FocusEvent<HTMLButtonElement>, cell: HeatmapCell) => {
  const rect = e.currentTarget.getBoundingClientRect()
  const label = cell.stats.isGrace && cell.stats.completed === 0
   ? `Grace Day · ${formatDisplayDate(cell.dateKey)}`
   : `${cell.stats.completed}/${cell.stats.total} · ${formatDisplayDate(cell.dateKey)}`
  setTooltip({ text: label, x: rect.left + rect.width / 2, y: rect.top - 8 })
 }

 if (!doc || !dayStats || !streak || !xpInfo || !calendar) {
  return (
   <div className="tracker-app mode-minimal">
    <div className="tracker-glass-card">
     <h2>Invalid .tracker file</h2>
     <p>This tracker record could not be parsed.</p>
    </div>
   </div>
  )
 }

 const isMinimal = doc.meta.themeMode !== 'color'
 const accent = getTrackerAccent(doc.meta.accentColor)
 const primaryColor = isMinimal ? '#ef233c' : accent.hex
 const themeVars = {
  '--trk-accent': primaryColor,
  '--trk-glow': isMinimal ? 'rgba(239,35,60,.45)' : accent.glow,
  '--trk-lv0': isMinimal ? 'transparent' : accent.levels[0],
  '--trk-lv1': isMinimal ? 'rgba(255,255,255,0.34)' : accent.levels[1],
  '--trk-lv2': isMinimal ? 'rgba(255,255,255,0.64)' : accent.levels[2],
  '--trk-lv3': isMinimal ? '#f8fafc' : accent.levels[3],
  '--trk-lv4': isMinimal ? '#ef233c' : accent.levels[4]
 } as React.CSSProperties

 const showBackdrop = doc.preferences.useManifestoWallpaper || isMinimal
 const isToday = canMarkDate(selectedDate, todayKey)
 const canGraceSelected = canApplyGraceDay(doc, selectedDate, todayKey)
 const selectedIsGrace = isGraceDay(doc, selectedDate)

 return (
  <div
   className={`tracker-app ${isMinimal ? 'mode-minimal' : 'mode-color'}`}
   data-tracker-id={entry.id}
   data-tracker-mode={doc.meta.themeMode}
   style={themeVars}
   aria-label={`${doc.meta.title} habit tracker`}
  >
   <div className="tracker-scroll-wrap">
    {showBackdrop && (
     <div
      className={'tracker-bg-pattern' + (isMinimal ? ' readable' : ' subtle')}
      style={{ backgroundImage: TRACKER_MANIFESTO_SVG_URI }}
      aria-hidden="true"
     />
    )}
    <div className="tracker-backdrop-scrim" aria-hidden="true" />

    <div className="tracker-content">
    {/* Clean Header — Edit & Delete Tracker live exclusively on Right-Click / Long-Press */}
    <header className="tracker-header tracker-glass-card">
     <div className="tracker-brand">
      <span className="tracker-hero-icon" aria-hidden="true">
       <TrackerIconDisplay icon={doc.meta.icon} size={36} />
      </span>
      <div>
       <h1>{doc.meta.title}</h1>
       <p>{doc.meta.description}</p>
      </div>
     </div>
     <div className="tracker-header-actions">
      <div className="tracker-date-switcher" role="group" aria-label="Date navigation">
       <button
        type="button"
        className="tracker-icon-btn"
        aria-label="Previous day"
        onClick={() => setSelectedDate(d => addDays(d, -1))}
       >
        <ChevronLeft size={15} />
       </button>
       <button
        type="button"
        className="tracker-date-pill"
        onClick={() => setSelectedDate(todayKey)}
        title="Jump to Today"
       >
        <Calendar size={13} aria-hidden="true" />
        <span>{selectedDate === todayKey ? 'Today' : formatShortDate(selectedDate)}</span>
       </button>
       <button
        type="button"
        className="tracker-icon-btn"
        aria-label="Next day"
        disabled={selectedDate >= todayKey}
        onClick={() => setSelectedDate(d => addDays(d, 1))}
       >
        <ChevronRight size={15} />
       </button>
      </div>

      <button
       type="button"
       className={'tracker-tool-btn' + (doc.preferences.pinnedAsStickyWidget ? ' active' : '')}
       aria-pressed={doc.preferences.pinnedAsStickyWidget}
       onClick={handleTogglePin}
       title="Pin compact sticky widget on Desktop"
      >
       <Pin size={14} aria-hidden="true" />
       <span>{doc.preferences.pinnedAsStickyWidget ? 'Pinned' : 'Pin Widget'}</span>
      </button>

      <span className={'tracker-save-status ' + saveStatus} role="status">
       {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Error' : 'Saved'}
      </span>
     </div>
    </header>

    {/* 3 KPI Cards */}
    <section className="tracker-kpi-grid" aria-label="Key metrics">
     <div className="tracker-glass-card tracker-kpi">
      <ProgressRing pct={dayStats.pct} strokeColor={primaryColor} />
      <div className="tracker-kpi-copy">
       <span className="tracker-kpi-label">{selectedDate === todayKey ? "Today's Progress" : formatShortDate(selectedDate)}</span>
       <strong className="tracker-tabular">{dayStats.completed}/{dayStats.total}</strong>
       <small>{dayStats.pct === 100 && dayStats.total > 0 ? 'Perfect day! +25 XP bonus' : `${Math.max(0, dayStats.total - dayStats.completed)} remaining`}</small>
      </div>
     </div>

     <div className="tracker-glass-card tracker-kpi">
      <span className="tracker-kpi-badge streak" style={{ color: primaryColor }} aria-hidden="true"><Flame size={22} /></span>
      <div className="tracker-kpi-copy">
       <span className="tracker-kpi-label">Streak &amp; Resilience</span>
       <strong className="tracker-tabular">{streak.activeStreak} {streak.activeStreak === 1 ? 'day' : 'days'}</strong>
       <small className="tracker-tabular">Best: {streak.bestStreak} · Grace: {streak.graceLeftThisMonth}/2 left</small>
       {streak.canRecoverYesterday && (
        <button
         type="button"
         className="tracker-inline-action"
         onClick={() => {
          commitDoc(applyGraceDay(doc, streak.yesterdayKey, todayKey), true)
          toast('Grace Day applied to yesterday — streak protected!')
         }}
        >
         <ShieldCheck size={12} aria-hidden="true" /> Protect yesterday
        </button>
       )}
      </div>
     </div>

     <div className="tracker-glass-card tracker-kpi">
      <span className="tracker-kpi-badge rank" aria-hidden="true">{xpInfo.rank.badge}</span>
      <div className="tracker-kpi-copy">
       <span className="tracker-kpi-label">Discipline Rank</span>
       <strong>{xpInfo.rank.name}</strong>
       <small className="tracker-tabular">{xpInfo.xp.toLocaleString()} XP{xpInfo.nextRank ? ` · Next: ${xpInfo.nextRank.name}` : ' · Max rank'}</small>
       <div className="tracker-mini-bar" aria-hidden="true">
        <span style={{ width: `${xpInfo.progressPct}%`, background: primaryColor }} />
       </div>
      </div>
     </div>
    </section>

    {/* Daily Motivation Banner */}
    <section className="tracker-glass-card tracker-quote-banner" aria-label="Daily motivation">
     <div className="tracker-quote-main">
      <span className="tracker-quote-tag">
       <Sparkles size={12} aria-hidden="true" /> Quote #{dailyQuote.displayNumber.toLocaleString()} / {dailyQuote.total.toLocaleString()}
      </span>
      <p className="tracker-quote-text">“{dailyQuote.text}”</p>
      <div className="tracker-next-step">
       <span>
        {!isToday
         ? 'View only — you can mark habits only for today.'
         : nextUnchecked
          ? `Next step: ${nextUnchecked.name}`
          : 'All habits completed today — pattern broken!'}
       </span>
       {!isToday ? (
        <button
         type="button"
         className="tracker-inline-action"
         onClick={() => setSelectedDate(todayKey)}
        >
         Jump to Today
        </button>
       ) : nextUnchecked && (
        <button
         type="button"
         className="tracker-inline-action"
         onClick={() => commitDoc(toggleHabitForDate(doc, selectedDate, nextUnchecked.id, undefined, todayKey))}
        >
         <Check size={12} aria-hidden="true" /> Check off
        </button>
       )}
      </div>
     </div>
     <button
      type="button"
      className="tracker-tool-btn"
      onClick={() => commitDoc({
       ...doc,
       preferences: { ...doc.preferences, quoteSeedOffset: doc.preferences.quoteSeedOffset + 1 }
      })}
     >
      Next →
     </button>
    </section>

    {/* Checklist + Contribution Calendar */}
    <section className="tracker-main-grid">
     <div className="tracker-glass-card tracker-checklist-card">
      <div className="tracker-panel-head">
       <div>
        <h3>{formatDisplayDate(selectedDate)}</h3>
        <small className="tracker-tabular">
         {dayStats.completed}/{dayStats.total} completed{!isToday ? ' · View only (mark today only)' : ''}
        </small>
       </div>
       {(canGraceSelected || selectedIsGrace) && (
        <button
         type="button"
         className={'tracker-tool-btn' + (selectedIsGrace ? ' active' : '')}
         onClick={() => {
          commitDoc(selectedIsGrace ? removeGraceDay(doc, selectedDate) : applyGraceDay(doc, selectedDate, todayKey), true)
         }}
        >
         <ShieldCheck size={14} aria-hidden="true" />
         <span>{selectedIsGrace ? 'Grace Day Active' : 'Use Grace Day'}</span>
        </button>
       )}
      </div>

      {habits.length > 6 && (
       <div className="tracker-filter-chips" role="tablist" aria-label="Filter habits by category">
        {categories.map(cat => (
         <button
          key={cat}
          type="button"
          role="tab"
          aria-selected={categoryFilter === cat}
          className={'tracker-cat-chip' + (categoryFilter === cat ? ' active' : '')}
          onClick={() => setCategoryFilter(cat)}
         >
          {cat}
         </button>
        ))}
       </div>
      )}

      <ul className="tracker-checklist" aria-label="Daily habits checklist">
       {filteredHabits.map(habit => {
        const checked = completedSet.has(habit.id)
        return (
         <li key={habit.id}>
          <button
           type="button"
           role="checkbox"
           aria-checked={checked}
           disabled={!isToday}
           title={!isToday ? 'You can mark habits only for today' : undefined}
           className={'tracker-habit-row' + (checked ? ' checked' : '')}
           onClick={() => {
            if (!isToday) return
            commitDoc(toggleHabitForDate(doc, selectedDate, habit.id, undefined, todayKey))
           }}
          >
           <span className="tracker-checkbox" aria-hidden="true">
            {checked && <Check size={15} strokeWidth={2.8} />}
           </span>
           <span className="tracker-habit-name">{habit.name}</span>
           <span className="tracker-cat-badge">{habit.category}</span>
          </button>
         </li>
        )
       })}
      </ul>

      <label className="tracker-reflection">
       <span>Daily Reflection Note</span>
       <textarea
        rows={2}
        maxLength={1000}
        placeholder="What helped you break the pattern today? (Autosaved)"
        value={doc.notes[selectedDate] ?? ''}
        onChange={e => commitDoc(setDailyNote(doc, selectedDate, e.target.value))}
       />
      </label>
     </div>
<div className="tracker-right-col">
     {/* 53-week Calendar (Nothing Phone dot-matrix in Minimal mode; Accent Heatmap in Color mode) */}
     <div className="tracker-glass-card tracker-heatmap-card">
      <div className="tracker-panel-head">
       <div>
        <h3>{isMinimal ? `${selectedYear} · Calendar` : `Calendar (${selectedYear})`}</h3>
        <small className="tracker-tabular">
         {calendar.totalCheckmarks} checkmarks · {calendar.activeDays} active {calendar.activeDays === 1 ? 'day' : 'days'}
         {calendar.graceCount > 0 ? ` · ${calendar.graceCount} grace` : ''}
        </small>
       </div>
       <div className="tracker-legend" aria-hidden="true">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map(lvl => <i key={lvl} className={`tracker-heat-swatch lv-${lvl}`} />)}
        <span>More</span>
       </div>
      </div>

      {isMinimal && (
       <div className="tracker-nothing-subhead" aria-hidden="true">
        <span className="nothing-red-dot" /> YOU ARE HERE · 365 BLANK PAGES TO BREAK THE PATTERN
       </div>
      )}

      <div className="tracker-heatmap-layout">
       <div className="tracker-heatmap-scroll" style={{ '--trk-weeks': calendar.weeks.length } as React.CSSProperties}>
        <div className="tracker-heatmap-inner">
         <div className="tracker-heatmap-months">
          {calendar.monthLabels.map(m => (
           <span key={m.month} style={{ gridColumnStart: m.weekIndex + 1 }}>{m.label}</span>
          ))}
         </div>
         <div className="tracker-heatmap-body">
          <div className="tracker-heatmap-days" aria-hidden="true">
           {WEEKDAYS.map((d, i) => <span key={i}>{d}</span>)}
          </div>
          <div className="tracker-heatmap-grid" role="grid" aria-label={`Habit calendar for ${selectedYear}`}>
          {calendar.weeks.map((week, wi) => (
           <div className="tracker-heatmap-week" key={wi}>
            {week.map(cell => {
             if (!cell.inYear) return <span key={cell.dateKey} className="tracker-heat-cell empty" aria-hidden="true" />
             const label = cell.stats.isGrace && cell.stats.completed === 0
              ? `Grace Day · ${formatDisplayDate(cell.dateKey)}`
              : `${cell.stats.completed}/${cell.stats.total} · ${formatDisplayDate(cell.dateKey)}`
             return (
              <button
               key={cell.dateKey}
               type="button"
               className={
                `tracker-heat-cell lv-${cell.stats.level}` +
                (cell.stats.isGrace ? ' grace' : '') +
                (cell.isToday ? ' today' : '') +
                (cell.dateKey === selectedDate ? ' selected' : '')
               }
               aria-label={label}
               aria-pressed={cell.dateKey === selectedDate}
               disabled={cell.isFuture}
               onMouseEnter={e => handleCellHover(e, cell)}
               onMouseLeave={() => setTooltip(null)}
               onFocus={e => handleCellHover(e, cell)}
               onBlur={() => setTooltip(null)}
               onClick={() => setSelectedDate(cell.dateKey)}
              />
             )
            })}
           </div>
          ))}
          </div>
         </div>
        </div>
       </div>

       <aside className="tracker-year-switcher" aria-label="Year switcher">
        {years.map(y => (
         <button
          key={y}
          type="button"
          className={'tracker-year-btn' + (y === selectedYear ? ' active' : '')}
          aria-pressed={y === selectedYear}
          onClick={() => commitDoc({ ...doc, preferences: { ...doc.preferences, selectedYear: y } })}
         >
          {y}
         </button>
        ))}
       </aside>
      </div>
     </div>


    {/* Monthly Contribution Activity Timeline */}
    <section className="tracker-glass-card tracker-timeline" aria-label="Contribution activity timeline">
     <h3>Contribution Activity ({selectedYear})</h3>
     {monthlyActivity.length === 0 ? (
      <p className="tracker-timeline-empty">Check off your first habit today to light up your {selectedYear} timeline.</p>
     ) : (
      <ul className="tracker-timeline-list">
       {monthlyActivity.map(row => (
        <li key={row.monthKey}>
         <strong>{row.label}</strong>
         <span className="tracker-tabular">{row.checkmarks} checkmarks</span>
         <span className="tracker-tabular">{row.activeDays} active {row.activeDays === 1 ? 'day' : 'days'}</span>
         {row.perfectDays > 0 && <span className="tracker-timeline-tag perfect">{row.perfectDays} perfect</span>}
         {row.graceDays > 0 && <span className="tracker-timeline-tag grace">{row.graceDays} grace</span>}
         {row.notesCount > 0 && <span className="tracker-timeline-tag note">{row.notesCount} {row.notesCount === 1 ? 'note' : 'notes'}</span>}
        </li>
       ))}
      </ul>
     )}
    </section>

    {/* Evidence-Based Milestones Strip */}
    <section className="tracker-glass-card tracker-milestones" aria-label="Evidence-based milestones">
     <div className="tracker-panel-head">
      <h3><Award size={16} aria-hidden="true" /> Milestones</h3>
      <small className="tracker-tabular">Best streak: {streak.bestStreak} {streak.bestStreak === 1 ? 'day' : 'days'}</small>
     </div>
     <div className="tracker-milestone-strip">
      {milestones.map(m => (
       <div key={m.day} className={'tracker-milestone-badge' + (m.unlocked ? ' unlocked' : '') + (m.day === 66 ? ' flagship' : '')}>
        <strong>{m.label}</strong>
        <small>{m.note}</small>
       </div>
      ))}
     </div>
    </section> </div></section>
    <footer className="tracker-manifesto-caption" aria-hidden="true">
     {isMinimal ? 'RIGHT-CLICK OR LONG-PRESS TRACKER ICON TO EDIT OR DELETE · ' + TRACKER_MANIFESTO_LINE : TRACKER_MANIFESTO_LINE}
    </footer>
   </div>

   </div>
   {tooltip && (
    <div
     className="tracker-heat-tooltip"
     role="tooltip"
     style={{ left: Math.max(8, Math.min(tooltip.x, window.innerWidth - 180)), top: Math.max(8, tooltip.y) }}
    >
     {tooltip.text}
    </div>
   )}
  </div>
 )
}
