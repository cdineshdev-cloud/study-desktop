/**
 * Native `.tracker` schema (v1), pure calculations, GitHub Dark & Nothing OS
 * dot-matrix heatmap math, Grace Days resilience engine, XP/Ranks, Milestones,
 * lossless WebP app icon embedding, shareable JSON import/export, and offline
 * manifesto backdrop.
 * Persisted inside Study Desktop's Entry.answer (unsanitized plain string) so it
 * automatically saves to IndexedDB, syncs to Google Drive, and backs up in .dc files.
 */
export const TRACKER_SCHEMA_VERSION = 1
export const TRACKER_MAX_GRACE_PER_MONTH = 2
export const TRACKER_ENTRY_LABEL = 'Study Desktop Tracker v1'
export const TRACKER_WALLPAPER_EVENT = 'study-tracker-wallpaper-change'
export const TRACKER_WALLPAPER_STORAGE_KEY = 'study-desktop.tracker-manifesto-wallpaper.v1'
export const TRACKER_MAX_ICON_BYTES = 128 * 1024

export type TrackerThemeMode = 'minimal' | 'color'

export type TrackerAccentPreset = {
 id: string
 name: string
 hex: string
 glow: string
 levels: readonly [string, string, string, string, string]
}

export const TRACKER_ACCENT_PRESETS: readonly TrackerAccentPreset[] = [
 { id: 'emerald', name: 'Electric Emerald', hex: '#39d353', glow: 'rgba(57,211,83,.42)', levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'] },
 { id: 'solar', name: 'Solar Blaze', hex: '#ff6b35', glow: 'rgba(255,107,53,.45)', levels: ['#1c1614', '#4d1f11', '#8f3516', '#d65120', '#ff7847'] },
 { id: 'violet', name: 'Hyper Violet', hex: '#a855f7', glow: 'rgba(168,85,247,.44)', levels: ['#191421', '#3b1e59', '#622e99', '#8b43d6', '#b779ff'] },
 { id: 'cyan', name: 'Sky Surge', hex: '#38bdf8', glow: 'rgba(56,189,248,.44)', levels: ['#121b22', '#0e3c54', '#08648f', '#1994cc', '#38bdf8'] },
 { id: 'rose', name: 'Crimson Drive', hex: '#f43f5e', glow: 'rgba(244,63,94,.44)', levels: ['#211317', '#541825', '#8f2238', '#cf2d4c', '#ff5470'] },
 { id: 'amber', name: 'Golden Focus', hex: '#f59e0b', glow: 'rgba(245,158,11,.44)', levels: ['#1f1a10', '#4f3a0e', '#8c630c', '#c98a0a', '#fbbf24'] },
 { id: 'lime', name: 'Kinetic Lime', hex: '#84cc16', glow: 'rgba(132,204,22,.44)', levels: ['#171d10', '#31470c', '#4d730f', '#6ca312', '#9ae622'] },
 { id: 'cobalt', name: 'Cobalt Spark', hex: '#6366f1', glow: 'rgba(99,102,241,.44)', levels: ['#141624', '#262b61', '#3c439c', '#535ad6', '#818cf8'] }
]

export function getTrackerAccent(accentIdOrHex: string | undefined): TrackerAccentPreset {
 const needle = (accentIdOrHex ?? '').trim().toLowerCase()
 return TRACKER_ACCENT_PRESETS.find(p => p.id === needle || p.hex.toLowerCase() === needle) ?? TRACKER_ACCENT_PRESETS[0]
}

export type TrackerHabit = {
 id: string
 name: string
 category: string
 order: number
 archived: boolean
 createdAt: string
}

export type TrackerDayLog = {
 completedIds: string[]
 totalActive: number
 updatedAt: string
}

export type TrackerPreferences = {
 pinnedAsStickyWidget: boolean
 widgetPosition: { x: number; y: number }
 quoteSeedOffset: number
 selectedYear: number
 useManifestoWallpaper: boolean
}

export type TrackerMeta = {
 id: string
 title: string
 description: string
 icon: string
 iconType?: 'emoji' | 'webp'
 themeMode: TrackerThemeMode
 accentColor: string
 createdAt: string
 updatedAt: string
}

export type TrackerDocument = {
 schemaVersion: typeof TRACKER_SCHEMA_VERSION
 meta: TrackerMeta
 habits: TrackerHabit[]
 logs: Record<string, TrackerDayLog>
 graceDaysUsed: Record<string, string[]>
 notes: Record<string, string>
 preferences: TrackerPreferences
}

export type HabitSuggestion = { name: string; category: string }

export const TRACKER_CATEGORIES: readonly string[] = [
 'Mind',
 'Hydration',
 'Recovery',
 'Nutrition',
 'Fitness',
 'Grit',
 'Health',
 'Mindset',
 'Learning',
 'Focus'
]

export const TRACKER_HABIT_SUGGESTIONS: readonly HabitSuggestion[] = [
 { name: '3L+ Water Daily', category: 'Hydration' },
 { name: '7/9 Hours Sleep', category: 'Recovery' },
 { name: 'Hit Protein Goal', category: 'Nutrition' },
 { name: 'Read 10 minutes', category: 'Learning' },
 { name: 'Cold Shower', category: 'Grit' },
 { name: '10K Steps', category: 'Fitness' },
 { name: 'No Junk Food', category: 'Nutrition' },
 { name: 'No Alcohol', category: 'Health' },
 { name: 'Be Grateful', category: 'Mindset' },
 { name: 'Listen to 1 Podcast', category: 'Mind' },
 { name: '2 Modules Target Completed', category: 'Learning' },
 { name: 'Revise Learned Modules', category: 'Focus' }
]

export const TRACKER_ICON_CHOICES: readonly string[] = [
 '🔥', '🎯', '⚡', '🧠', '💪', '📚', '🌿', '💧',
 '🚀', '🛡️', '⏱️', '✨', '🏆', '🧭', '🌙', '☀️'
]

export const TRACKER_MANIFESTO_LINE = 'BREAK THE PATTERN TODAY OR THE LOOP WILL REPEAT NEXT YEAR'

/** Crisp, readable, seamlessly tiling offline SVG manifesto backdrop (zero mid-word clipping). */
export const TRACKER_MANIFESTO_SVG_URI = (() => {
 const W = 1280
 const H = 108
 const textW = 1180
 const pad = (W - textW) / 2
 const half = W / 2
 const font = "ui-sans-serif,system-ui,-apple-system,'SF Pro Display',Inter,sans-serif"
 const attrs = `fill="#ffffff" font-family="${font}" font-size="24" font-weight="700" letter-spacing="2.4" textLength="${textW}" lengthAdjust="spacing"`
 const phrase = `${TRACKER_MANIFESTO_LINE}  ·`
 const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
  `<rect width="${W}" height="${H}" fill="#05060a"/>` +
  `<text x="${pad}" y="40" ${attrs}>${phrase}</text>` +
  `<text x="${pad - half}" y="94" ${attrs}>${phrase}</text>` +
  `<text x="${pad + half}" y="94" ${attrs}>${phrase}</text>` +
  `</svg>`
 return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
})()

export function isWebpIconDataUri(value: string | undefined | null): boolean {
 return typeof value === 'string' && /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(value)
}

/**
 * Compresses any supported image into a crisp square WebP lossless icon data URI
 * (<= 128 KB) so the icon blob travels inside the `.tracker` JSON file itself.
 */
export async function compressIconToLosslessWebp(file: File): Promise<string> {
 if (!file.size) throw Error('Choose a non-empty image file.')
 if (file.size > 12 * 1024 * 1024) throw Error('Choose an icon image smaller than 12 MB.')
 if (!/^image\/(png|jpeg|webp|gif|bmp)$/i.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
  throw Error('Choose a PNG, JPEG, WebP, GIF, or BMP image.')
 }
 const url = URL.createObjectURL(file)
 const img = new Image()
 try {
  await new Promise<void>((resolve, reject) => {
   img.onload = () => resolve()
   img.onerror = () => reject(Error('Could not decode that image.'))
   img.src = url
  })
  const tryEncode = async (size: number, quality: number): Promise<Blob> => {
   const canvas = document.createElement('canvas')
   canvas.width = size
   canvas.height = size
   const ctx = canvas.getContext('2d')
   if (!ctx) throw Error('Canvas unavailable in this browser.')
   // Center-crop square cover for crisp macOS squircle icons
   const sw = img.naturalWidth || size, sh = img.naturalHeight || size
   const side = Math.min(sw, sh)
   const sx = Math.max(0, (sw - side) / 2), sy = Math.max(0, (sh - side) / 2)
   ctx.clearRect(0, 0, size, size)
   ctx.imageSmoothingEnabled = true
   ctx.imageSmoothingQuality = 'high'
   ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
   try {
    return await new Promise<Blob>((resolve, reject) =>
     canvas.toBlob(b => (b ? resolve(b) : reject(Error('Could not encode WebP icon.'))), 'image/webp', quality)
    )
   } finally {
    canvas.width = canvas.height = 0
   }
  }
  // Prefer lossless WebP (quality 1.0) at 128px, then gracefully scale down so blob fits inline inside JSON.
  let blob = await tryEncode(128, 1)
  if (blob.type !== 'image/webp') throw Error('This browser cannot encode WebP icons.')
  if (blob.size > TRACKER_MAX_ICON_BYTES) blob = await tryEncode(96, 1)
  if (blob.size > TRACKER_MAX_ICON_BYTES) blob = await tryEncode(72, 1)
  if (blob.size > TRACKER_MAX_ICON_BYTES) blob = await tryEncode(96, 0.92)
  if (blob.size > TRACKER_MAX_ICON_BYTES) throw Error('Compressed icon exceeds 128 KB. Choose a simpler icon.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
   binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return `data:image/webp;base64,${btoa(binary)}`
 } finally {
  img.src = ''
  URL.revokeObjectURL(url)
 }
}

export function todayDateKey(now = new Date()): string {
 const y = now.getFullYear()
 const m = String(now.getMonth() + 1).padStart(2, '0')
 const d = String(now.getDate()).padStart(2, '0')
 return `${y}-${m}-${d}`
}

export function isValidDateKey(value: string): boolean {
 const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
 if (!match) return false
 const y = Number(match[1]), m = Number(match[2]), d = Number(match[3])
 const dt = new Date(y, m - 1, d)
 return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

export function parseLocalDate(dateKey: string): Date {
 const [y, m, d] = dateKey.split('-').map(Number)
 return new Date(y, (m || 1) - 1, d || 1)
}

export function addDays(dateKey: string, delta: number): string {
 const dt = parseLocalDate(dateKey)
 dt.setDate(dt.getDate() + delta)
 return todayDateKey(dt)
}

export function monthKey(dateKey: string): string {
 return dateKey.slice(0, 7)
}

export function yearOf(dateKey: string): number {
 return Number(dateKey.slice(0, 4)) || new Date().getFullYear()
}

export function formatDisplayDate(dateKey: string): string {
 const dt = parseLocalDate(dateKey)
 return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatShortDate(dateKey: string): string {
 const dt = parseLocalDate(dateKey)
 return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function slugifyTrackerFilename(title: string): string {
 const cleaned = title.trim().toLowerCase().replace(/[^a-z0-9\u0B80-\u0BFF]+/gi, '-').replace(/^-+|-+$/g, '')
 return `${cleaned || 'habit-tracker'}.tracker`
}

function makeHabitId(): string {
 if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
 return `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function createTrackerDocument(input: {
 id?: string
 title: string
 description: string
 icon: string
 themeMode?: TrackerThemeMode
 accentColor?: string
 habits: Array<{ name: string; category: string }>
 logs?: Record<string, TrackerDayLog>
 graceDaysUsed?: Record<string, string[]>
 notes?: Record<string, string>
 useManifestoWallpaper?: boolean
 nowIso?: string
 year?: number
}): TrackerDocument {
 const nowIso = input.nowIso ?? new Date().toISOString()
 const year = input.year ?? new Date().getFullYear()
 const seen = new Set<string>()
 const habits: TrackerHabit[] = []
 for (const item of input.habits) {
  const name = item.name.trim()
  const key = name.toLowerCase()
  if (!name || seen.has(key)) continue
  seen.add(key)
  habits.push({
   id: makeHabitId(),
   name,
   category: item.category.trim() || 'Focus',
   order: habits.length,
   archived: false,
   createdAt: nowIso
  })
 }
 const rawIcon:string = input.icon.trim() || '🔥'
 const isWebp = isWebpIconDataUri(rawIcon)
 const themeMode: TrackerThemeMode = input.themeMode === 'color' ? 'color' : 'minimal'
 const accent = getTrackerAccent(input.accentColor)
 return {
  schemaVersion: TRACKER_SCHEMA_VERSION,
  meta: {
   id: input.id ?? makeHabitId(),
   title: input.title.trim(),
   description: input.description.trim(),
   icon: isWebp ? rawIcon : rawIcon.slice(0, 12),
   iconType: isWebp ? 'webp' : 'emoji',
   themeMode,
   accentColor: accent.id,
   createdAt: nowIso,
   updatedAt: nowIso
  },
  habits,
  logs: input.logs ?? {},
  graceDaysUsed: input.graceDaysUsed ?? {},
  notes: input.notes ?? {},
  preferences: {
   pinnedAsStickyWidget: false,
   widgetPosition: { x: 996, y: 24 },
   quoteSeedOffset: 0,
   selectedYear: year,
   useManifestoWallpaper: input.useManifestoWallpaper ?? (themeMode === 'minimal')
  }
 }
}

/** Extracts the first fenced JSON block or outermost JSON object from raw pasted text (even full AI replies with prose/preview). */
export function extractTrackerJsonBlock(raw: string): string {
 const trimmed = raw.trim()
 if (!trimmed) return ''
 const fenced = trimmed.match(/```(?:json|tracker)?\s*([\s\S]*?)```/i)
 if (fenced?.[1]?.trim()) return fenced[1].trim()
 const stripped = trimmed.replace(/^```(?:json|tracker)?\s*/i, '').replace(/\s*```$/i, '').trim()
 if (stripped.startsWith('{') && stripped.endsWith('}')) return stripped
 const start = stripped.indexOf('{')
 const end = stripped.lastIndexOf('}')
 if (start !== -1 && end > start) return stripped.slice(start, end + 1)
 return stripped
}

/** Strips optional markdown code fences or surrounding AI prose and parses a shared `.tracker` JSON payload. */
export function parseTrackerSharePayload(raw: string): TrackerDocument {
 const stripped = extractTrackerJsonBlock(raw)
 if (!stripped) throw Error('Paste valid .tracker JSON code first.')
 const parsed = parseTrackerDocument(stripped)
 if (!parsed) throw Error('Invalid .tracker JSON format. Expected schemaVersion: 1 with meta and habits.')
 if (!parsed.habits.some(h => !h.archived)) throw Error('This .tracker JSON has no active habits.')
 return parsed
}

/** Live bidirectional parser: tolerates prose around fenced JSON and empty habits array while editing. */
export function parseTrackerLiveDraft(raw: string): TrackerDocument | null {
 const stripped = extractTrackerJsonBlock(raw)
 if (!stripped || !stripped.startsWith('{')) return null
 return parseTrackerDocument(stripped)
}

/** Compact pretty-printed JSON kept in live two-way sync with the Create Tracker form. */
export function formatTrackerLiveJson(doc: TrackerDocument): string {
 const payload: Record<string, unknown> = {
  schemaVersion: TRACKER_SCHEMA_VERSION,
  meta: {
   title: doc.meta.title,
   description: doc.meta.description,
   icon: doc.meta.icon,
   ...(doc.meta.iconType === 'webp' || isWebpIconDataUri(doc.meta.icon) ? { iconType: 'webp' } : {}),
   themeMode: doc.meta.themeMode,
   accentColor: doc.meta.accentColor
  },
  habits: doc.habits.filter(h => !h.archived).map((h, i) => ({
   name: h.name,
   category: h.category,
   order: i
  })),
  preferences: {
   useManifestoWallpaper: doc.preferences.useManifestoWallpaper
  }
 }
 if (Object.keys(doc.logs).length) payload.logs = doc.logs
 if (Object.keys(doc.graceDaysUsed).length) payload.graceDaysUsed = doc.graceDaysUsed
 if (Object.keys(doc.notes).length) payload.notes = doc.notes
 return JSON.stringify(payload, null, 2)
}

/** Builds a clean, universal A-to-Z prompt usable in any AI (ChatGPT, Gemini, Claude, Grok, Perplexity, etc.). */
export function buildTrackerAiPrompt(userThoughts: string): string {
 const thoughts = userThoughts.trim()
 const colorGuide = TRACKER_ACCENT_PRESETS.map(p => `- "${p.id}" (${p.name}, ${p.hex})`).join('\n')
 return [
  'You are designing a daily habit tracker for Study Desktop (.tracker format).',
  thoughts ? `\nMY THOUGHTS:\n${thoughts}` : '\nMY THOUGHTS:\n(I will share my goal/routine right after this message — design the tracker for it.)',
  '',
  'RULES:',
  '1. App Icon: Pick ONE fitting, motivating emoji for meta.icon (do not use words).',
  '2. Realistic Checklist: If MY THOUGHTS specifies a checklist count, generate that EXACT number of habits. Otherwise, think carefully about what a real human can consistently complete every single day and generate 5 to 7 specific, actionable, non-generic daily habits (each <= 48 chars, with a concise category like Focus, Study, Health, Fitness, Mind, Hydration, Nutrition, Recovery, Grit, Learning, or Work).',
  '3. Theme & Motivational Color: Match my situation, energy, and mood.',
  '   - Use themeMode: "minimal" for calm monochrome Nothing-OS discipline (dot-matrix + red dot + blurred manifesto background).',
  '   - Use themeMode: "color" for energetic motivation, and choose the best accentColor ID from:',
  colorGuide,
  '   - Set preferences.useManifestoWallpaper to true for minimal/intense discipline, or false if calmer.',
  '4. Strict JSON: Keep title 2–50 chars and description 10–140 chars. No comments, no trailing commas, no extra keys.',
  '',
  'OUTPUT FORMAT — RETURN ONLY THESE TWO SECTIONS (no intro, no extra fluff):',
  '',
  '## 1. Copy Code',
  '```json',
  '{',
  '  "schemaVersion": 1,',
  '  "meta": {',
  '    "title": "...",',
  '    "description": "...",',
  '    "icon": "🔥",',
  '    "themeMode": "color",',
  '    "accentColor": "emerald"',
  '  },',
  '  "habits": [',
  '    { "name": "...", "category": "Focus", "order": 0 }',
  '  ],',
  '  "preferences": {',
  '    "useManifestoWallpaper": true',
  '  }',
  '}',
  '```',
  '',
  '## 2. Preview',
  'If your platform supports interactive previews/artifacts/canvas, render a live interactive preview card of this tracker (icon, title, chosen color theme, checkable daily habits, and a dot-matrix streak bar). Otherwise show a clean Markdown outline preview (theme/color rationale, numbered checklist table with Category & Why it works, and a sample 7-day dot-matrix row).'
 ].join('\n')
}

export function parseTrackerDocument(raw: string | undefined | null, fallback?: { id?: string; title?: string }): TrackerDocument | null {
 if (!raw || typeof raw !== 'string') return null
 let parsed: unknown
 try {
  parsed = JSON.parse(raw)
 } catch {
  return null
 }
 if (!parsed || typeof parsed !== 'object') return null
 const obj = parsed as Partial<TrackerDocument>
 if (obj.schemaVersion !== TRACKER_SCHEMA_VERSION) return null
 if (!obj.meta || typeof obj.meta !== 'object' || !Array.isArray(obj.habits)) return null

 const nowIso = new Date().toISOString()
 const rawMeta = obj.meta as Partial<TrackerMeta>
 const title = typeof rawMeta.title === 'string' && rawMeta.title.trim()
  ? rawMeta.title.trim().slice(0, 80)
  : (fallback?.title?.replace(/\.tracker$/i, '').trim() || 'Habit Tracker')
 const description = typeof rawMeta.description === 'string' ? rawMeta.description.trim().slice(0, 240) : ''
 const iconCandidate = typeof rawMeta.icon === 'string' ? rawMeta.icon.trim() : ''
 const webp = isWebpIconDataUri(iconCandidate) && iconCandidate.length <= TRACKER_MAX_ICON_BYTES * 2
 const icon = webp ? iconCandidate : (iconCandidate ? iconCandidate.slice(0, 12) : '🔥')
 const themeMode: TrackerThemeMode = rawMeta.themeMode === 'color' ? 'color' : 'minimal'
 const accent = getTrackerAccent(rawMeta.accentColor)

 const habits: TrackerHabit[] = []
 const habitIds = new Set<string>()
 obj.habits.forEach((h, i) => {
  if (!h || typeof h !== 'object') return
  const rec = h as Partial<TrackerHabit>
  const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : ''
  if (!name) return
  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `h_${i}`
  if (habitIds.has(id)) return
  habitIds.add(id)
  habits.push({
   id,
   name,
   category: typeof rec.category === 'string' && rec.category.trim() ? rec.category.trim().slice(0, 32) : 'Focus',
   order: Number.isFinite(rec.order) ? Number(rec.order) : i,
   archived: Boolean(rec.archived),
   createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : nowIso
  })
 })
 habits.sort((a, b) => a.order - b.order)

 const logs: Record<string, TrackerDayLog> = {}
 if (obj.logs && typeof obj.logs === 'object') {
  for (const [key, val] of Object.entries(obj.logs)) {
   if (!isValidDateKey(key) || !val || typeof val !== 'object') continue
   const log = val as Partial<TrackerDayLog>
   const completedIds = Array.isArray(log.completedIds)
    ? [...new Set(log.completedIds.filter((x): x is string => typeof x === 'string'))]
    : []
   const totalActive = Number.isInteger(log.totalActive) && Number(log.totalActive) >= 0
    ? Number(log.totalActive)
    : Math.max(completedIds.length, habits.filter(h => !h.archived).length)
   logs[key] = {
    completedIds,
    totalActive,
    updatedAt: typeof log.updatedAt === 'string' ? log.updatedAt : nowIso
   }
  }
 }

 const graceDaysUsed: Record<string, string[]> = {}
 if (obj.graceDaysUsed && typeof obj.graceDaysUsed === 'object') {
  for (const [mk, arr] of Object.entries(obj.graceDaysUsed)) {
   if (!/^\d{4}-\d{2}$/.test(mk) || !Array.isArray(arr)) continue
   const valid = [...new Set(arr.filter((d): d is string => typeof d === 'string' && isValidDateKey(d) && d.startsWith(mk)))]
    .sort()
    .slice(0, TRACKER_MAX_GRACE_PER_MONTH)
   if (valid.length) graceDaysUsed[mk] = valid
  }
 }

 const notes: Record<string, string> = {}
 if (obj.notes && typeof obj.notes === 'object') {
  for (const [key, val] of Object.entries(obj.notes)) {
   if (!isValidDateKey(key) || typeof val !== 'string') continue
   const trimmed = val.slice(0, 1000)
   if (trimmed.length) notes[key] = trimmed
  }
 }

 const rp = (obj.preferences && typeof obj.preferences === 'object' ? obj.preferences : {}) as Partial<TrackerPreferences>
 const wp = rp.widgetPosition && typeof rp.widgetPosition === 'object' ? rp.widgetPosition : { x: 24, y: 84 }

 return {
  schemaVersion: TRACKER_SCHEMA_VERSION,
  meta: {
   id: typeof rawMeta.id === 'string' && rawMeta.id.trim() ? rawMeta.id.trim() : (fallback?.id ?? makeHabitId()),
   title,
   description,
   icon,
   iconType: webp ? 'webp' : 'emoji',
   themeMode,
   accentColor: accent.id,
   createdAt: typeof rawMeta.createdAt === 'string' ? rawMeta.createdAt : nowIso,
   updatedAt: typeof rawMeta.updatedAt === 'string' ? rawMeta.updatedAt : nowIso
  },
  habits,
  logs,
  graceDaysUsed,
  notes,
  preferences: {
   pinnedAsStickyWidget: Boolean(rp.pinnedAsStickyWidget),
   widgetPosition: {
    x: Number.isFinite(wp.x) ? Number(wp.x) : 24,
    y: Number.isFinite(wp.y) ? Number(wp.y) : 84
   },
   quoteSeedOffset: Number.isFinite(rp.quoteSeedOffset) ? Math.trunc(Number(rp.quoteSeedOffset)) : 0,
   selectedYear: Number.isInteger(rp.selectedYear) && Number(rp.selectedYear) >= 2000 && Number(rp.selectedYear) <= 2100
    ? Number(rp.selectedYear)
    : new Date().getFullYear(),
   useManifestoWallpaper: Boolean(rp.useManifestoWallpaper)
  }
 }
}

export function serializeTrackerDocument(doc: TrackerDocument): string {
 return JSON.stringify(doc)
}

export function downloadTrackerJsonFile(doc: TrackerDocument): string {
 const name = slugifyTrackerFilename(doc.meta.title)
 const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' })
 const url = URL.createObjectURL(blob)
 const a = document.createElement('a')
 a.href = url
 a.download = name
 document.body.append(a)
 try { a.click() } finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 15000) }
 return name
}

export function activeHabits(doc: TrackerDocument): TrackerHabit[] {
 return doc.habits.filter(h => !h.archived).sort((a, b) => a.order - b.order)
}

export function archivedHabits(doc: TrackerDocument): TrackerHabit[] {
 return doc.habits.filter(h => h.archived).sort((a, b) => a.order - b.order)
}

function touch(doc: TrackerDocument, nowIso = new Date().toISOString()): TrackerDocument {
 return { ...doc, meta: { ...doc.meta, updatedAt: nowIso } }
}

export function canMarkDate(dateKey: string, todayKey = todayDateKey()): boolean {
 return isValidDateKey(dateKey) && dateKey === todayKey
}

export function toggleHabitForDate(
 doc: TrackerDocument,
 dateKey: string,
 habitId: string,
 nowIso = new Date().toISOString(),
 allowedDateKey?: string
): TrackerDocument {
 if (!isValidDateKey(dateKey)) return doc
 if (allowedDateKey !== undefined && dateKey !== allowedDateKey) return doc
 const active = activeHabits(doc)
 const existing = doc.logs[dateKey]
 const prevIds = existing ? existing.completedIds : []
 const has = prevIds.includes(habitId)
 const nextIds = has ? prevIds.filter(id => id !== habitId) : [...prevIds, habitId]
 const totalActive = existing
  ? Math.max(existing.totalActive, active.length, nextIds.length)
  : Math.max(active.length, nextIds.length)
 const finalTotal = existing && dateKey < todayDateKey() ? Math.max(existing.totalActive, nextIds.length) : totalActive
 return touch({
  ...doc,
  logs: {
   ...doc.logs,
   [dateKey]: { completedIds: nextIds, totalActive: finalTotal, updatedAt: nowIso }
  }
 }, nowIso)
}

export function addHabit(doc: TrackerDocument, name: string, category: string, nowIso = new Date().toISOString()): TrackerDocument {
 const trimmed = name.trim().slice(0, 80)
 if (!trimmed) return doc
 const exists = doc.habits.some(h => !h.archived && h.name.toLowerCase() === trimmed.toLowerCase())
 if (exists) throw Error(`Habit "${trimmed}" already exists.`)
 const nextOrder = doc.habits.reduce((m, h) => Math.max(m, h.order), -1) + 1
 const habit: TrackerHabit = {
  id: makeHabitId(),
  name: trimmed,
  category: category.trim().slice(0, 32) || 'Focus',
  order: nextOrder,
  archived: false,
  createdAt: nowIso
 }
 return touch({ ...doc, habits: [...doc.habits, habit] }, nowIso)
}

export function archiveHabit(doc: TrackerDocument, habitId: string, nowIso = new Date().toISOString()): TrackerDocument {
 return touch({
  ...doc,
  habits: doc.habits.map(h => h.id === habitId ? { ...h, archived: true } : h)
 }, nowIso)
}

export function unarchiveHabit(doc: TrackerDocument, habitId: string, nowIso = new Date().toISOString()): TrackerDocument {
 return touch({
  ...doc,
  habits: doc.habits.map(h => h.id === habitId ? { ...h, archived: false } : h)
 }, nowIso)
}

export function updateHabit(doc: TrackerDocument, habitId: string, name: string, category: string, nowIso = new Date().toISOString()): TrackerDocument {
 const trimmed = name.trim().slice(0, 80)
 if (!trimmed) throw Error('Enter a habit name.')
 const duplicate = doc.habits.some(h => !h.archived && h.id !== habitId && h.name.toLowerCase() === trimmed.toLowerCase())
 if (duplicate) throw Error(`Habit "${trimmed}" already exists.`)
 return touch({
  ...doc,
  habits: doc.habits.map(h => h.id === habitId ? { ...h, name: trimmed, category: category.trim().slice(0, 32) || h.category } : h)
 }, nowIso)
}

export function setDailyNote(doc: TrackerDocument, dateKey: string, text: string, nowIso = new Date().toISOString()): TrackerDocument {
 if (!isValidDateKey(dateKey)) return doc
 const nextNotes = { ...doc.notes }
 const trimmed = text.slice(0, 1000)
 if (trimmed.trim()) nextNotes[dateKey] = trimmed
 else delete nextNotes[dateKey]
 return touch({ ...doc, notes: nextNotes }, nowIso)
}

export function isGraceDay(doc: TrackerDocument, dateKey: string): boolean {
 const mk = monthKey(dateKey)
 return Boolean(doc.graceDaysUsed[mk]?.includes(dateKey))
}

export function graceDaysRemaining(doc: TrackerDocument, mk: string): number {
 const used = doc.graceDaysUsed[mk]?.length ?? 0
 return Math.max(0, TRACKER_MAX_GRACE_PER_MONTH - used)
}

export type DayStats = {
 completed: number
 total: number
 pct: number
 level: 0 | 1 | 2 | 3 | 4
 isGrace: boolean
 hasLog: boolean
}

export function computeDayStats(doc: TrackerDocument, dateKey: string): DayStats {
 const log = doc.logs[dateKey]
 const activeCount = activeHabits(doc).length
 const grace = isGraceDay(doc, dateKey)
 if (!log) {
  return { completed: 0, total: activeCount, pct: 0, level: grace ? 2 : 0, isGrace: grace, hasLog: false }
 }
 const completed = log.completedIds.length
 const total = Math.max(log.totalActive || activeCount, completed)
 if (completed === 0) {
  return { completed: 0, total, pct: 0, level: grace ? 2 : 0, isGrace: grace, hasLog: true }
 }
 if (total === 0) {
  return { completed, total: completed, pct: 100, level: 4, isGrace: grace, hasLog: true }
 }
 const ratio = completed / total
 const pct = Math.min(100, Math.round(ratio * 100))
 const level: 0 | 1 | 2 | 3 | 4 = ratio >= 1 ? 4 : ratio >= 0.7 ? 3 : ratio >= 0.35 ? 2 : 1
 return { completed, total, pct, level, isGrace: grace, hasLog: true }
}

export function canApplyGraceDay(doc: TrackerDocument, dateKey: string, todayKey = todayDateKey()): boolean {
 if (!isValidDateKey(dateKey) || dateKey >= todayKey) return false
 if (isGraceDay(doc, dateKey)) return false
 if (graceDaysRemaining(doc, monthKey(dateKey)) <= 0) return false
 const stats = computeDayStats(doc, dateKey)
 return stats.completed === 0
}

export function applyGraceDay(doc: TrackerDocument, dateKey: string, todayKey = todayDateKey(), nowIso = new Date().toISOString()): TrackerDocument {
 if (!canApplyGraceDay(doc, dateKey, todayKey)) return doc
 const mk = monthKey(dateKey)
 const prev = doc.graceDaysUsed[mk] ?? []
 return touch({
  ...doc,
  graceDaysUsed: {
   ...doc.graceDaysUsed,
   [mk]: [...prev, dateKey].sort()
  }
 }, nowIso)
}

export function removeGraceDay(doc: TrackerDocument, dateKey: string, nowIso = new Date().toISOString()): TrackerDocument {
 const mk = monthKey(dateKey)
 const prev = doc.graceDaysUsed[mk] ?? []
 if (!prev.includes(dateKey)) return doc
 const next = prev.filter(d => d !== dateKey)
 const nextMap = { ...doc.graceDaysUsed }
 if (next.length) nextMap[mk] = next
 else delete nextMap[mk]
 return touch({ ...doc, graceDaysUsed: nextMap }, nowIso)
}

export function isDayKept(doc: TrackerDocument, dateKey: string): boolean {
 const stats = computeDayStats(doc, dateKey)
 return stats.completed > 0 || stats.isGrace
}

export type StreakResilience = {
 activeStreak: number
 bestStreak: number
 graceUsedThisMonth: number
 graceLeftThisMonth: number
 totalCompletedDays: number
 totalPerfectDays: number
 canRecoverYesterday: boolean
 yesterdayKey: string
}

export function computeStreakAndResilience(doc: TrackerDocument, todayKey = todayDateKey()): StreakResilience {
 const allDates = new Set<string>(Object.keys(doc.logs))
 for (const list of Object.values(doc.graceDaysUsed)) {
  for (const d of list) allDates.add(d)
 }
 let totalCompletedDays = 0
 let totalPerfectDays = 0
 const keptDates: string[] = []
 for (const d of [...allDates].sort()) {
  if (!isValidDateKey(d) || d > todayKey) continue
  const st = computeDayStats(doc, d)
  if (st.completed > 0) totalCompletedDays++
  if (st.total > 0 && st.completed >= st.total) totalPerfectDays++
  if (st.completed > 0 || st.isGrace) keptDates.push(d)
 }

 let bestStreak = 0
 let run = 0
 let prev = ''
 for (const d of keptDates) {
  if (prev && addDays(prev, 1) === d) run++
  else run = 1
  if (run > bestStreak) bestStreak = run
  prev = d
 }

 let activeStreak = 0
 let cursor = isDayKept(doc, todayKey) ? todayKey : addDays(todayKey, -1)
 while (isDayKept(doc, cursor)) {
  activeStreak++
  cursor = addDays(cursor, -1)
  if (activeStreak > 5000) break
 }

 const mk = monthKey(todayKey)
 const graceUsedThisMonth = doc.graceDaysUsed[mk]?.length ?? 0
 const yesterdayKey = addDays(todayKey, -1)
 return {
  activeStreak,
  bestStreak,
  graceUsedThisMonth,
  graceLeftThisMonth: Math.max(0, TRACKER_MAX_GRACE_PER_MONTH - graceUsedThisMonth),
  totalCompletedDays,
  totalPerfectDays,
  canRecoverYesterday: canApplyGraceDay(doc, yesterdayKey, todayKey),
  yesterdayKey
 }
}

export type RankTier = { name: string; minXp: number; badge: string }
export const TRACKER_RANKS: readonly RankTier[] = [
 { name: 'Initiate', minXp: 0, badge: '🌱' },
 { name: 'Builder', minXp: 200, badge: '🔨' },
 { name: 'Consistent', minXp: 600, badge: '⚡' },
 { name: 'Disciplined', minXp: 1400, badge: '🛡️' },
 { name: 'Unstoppable', minXp: 3000, badge: '🔥' },
 { name: 'Automatic', minXp: 6000, badge: '👑' }
]

export function computeXpAndRank(doc: TrackerDocument): {
 xp: number
 rank: RankTier
 nextRank: RankTier | null
 progressPct: number
 totalCheckmarks: number
} {
 let xp = 0
 let totalCheckmarks = 0
 for (const dateKey of Object.keys(doc.logs)) {
  const st = computeDayStats(doc, dateKey)
  totalCheckmarks += st.completed
  xp += st.completed * 10
  if (st.total > 0 && st.completed >= st.total) xp += 25
 }
 let rankIdx = 0
 for (let i = 0; i < TRACKER_RANKS.length; i++) {
  if (xp >= TRACKER_RANKS[i].minXp) rankIdx = i
 }
 const rank = TRACKER_RANKS[rankIdx]
 const nextRank = TRACKER_RANKS[rankIdx + 1] ?? null
 const progressPct = nextRank
  ? Math.min(100, Math.round(((xp - rank.minXp) / (nextRank.minXp - rank.minXp)) * 100))
  : 100
 return { xp, rank, nextRank, progressPct, totalCheckmarks }
}

export type TrackerMilestone = {
 day: number
 label: string
 note: string
 unlocked: boolean
}

export function computeMilestones(bestStreak: number): TrackerMilestone[] {
 const defs = [
  { day: 3, label: 'Day 3', note: 'Initial spark' },
  { day: 7, label: 'Day 7', note: 'Full week held' },
  { day: 14, label: 'Day 14', note: 'Two-week rhythm' },
  { day: 21, label: 'Day 21', note: 'Habit cue locked' },
  { day: 30, label: 'Day 30', note: 'Monthly proof' },
  { day: 66, label: 'Day 66', note: 'UCL Automaticity Mark' },
  { day: 100, label: 'Day 100', note: 'Pattern broken' }
 ]
 return defs.map(d => ({ ...d, unlocked: bestStreak >= d.day }))
}

export type HeatmapCell = {
 dateKey: string
 inYear: boolean
 isFuture: boolean
 isToday: boolean
 stats: DayStats
}

export type HeatmapMonthLabel = {
 month: number
 label: string
 weekIndex: number
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function availableTrackerYears(doc: TrackerDocument, currentYear = new Date().getFullYear()): number[] {
 const years = new Set<number>([currentYear])
 const createdYear = Number(doc.meta.createdAt.slice(0, 4))
 if (createdYear >= 2000 && createdYear <= 2100) years.add(createdYear)
 for (const key of Object.keys(doc.logs)) years.add(yearOf(key))
 for (const arr of Object.values(doc.graceDaysUsed)) {
  for (const key of arr) years.add(yearOf(key))
 }
 return [...years].sort((a, b) => b - a)
}

export function buildYearCalendar(doc: TrackerDocument, year: number, todayKey = todayDateKey()): {
 weeks: HeatmapCell[][]
 monthLabels: HeatmapMonthLabel[]
 totalCheckmarks: number
 activeDays: number
 graceCount: number
} {
 const jan1 = new Date(year, 0, 1)
 const dec31 = new Date(year, 11, 31)
 const start = new Date(jan1)
 start.setDate(jan1.getDate() - jan1.getDay())
 const end = new Date(dec31)
 end.setDate(dec31.getDate() + (6 - dec31.getDay()))

 const weeks: HeatmapCell[][] = []
 const monthLabels: HeatmapMonthLabel[] = []
 const seenMonths = new Set<number>()
 let totalCheckmarks = 0
 let activeDays = 0
 let graceCount = 0

 const cur = new Date(start)
 let weekIndex = 0
 while (cur <= end) {
  const week: HeatmapCell[] = []
  for (let dow = 0; dow < 7; dow++) {
   const dateKey = todayDateKey(cur)
   const inYear = cur.getFullYear() === year
   const isFuture = dateKey > todayKey
   const stats = inYear ? computeDayStats(doc, dateKey) : { completed: 0, total: 0, pct: 0, level: 0 as const, isGrace: false, hasLog: false }
   if (inYear) {
    if (!seenMonths.has(cur.getMonth())) {
     seenMonths.add(cur.getMonth())
     monthLabels.push({ month: cur.getMonth(), label: MONTH_SHORT[cur.getMonth()], weekIndex })
    }
    totalCheckmarks += stats.completed
    if (stats.completed > 0) activeDays++
    if (stats.isGrace) graceCount++
   }
   week.push({ dateKey, inYear, isFuture, isToday: dateKey === todayKey, stats })
   cur.setDate(cur.getDate() + 1)
  }
  weeks.push(week)
  weekIndex++
 }
 return { weeks, monthLabels, totalCheckmarks, activeDays, graceCount }
}

export type MonthlyActivity = {
 monthKey: string
 label: string
 activeDays: number
 checkmarks: number
 perfectDays: number
 graceDays: number
 notesCount: number
}

export function buildMonthlyActivity(doc: TrackerDocument, year: number): MonthlyActivity[] {
 const prefix = `${year}-`
 const map = new Map<string, MonthlyActivity>()
 const ensure = (mk: string) => {
  let row = map.get(mk)
  if (!row) {
   const mIdx = Number(mk.slice(5, 7)) - 1
   row = {
    monthKey: mk,
    label: `${MONTH_SHORT[mIdx] ?? mk} ${year}`,
    activeDays: 0,
    checkmarks: 0,
    perfectDays: 0,
    graceDays: 0,
    notesCount: 0
   }
   map.set(mk, row)
  }
  return row
 }
 for (const key of Object.keys(doc.logs)) {
  if (!key.startsWith(prefix)) continue
  const st = computeDayStats(doc, key)
  if (st.completed === 0) continue
  const row = ensure(monthKey(key))
  row.activeDays++
  row.checkmarks += st.completed
  if (st.total > 0 && st.completed >= st.total) row.perfectDays++
 }
 for (const [mk, dates] of Object.entries(doc.graceDaysUsed)) {
  if (!mk.startsWith(prefix) || !dates.length) continue
  ensure(mk).graceDays += dates.length
 }
 for (const [key, note] of Object.entries(doc.notes)) {
  if (!key.startsWith(prefix) || !note.trim()) continue
  ensure(monthKey(key)).notesCount++
 }
 return [...map.values()].sort((a, b) => b.monthKey.localeCompare(a.monthKey))
}

export function syncManifestoWallpaperGlobal(enabled: boolean): void {
 if (typeof document === 'undefined') return
 try {
  if (enabled) {
   localStorage.setItem(TRACKER_WALLPAPER_STORAGE_KEY, 'on')
   document.body.dataset.trackerWallpaper = 'on'
   document.body.style.setProperty('--tracker-manifesto-bg', TRACKER_MANIFESTO_SVG_URI)
  } else {
   localStorage.removeItem(TRACKER_WALLPAPER_STORAGE_KEY)
   delete document.body.dataset.trackerWallpaper
  }
 } catch { /* ignore storage errors */ }
 window.dispatchEvent(new CustomEvent(TRACKER_WALLPAPER_EVENT, { detail: { enabled } }))
}

export function readManifestoWallpaperPreference(): boolean {
 try {
  return localStorage.getItem(TRACKER_WALLPAPER_STORAGE_KEY) === 'on'
 } catch {
  return false
 }
}
