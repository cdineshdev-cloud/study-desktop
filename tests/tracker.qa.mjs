import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const outDir = mkdtempSync(path.join(tmpdir(), 'study-tracker-qa-'))
const bundlePath = path.join(outDir, 'tracker.mjs')

let m
try {
 await build({
  stdin: {
   contents: `
    export * from './src/features/tracker/tracker-model';
    export * from './src/features/tracker/tracker-quotes';
   `,
   resolveDir: root,
   loader: 'ts'
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: bundlePath,
  logLevel: 'error'
 })

 m = await import(pathToFileURL(bundlePath).href)
} finally {
 rmSync(outDir, { recursive: true, force: true })
}

let passed = 0
const test = (name, fn) => {
 fn()
 passed++
 console.log('PASS', name)
}

test('100,000-quote deterministic engine counts and decodes cleanly', () => {
 assert.equal(m.QUOTE_PART_COUNTS.openers, 50)
 assert.equal(m.QUOTE_PART_COUNTS.truths, 50)
 assert.equal(m.QUOTE_PART_COUNTS.actions, 40)
 assert.equal(m.QUOTE_PART_COUNTS.total, 100000)
 const q0 = m.decodeTrackerQuote(0)
 const q1 = m.decodeTrackerQuote(1)
 const q99 = m.decodeTrackerQuote(99999)
 assert.equal(q0.displayNumber, 1)
 assert.equal(q99.displayNumber, 100000)
 assert.notEqual(q0.text, q1.text)
 assert.ok(q0.text.includes('Quit doomscrolling'))
 const d1 = m.getDailyTrackerQuote(m.localDayNumber('2027-01-02'), 0)
 const d2 = m.getDailyTrackerQuote(m.localDayNumber('2027-01-03'), 0)
 assert.notEqual(d1.text, d2.text)
 assert.equal(d1.text, m.getDailyTrackerQuote(m.localDayNumber('2027-01-02'), 0).text)
})

test('Schema v1 creation, Minimal/Color modes, and WebP lossless icon preservation', () => {
 const webpIcon = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='
 assert.equal(m.isWebpIconDataUri(webpIcon), true)
 const doc = m.createTrackerDocument({
  title: 'Break Pattern 2027',
  description: 'Daily non-negotiables to win the year',
  icon: webpIcon,
  themeMode: 'minimal',
  habits: [
   { name: '3L+ Water Daily', category: 'Hydration' },
   { name: 'Read 10 minutes', category: 'Learning' }
  ],
  year: 2027
 })
 assert.equal(doc.schemaVersion, 1)
 assert.equal(doc.meta.iconType, 'webp')
 assert.equal(doc.meta.icon, webpIcon)
 assert.equal(doc.meta.themeMode, 'minimal')
 assert.equal(doc.preferences.useManifestoWallpaper, true)
 const fenced = '```json\n' + JSON.stringify(doc) + '\n```'
 const parsed = m.parseTrackerSharePayload(fenced)
 assert.equal(parsed.meta.title, 'Break Pattern 2027')
 assert.equal(parsed.meta.icon, webpIcon)
 assert.equal(parsed.meta.iconType, 'webp')
 assert.equal(parsed.habits.length, 2)
})

test('totalActive snapshot preserved when adding or archiving habits', () => {
 let doc = m.createTrackerDocument({
  title: 'Snapshot Check',
  description: 'Keep history exact forever',
  icon: '🔥',
  themeMode: 'color',
  accentColor: 'solar',
  habits: [
   { name: 'Water', category: 'Hydration' },
   { name: 'Sleep', category: 'Recovery' }
  ]
 })
 const h1 = doc.habits[0].id
 const h2 = doc.habits[1].id
 doc = m.toggleHabitForDate(doc, '2026-12-01', h1)
 doc = m.toggleHabitForDate(doc, '2026-12-01', h2)
 assert.equal(m.computeDayStats(doc, '2026-12-01').completed, 2)
 assert.equal(m.computeDayStats(doc, '2026-12-01').total, 2)
 assert.equal(m.computeDayStats(doc, '2026-12-01').pct, 100)
 doc = m.addHabit(doc, '10K Steps', 'Fitness')
 doc = m.archiveHabit(doc, h2)
 assert.equal(m.computeDayStats(doc, '2026-12-01').completed, 2)
 assert.equal(m.computeDayStats(doc, '2026-12-01').total, 2)
 assert.equal(m.computeDayStats(doc, '2026-12-01').level, 4)
})

test('Streak, 2/month Grace Days resilience, XP, Ranks, and Day 66 milestone', () => {
 let doc = m.createTrackerDocument({
  title: 'Resilience Test',
  description: 'Test grace days cap and streaks',
  icon: '🎯',
  habits: [{ name: 'Study 2 modules', category: 'Learning' }]
 })
 const h1 = doc.habits[0].id
 doc = m.toggleHabitForDate(doc, '2027-01-01', h1)
 doc = m.toggleHabitForDate(doc, '2027-01-03', h1)
 assert.equal(m.canApplyGraceDay(doc, '2027-01-02', '2027-01-04'), true)
 doc = m.applyGraceDay(doc, '2027-01-02', '2027-01-04')
 doc = m.applyGraceDay(doc, '2027-01-04', '2027-01-06')
 assert.equal(m.graceDaysRemaining(doc, '2027-01'), 0)
 assert.equal(m.canApplyGraceDay(doc, '2027-01-05', '2027-01-06'), false)
 const streak = m.computeStreakAndResilience(doc, '2027-01-03')
 assert.equal(streak.activeStreak, 3)
 assert.equal(streak.bestStreak, 3)
 const xp = m.computeXpAndRank(doc)
 // 2 days × (10 + 25 perfect day bonus) = 70 XP
 assert.equal(xp.xp, 70)
 assert.equal(xp.rank.name, 'Initiate')
 const ms = m.computeMilestones(66)
 assert.equal(ms.find(x => x.day === 66)?.unlocked, true)
 assert.equal(ms.find(x => x.day === 100)?.unlocked, false)
})

test('53-week calendar and monthly activity timeline', () => {
 let doc = m.createTrackerDocument({
  title: 'Calendar Check',
  description: 'Check full year grid',
  icon: '⚡',
  habits: [{ name: 'Run', category: 'Fitness' }]
 })
 doc = m.toggleHabitForDate(doc, '2027-01-02', doc.habits[0].id)
 doc = m.setDailyNote(doc, '2027-01-02', 'Strong start!')
 const cal = m.buildYearCalendar(doc, 2027, '2027-01-02')
 assert.ok(cal.weeks.length >= 52 && cal.weeks.length <= 54)
 assert.equal(cal.monthLabels.length, 12)
 assert.equal(cal.totalCheckmarks, 1)
 const monthly = m.buildMonthlyActivity(doc, 2027)
 assert.equal(monthly.length, 1)
 assert.equal(monthly[0].perfectDays, 1)
 assert.equal(monthly[0].notesCount, 1)
})

test('Universal AI prompt builder and full AI-reply JSON extraction round-trip', () => {
 const prompt = m.buildTrackerAiPrompt('Wake up at 5 AM, crack NEET in 6 months, 6 daily habits')
 assert.match(prompt, /Wake up at 5 AM, crack NEET in 6 months, 6 daily habits/)
 assert.match(prompt, /## 1\. Copy Code/)
 assert.match(prompt, /## 2\. Preview/)
 assert.match(prompt, /themeMode/)
 assert.match(prompt, /"emerald"/)
 assert.match(prompt, /"solar"/)
 assert.match(prompt, /"cobalt"/)
 assert.match(prompt, /EXACT number of habits/)
 assert.match(prompt, /real human can consistently complete/)

 const doc = m.createTrackerDocument({
  title: 'NEET 5AM Sprint',
  description: 'Show up every dawn with focus',
  icon: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
  themeMode: 'color',
  accentColor: 'amber',
  habits: [{ name: '5 AM Wakeup', category: 'Grit' }, { name: 'Revise Physics', category: 'Study' }]
 })
 const json = m.formatTrackerLiveJson(doc)
 const fullAiReply = `## 1. Copy Code\n\`\`\`json\n${json}\n\`\`\`\n\n## 2. Preview\n- Interactive checklist preview`
 const parsed = m.parseTrackerLiveDraft(fullAiReply)
 assert.ok(parsed)
 assert.equal(parsed.meta.title, 'NEET 5AM Sprint')
 assert.equal(parsed.meta.themeMode, 'color')
 assert.equal(parsed.meta.accentColor, 'amber')
 assert.equal(parsed.meta.icon, doc.meta.icon)
 assert.equal(parsed.habits.length, 2)
 assert.equal(m.parseTrackerLiveDraft('{ "schemaVersion": 1, "meta": {'), null)
})

test('Today-only marking rule blocks yesterday and tomorrow while allowing today', () => {
 const today = '2027-01-02'
 const yesterday = m.addDays(today, -1)
 const tomorrow = m.addDays(today, 1)
 assert.equal(m.canMarkDate(today, today), true)
 assert.equal(m.canMarkDate(yesterday, today), false)
 assert.equal(m.canMarkDate(tomorrow, today), false)

 let doc = m.createTrackerDocument({
  title: 'Today Only Rule',
  description: 'Only allow marking habits for today',
  icon: '🎯',
  habits: [{ name: 'Study 2 modules', category: 'Learning' }]
 })
 const h1 = doc.habits[0].id
 const afterYesterday = m.toggleHabitForDate(doc, yesterday, h1, undefined, today)
 assert.equal(afterYesterday, doc)
 assert.equal(afterYesterday.logs[yesterday], undefined)

 const afterTomorrow = m.toggleHabitForDate(doc, tomorrow, h1, undefined, today)
 assert.equal(afterTomorrow, doc)
 assert.equal(afterTomorrow.logs[tomorrow], undefined)

 const afterToday = m.toggleHabitForDate(doc, today, h1, undefined, today)
 assert.deepEqual(afterToday.logs[today]?.completedIds, [h1])
})

console.log(`ALL_TRACKER_QA_PASS ${passed}/${passed}`)
