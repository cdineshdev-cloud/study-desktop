import React, { useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, ClipboardPaste, Copy, Download, Eye, EyeOff, Plus, Sparkles, Upload, X } from 'lucide-react'
import {
 TRACKER_ACCENT_PRESETS,
 TRACKER_CATEGORIES,
 TRACKER_ENTRY_LABEL,
 TRACKER_HABIT_SUGGESTIONS,
 TRACKER_ICON_CHOICES,
 activeHabits,
 buildTrackerAiPrompt,
 compressIconToLosslessWebp,
 computeStreakAndResilience,
 computeXpAndRank,
 createTrackerDocument,
 downloadTrackerJsonFile,
 formatTrackerLiveJson,
 getTrackerAccent,
 isWebpIconDataUri,
 parseTrackerDocument,
 parseTrackerLiveDraft,
 parseTrackerSharePayload,
 serializeTrackerDocument,
 slugifyTrackerFilename,
 todayDateKey,
 type TrackerDocument,
 type TrackerHabit,
 type TrackerThemeMode
} from './tracker-model'
import { createFinderEntry, fresh, kids, patch, toast, uniqueName, type Entry } from '../../storage/store'
import { modal } from '../../shared/common'

type DraftHabit = { id?: string; name: string; category: string; archived?: boolean }

export function TrackerIconDisplay({ icon, size = 24 }: { icon: string; size?: number }) {
 if (isWebpIconDataUri(icon)) {
  return (
   <img
    src={icon}
    alt=""
    width={size}
    height={size}
    className="tracker-custom-webp-icon"
    style={{ width: size, height: size }}
    draggable={false}
   />
  )
 }
 return <span className="tracker-emoji-icon" style={{ fontSize: Math.round(size * 0.8) }}>{icon || '🔥'}</span>
}

function TrackerWizardForm({
 mode,
 parent,
 existingEntry,
 existingDoc,
 onClose,
 onSaved
}: {
 mode: 'create' | 'edit'
 parent: string
 existingEntry?: Entry
 existingDoc?: TrackerDocument
 onClose: () => void
 onSaved: (entry: Entry) => void
}) {
 const isEdit = mode === 'edit' && !!existingEntry && !!existingDoc
 const [title, setTitle] = useState(existingDoc?.meta.title ?? '')
 const [description, setDescription] = useState(existingDoc?.meta.description ?? '')
 const [icon, setIcon] = useState(existingDoc?.meta.icon ?? '🔥')
 const [themeMode, setThemeMode] = useState<TrackerThemeMode>(existingDoc?.meta.themeMode ?? 'minimal')
 const [accentColor, setAccentColor] = useState(existingDoc?.meta.accentColor ?? 'emerald')
 const [habits, setHabits] = useState<DraftHabit[]>(() =>
  existingDoc
   ? existingDoc.habits.map(h => ({ id: h.id, name: h.name, category: h.category, archived: h.archived }))
   : []
 )
 const [importedLogs, setImportedLogs] = useState<TrackerDocument['logs'] | undefined>(existingDoc?.logs)
 const [importedGrace, setImportedGrace] = useState<TrackerDocument['graceDaysUsed'] | undefined>(existingDoc?.graceDaysUsed)
 const [importedNotes, setImportedNotes] = useState<TrackerDocument['notes'] | undefined>(existingDoc?.notes)
 const [habitName, setHabitName] = useState('')
 const [habitCategory, setHabitCategory] = useState('Focus')
 const [customCategory, setCustomCategory] = useState('')
 const [useWallpaper, setUseWallpaper] = useState(existingDoc?.preferences.useManifestoWallpaper ?? true)
 const [aiThoughts, setAiThoughts] = useState('')
 const [promptPreviewOpen, setPromptPreviewOpen] = useState(false)
 const [promptCopied, setPromptCopied] = useState(false)
 const [codeCopied, setCodeCopied] = useState(false)
 const [codeDraft, setCodeDraft] = useState('')
 const [codeDirty, setCodeDirty] = useState(false)
 const [codeStatus, setCodeStatus] = useState<'form' | 'code' | 'error'>('form')
 const [inlineError, setInlineError] = useState('')
 const [statusMsg, setStatusMsg] = useState('')
 const [busy, setBusy] = useState(false)
 const [iconBusy, setIconBusy] = useState(false)

 const iconFileRef = useRef<HTMLInputElement>(null)
 const jsonFileRef = useRef<HTMLInputElement>(null)
 const codeBoxRef = useRef<HTMLTextAreaElement>(null)

 const effectiveCategory = (customCategory.trim() || habitCategory.trim() || 'Focus').slice(0, 32)
 const trimmedTitle = title.trim()
 const trimmedDesc = description.trim()
 const activeDrafts = habits.filter(h => !h.archived)
 const titleValid = trimmedTitle.length >= 2 && trimmedTitle.length <= 60
 const descValid = trimmedDesc.length >= 5 && trimmedDesc.length <= 180
 const iconValid = icon.trim().length > 0
 const habitsValid = activeDrafts.length >= 1
 const canSubmit = titleValid && descValid && iconValid && habitsValid && !busy && !iconBusy

 const existingNames = useMemo(() => new Set(activeDrafts.map(h => h.name.toLowerCase())), [activeDrafts])
 const activeAccent = getTrackerAccent(accentColor)
 const aiPrompt = useMemo(() => buildTrackerAiPrompt(aiThoughts), [aiThoughts])

 const liveJson = useMemo(() => {
  const nowIso = new Date().toISOString()
  const doc: TrackerDocument = {
   schemaVersion: 1,
   meta: {
    id: existingDoc?.meta.id ?? 'draft',
    title: title.slice(0, 60),
    description: description.slice(0, 180),
    icon: icon.trim() || '🔥',
    iconType: isWebpIconDataUri(icon.trim()) ? 'webp' : 'emoji',
    themeMode,
    accentColor: activeAccent.id,
    createdAt: existingDoc?.meta.createdAt ?? nowIso,
    updatedAt: nowIso
   },
   habits: activeDrafts.map((h, i) => ({
    id: h.id ?? `h_${i}`,
    name: h.name,
    category: h.category,
    order: i,
    archived: false,
    createdAt: nowIso
   })),
   logs: importedLogs ?? {},
   graceDaysUsed: importedGrace ?? {},
   notes: importedNotes ?? {},
   preferences: {
    pinnedAsStickyWidget: existingDoc?.preferences.pinnedAsStickyWidget ?? false,
    widgetPosition: existingDoc?.preferences.widgetPosition ?? { x: 996, y: 24 },
    quoteSeedOffset: existingDoc?.preferences.quoteSeedOffset ?? 0,
    selectedYear: existingDoc?.preferences.selectedYear ?? new Date().getFullYear(),
    useManifestoWallpaper: useWallpaper
   }
  }
  return formatTrackerLiveJson(doc)
 }, [existingDoc?.meta.id, existingDoc?.meta.createdAt, existingDoc?.preferences, title, description, icon, themeMode, activeAccent.id, activeDrafts, importedLogs, importedGrace, importedNotes, useWallpaper])

 const markFormEdit = () => {
  if (codeDirty) setCodeDirty(false)
  if (codeStatus !== 'form') setCodeStatus('form')
 }

 const copyTextSafe = async (text: string): Promise<boolean> => {
  try {
   if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return true
   }
  } catch { /* fallback below */ }
  try {
   const ta = document.createElement('textarea')
   ta.value = text
   ta.style.position = 'fixed'
   ta.style.opacity = '0'
   document.body.append(ta)
   ta.select()
   const ok = document.execCommand('copy')
   ta.remove()
   return ok
  } catch {
   return false
  }
 }

 const handleCopyAiPrompt = async () => {
  const ok = await copyTextSafe(aiPrompt)
  if (ok) {
   setPromptCopied(true)
   toast('AI prompt copied — paste in ChatGPT, Gemini, Claude, or any AI')
   window.setTimeout(() => setPromptCopied(false), 2200)
  } else {
   setPromptPreviewOpen(true)
   toast('Clipboard blocked — copy from the preview box below')
  }
 }

 const handleCopyCode = async () => {
  const ok = await copyTextSafe(codeDirty ? codeDraft : liveJson)
  if (ok) {
   setCodeCopied(true)
   toast('Tracker JSON code copied')
   window.setTimeout(() => setCodeCopied(false), 2000)
  }
 }

 const populateFromDoc = (parsed: TrackerDocument, sourceLabel: string, keepRawCode = false) => {
  setTitle(parsed.meta.title.slice(0, 60))
  setDescription((parsed.meta.description || 'Daily habits to break the pattern').slice(0, 180))
  setIcon(parsed.meta.icon || '🔥')
  setThemeMode(parsed.meta.themeMode)
  setAccentColor(parsed.meta.accentColor || 'emerald')
  setHabits(parsed.habits.map(h => ({ id: h.id, name: h.name, category: h.category, archived: h.archived })))
  setImportedLogs(parsed.logs)
  setImportedGrace(parsed.graceDaysUsed)
  setImportedNotes(parsed.notes)
  setUseWallpaper(parsed.preferences.useManifestoWallpaper ?? (parsed.meta.themeMode === 'minimal'))
  setInlineError('')
  if (!keepRawCode) {
   setCodeDirty(false)
   setCodeStatus('form')
  }
  const activeCount = parsed.habits.filter(h => !h.archived).length
  setStatusMsg(`Synced ${activeCount} ${activeCount === 1 ? 'habit' : 'habits'} from ${sourceLabel}${isWebpIconDataUri(parsed.meta.icon) ? ' (including lossless WebP icon)' : ''}.`)
 }

 const syncFromCodeInput = (raw: string, snapIfValid = false) => {
  setCodeDraft(raw)
  setCodeDirty(true)
  if (!raw.trim()) {
   setCodeStatus('error')
   setInlineError('')
   return
  }
  const parsed = parseTrackerLiveDraft(raw)
  if (!parsed) {
   setCodeStatus('error')
   return
  }
  populateFromDoc(parsed, 'code', !snapIfValid)
  setCodeStatus('code')
  if (snapIfValid) setCodeDirty(false)
 }

 const handleQuickClipboardPaste = async () => {
  try {
   const text = await navigator.clipboard.readText()
   if (!text.trim()) {
    toast('Clipboard is empty — copy AI JSON code first')
    return
   }
   syncFromCodeInput(text, true)
   if (!parseTrackerLiveDraft(text)) {
    setInlineError('Pasted text is not valid .tracker JSON yet.')
   }
  } catch {
   codeBoxRef.current?.focus()
   toast('Press Ctrl/Cmd+V inside the code box below')
  }
 }

 const handleUploadJson = async (file: File | undefined) => {
  if (!file) return
  try {
   const text = await file.text()
   const parsed = parseTrackerSharePayload(text)
   populateFromDoc(parsed, file.name)
  } catch (err) {
   setInlineError(err instanceof Error ? err.message : 'Could not read .tracker JSON file.')
  } finally {
   if (jsonFileRef.current) jsonFileRef.current.value = ''
  }
 }

 const handleUploadIcon = async (file: File | undefined) => {
  if (!file) return
  setIconBusy(true)
  setInlineError('')
  try {
   const webpDataUri = await compressIconToLosslessWebp(file)
   markFormEdit()
   setIcon(webpDataUri)
   const approxKb = Math.max(1, Math.round((webpDataUri.length * 0.75) / 1024))
   setStatusMsg(`Custom icon compressed as lossless WebP (~${approxKb} KB inside this .tracker file).`)
  } catch (err) {
   setInlineError(err instanceof Error ? err.message : 'Could not process icon image.')
  } finally {
   setIconBusy(false)
   if (iconFileRef.current) iconFileRef.current.value = ''
  }
 }

 const buildDraftDoc = (): TrackerDocument => {
  const nowIso = new Date().toISOString()
  if (isEdit && existingDoc) {
   const mergedHabits: TrackerHabit[] = habits.map((h, i) => ({
    id: h.id || crypto.randomUUID(),
    name: h.name.trim(),
    category: h.category.trim() || 'Focus',
    order: i,
    archived: Boolean(h.archived),
    createdAt: existingDoc.habits.find(x => x.id === h.id)?.createdAt ?? nowIso
   }))
   return {
    ...existingDoc,
    meta: {
     ...existingDoc.meta,
     title: trimmedTitle || existingDoc.meta.title,
     description: trimmedDesc || existingDoc.meta.description,
     icon: icon.trim() || '🔥',
     iconType: isWebpIconDataUri(icon.trim()) ? 'webp' : 'emoji',
     themeMode,
     accentColor: activeAccent.id,
     updatedAt: nowIso
    },
    habits: mergedHabits,
    logs: importedLogs ?? existingDoc.logs,
    graceDaysUsed: importedGrace ?? existingDoc.graceDaysUsed,
    notes: importedNotes ?? existingDoc.notes,
    preferences: {
     ...existingDoc.preferences,
     useManifestoWallpaper: useWallpaper
    }
   }
  }
  return createTrackerDocument({
   title: trimmedTitle || 'Habit Tracker',
   description: trimmedDesc || 'Break the pattern today',
   icon: icon.trim() || '🔥',
   themeMode,
   accentColor: activeAccent.id,
   habits: activeDrafts.map(h => ({ name: h.name, category: h.category })),
   logs: importedLogs,
   graceDaysUsed: importedGrace,
   notes: importedNotes,
   useManifestoWallpaper: useWallpaper
  })
 }

 const handleDownloadDraft = () => {
  const doc = buildDraftDoc()
  const name = downloadTrackerJsonFile(doc)
  toast(`Downloaded ${name}`)
 }

 const addHabitDraft = (rawName: string, rawCategory: string) => {
  const cleanName = rawName.trim().slice(0, 80)
  const cleanCat = rawCategory.trim().slice(0, 32) || 'Focus'
  if (!cleanName) {
   setInlineError('Enter a habit name first.')
   return false
  }
  if (existingNames.has(cleanName.toLowerCase())) {
   setInlineError(`"${cleanName}" is already in your checklist.`)
   return false
  }
  setInlineError('')
  markFormEdit()
  setHabits(prev => [...prev, { name: cleanName, category: cleanCat, archived: false }])
  return true
 }

 const handleAddClick = () => {
  if (addHabitDraft(habitName, effectiveCategory)) {
   setHabitName('')
   setCustomCategory('')
  }
 }

 const handleSuggestion = (s: { name: string; category: string }) => {
  if (existingNames.has(s.name.toLowerCase())) {
   markFormEdit()
   setHabits(prev => prev.filter(h => h.name.toLowerCase() !== s.name.toLowerCase() || h.archived))
   setInlineError('')
   return
  }
  addHabitDraft(s.name, s.category)
 }

 const handleSubmit = async (e: React.FormEvent) => {
  e.preventDefault()
  if (!canSubmit) return
  setBusy(true)
  setInlineError('')
  try {
   const doc = buildDraftDoc()
   const serialized = serializeTrackerDocument(doc)
   const symbol = isWebpIconDataUri(doc.meta.icon) ? 'webp' : doc.meta.icon

   if (isEdit && existingEntry) {
    const baseName = slugifyTrackerFilename(trimmedTitle).replace(/\.tracker$/i, '')
    await patch(existingEntry.id, {
     name: baseName || existingEntry.name,
     symbol,
     answer: serialized
    })
    toast(`Updated ${baseName}.tracker`)
    onSaved({ ...existingEntry, name: baseName || existingEntry.name, symbol, answer: serialized })
    onClose()
    return
   }

   const filename = slugifyTrackerFilename(trimmedTitle)
   const baseName = filename.replace(/\.tracker$/i, '')
   const entry = fresh('tracker', parent, uniqueName(baseName, parent, '', 'tracker'))
   entry.label = TRACKER_ENTRY_LABEL
   entry.symbol = symbol
   entry.answer = serialized
   if (parent === '') {
    entry.slot = kids('').reduce((max, x) => Math.max(max, Number.isFinite(x.slot) ? x.slot! : -1), -1) + 1
   }
   const created = await createFinderEntry(entry)
   toast(`Created ${created.name}.tracker`)
   onSaved(created)
   onClose()
  } catch (err) {
   setInlineError(err instanceof Error ? err.message : 'Unable to save tracker.')
  } finally {
   setBusy(false)
  }
 }

 return (
  <form className="tracker-wizard" data-theme-mode={themeMode} onSubmit={e => void handleSubmit(e)}>
   <header className="tracker-wizard-topbar">
    <div className="tracker-topbar-left">
     <div className="tracker-wizard-lights" aria-hidden="true">
      <button type="button" className="trk-light red" tabIndex={-1} aria-label="Close wizard" onClick={onClose} />
      <span className="trk-light yellow" />
      <span className="trk-light green" />
     </div>
     <span className="tracker-wizard-eyebrow">
      <Sparkles size={15} aria-hidden="true" />
      <span>{isEdit ? 'Edit Tracker' : 'New Daily Tracker'}</span>
     </span>
    </div>
    <button type="button" className="tracker-icon-btn" aria-label="Close wizard" onClick={onClose}>
     <X size={18} />
    </button>
   </header>

   <div className="tracker-wizard-body">
    <div className="tracker-wizard-hero">
     <h2>{isEdit ? `Edit ${existingDoc?.meta.title}` : 'Create a .tracker Habit App'}</h2>
     <p>Saved in your browser, synced to Google Drive, and backed up inside every .dc file.</p>
    </div>
    {/* Transfer bar: Upload & Download always available; Paste JSON Code ONLY in Create mode! */}
    <div className="tracker-transfer-bar" role="group" aria-label="Import and export tracker JSON">
     <input
      ref={jsonFileRef}
      type="file"
      accept=".tracker,.json,application/json"
      hidden
      onChange={e => void handleUploadJson(e.target.files?.[0])}
     />
     <button type="button" className="tracker-tool-btn" onClick={() => jsonFileRef.current?.click()}>
      <Upload size={14} aria-hidden="true" /> Upload .tracker JSON
     </button>
     <button type="button" className="tracker-tool-btn" onClick={handleDownloadDraft}>
      <Download size={14} aria-hidden="true" /> Download .tracker JSON
     </button>
     {!isEdit && (
      <button
       type="button"
       className="tracker-tool-btn"
       onClick={() => void handleQuickClipboardPaste()}
      >
       <ClipboardPaste size={14} aria-hidden="true" /> Paste Code
      </button>
     )}
    </div>

    {!isEdit && (
     <div className="tracker-ai-helper" aria-label="AI Prompt Generator">
      <div className="tracker-ai-head">
       <span><Sparkles size={13} aria-hidden="true" /> AI Prompt Helper <em>(works with ChatGPT, Gemini, Claude, Grok, any AI)</em></span>
       <div className="tracker-ai-head-actions">
        <button
         type="button"
         className="tracker-tool-btn compact"
         aria-expanded={promptPreviewOpen}
         onClick={() => setPromptPreviewOpen(v => !v)}
        >
         {promptPreviewOpen ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
         <span>{promptPreviewOpen ? 'Hide Prompt' : 'View Prompt'}</span>
        </button>
        <button
         type="button"
         className="tracker-primary-btn compact"
         onClick={() => void handleCopyAiPrompt()}
        >
         {promptCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
         <span>{promptCopied ? 'Prompt Copied!' : 'Copy AI Prompt'}</span>
        </button>
       </div>
      </div>
      <label className="tracker-field tracker-ai-thoughts">
       <span className="sr-only">Your thoughts</span>
       <textarea
        rows={2}
        value={aiThoughts}
        aria-label="Your thoughts"
        placeholder='Your thoughts — e.g. "Wake up at 5 AM, crack NEET in 6 months, 6 daily habits" (AI returns only Copy Code + Preview)'
        onChange={e => setAiThoughts(e.target.value)}
       />
      </label>
      {promptPreviewOpen && (
       <pre className="tracker-ai-preview" aria-label="Generated AI prompt">{aiPrompt}</pre>
      )}
     </div>
    )}

    {statusMsg && <p className="tracker-status-text" role="status">{statusMsg}</p>}

    {/* Live Preview Pill */}
    <div
     className={'tracker-wizard-preview ' + (themeMode === 'minimal' ? 'minimal' : 'color')}
     style={themeMode === 'color' ? { borderColor: activeAccent.hex } : undefined}
     aria-label="Tracker preview"
    >
     <span className="tracker-wizard-preview-icon">
      <TrackerIconDisplay icon={icon} size={30} />
     </span>
     <div className="tracker-wizard-preview-copy">
      <strong>{trimmedTitle || 'Your Tracker Title'}</strong>
      <small>{trimmedDesc || 'Your short daily promise will appear here.'}</small>
     </div>
     <span
      className="tracker-wizard-preview-pill"
      style={themeMode === 'color' ? { background: activeAccent.hex, color: '#05080c' } : undefined}
     >
      {activeDrafts.length} {activeDrafts.length === 1 ? 'habit' : 'habits'}
     </span>
    </div>

    {/* Visual Mode: Minimal (Nothing OS) vs Color (Energetic motivational palettes) */}
    <div className="tracker-field">
     <span>Style Mode</span>
     <div className="tracker-mode-switch" role="radiogroup" aria-label="Tracker style mode">
      <button
       type="button"
       role="radio"
       aria-checked={themeMode === 'minimal'}
       className={'tracker-mode-card minimal' + (themeMode === 'minimal' ? ' selected' : '')}
       onClick={() => { markFormEdit(); setThemeMode('minimal'); setUseWallpaper(true) }}
      >
       <div className="tracker-mode-dots" aria-hidden="true">
        <i className="dot-red" /><i className="dot-empty" /><i className="dot-white" /><i className="dot-empty" />
       </div>
       <div className="tracker-mode-copy">
        <strong>Minimal</strong>
        <small>Nothing dot-matrix + blurred pattern</small>
       </div>
       {themeMode === 'minimal' && <Check size={16} className="tracker-mode-check" aria-hidden="true" />}
      </button>

      <button
       type="button"
       role="radio"
       aria-checked={themeMode === 'color'}
       className={'tracker-mode-card color' + (themeMode === 'color' ? ' selected' : '')}
       style={themeMode === 'color' ? { borderColor: activeAccent.hex, boxShadow: `0 0 0 1px ${activeAccent.hex}` } : undefined}
       onClick={() => { markFormEdit(); setThemeMode('color') }}
      >
       <div className="tracker-mode-squares" aria-hidden="true">
        {activeAccent.levels.slice(1).map((c, idx) => <i key={idx} style={{ background: c }} />)}
       </div>
       <div className="tracker-mode-copy">
        <strong>Color</strong>
        <small>Energetic motivational theme</small>
       </div>
       {themeMode === 'color' && <Check size={16} className="tracker-mode-check" aria-hidden="true" />}
      </button>
     </div>

     {themeMode === 'color' && (
      <div className="tracker-color-swatches" role="radiogroup" aria-label="Energetic motivational accent color">
       {TRACKER_ACCENT_PRESETS.map(preset => (
        <button
         key={preset.id}
         type="button"
         role="radio"
         aria-checked={accentColor === preset.id}
         className={'tracker-color-swatch' + (accentColor === preset.id ? ' selected' : '')}
         style={{ '--swatch': preset.hex } as React.CSSProperties}
         onClick={() => { markFormEdit(); setAccentColor(preset.id) }}
         title={preset.name}
        >
         <span className="swatch-dot" style={{ background: preset.hex }} aria-hidden="true" />
         <span>{preset.name}</span>
        </button>
       ))}
      </div>
     )}
    </div>

    <div className="tracker-wizard-grid">
     <label className="tracker-field">
      <span>1. Title <em>(2–60 chars)</em></span>
      <input
       type="text"
       value={title}
       maxLength={60}
       required
       autoFocus
       placeholder="e.g. Daily Discipline 2027"
       onChange={e => { markFormEdit(); setTitle(e.target.value) }}
      />
      {title.length > 0 && !titleValid && <small className="tracker-error-text">Enter at least 2 characters.</small>}
     </label>

     <label className="tracker-field">
      <span>2. Description <em>(5–180 chars)</em></span>
      <input
       type="text"
       value={description}
       maxLength={180}
       required
       placeholder="e.g. Break the pattern today with daily reps"
       onChange={e => { markFormEdit(); setDescription(e.target.value) }}
      />
      {description.length > 0 && !descValid && <small className="tracker-error-text">Enter at least 5 characters.</small>}
     </label>
    </div>

    <div className="tracker-field">
     <span>3. Icon <em>(emoji or upload compressed lossless WebP stored inside this file)</em></span>
     <div className="tracker-icon-picker">
      <div className="tracker-icon-grid" role="radiogroup" aria-label="Choose tracker icon">
       {TRACKER_ICON_CHOICES.map(symbol => (
        <button
         key={symbol}
         type="button"
         role="radio"
         aria-checked={icon === symbol}
         className={'tracker-emoji-btn' + (icon === symbol ? ' selected' : '')}
         onClick={() => { markFormEdit(); setIcon(symbol) }}
        >
         {symbol}
        </button>
       ))}
      </div>
      <div className="tracker-icon-custom-col">
       <input
        type="text"
        className="tracker-emoji-custom"
        aria-label="Custom emoji icon"
        value={isWebpIconDataUri(icon) ? '' : icon}
        maxLength={6}
        placeholder="Emoji"
        onChange={e => { markFormEdit(); setIcon(e.target.value) }}
       />
       <input
        ref={iconFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        hidden
        onChange={e => void handleUploadIcon(e.target.files?.[0])}
       />
       <button
        type="button"
        className="tracker-tool-btn"
        disabled={iconBusy}
        onClick={() => iconFileRef.current?.click()}
       >
        <Upload size={13} aria-hidden="true" />
        <span>{iconBusy ? 'Compressing…' : isWebpIconDataUri(icon) ? 'Change Icon' : 'Upload Icon'}</span>
       </button>
      </div>
     </div>
    </div>

    <div className="tracker-field">
     <span>4. Daily Habits Checklist <em>(at least 1 active habit)</em></span>

     <div className="tracker-suggestions" role="group" aria-label="One-tap habit suggestions">
      {TRACKER_HABIT_SUGGESTIONS.map(s => {
       const active = existingNames.has(s.name.toLowerCase())
       return (
        <button
         key={s.name}
         type="button"
         className={'tracker-suggestion-chip' + (active ? ' active' : '')}
         aria-pressed={active}
         onClick={() => handleSuggestion(s)}
        >
         {active ? <Check size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
         <span>{s.name}</span>
         <small>{s.category}</small>
        </button>
       )
      })}
     </div>

     <div className="tracker-add-row">
      <input
       type="text"
       value={habitName}
       maxLength={80}
       placeholder="Add custom habit and press Enter…"
       aria-label="New habit name"
       onChange={e => setHabitName(e.target.value)}
       onKeyDown={e => {
        if (e.key === 'Enter') {
         e.preventDefault()
         handleAddClick()
        }
       }}
      />
      <select aria-label="Habit category" value={habitCategory} onChange={e => setHabitCategory(e.target.value)}>
       {TRACKER_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
      </select>
      <input
       type="text"
       aria-label="Custom category"
       value={customCategory}
       maxLength={32}
       placeholder="Or custom…"
       className="tracker-custom-cat"
       onChange={e => setCustomCategory(e.target.value)}
       onKeyDown={e => {
        if (e.key === 'Enter') {
         e.preventDefault()
         handleAddClick()
        }
       }}
      />
      <button type="button" className="tracker-add-btn" onClick={handleAddClick}>
       <Plus size={15} aria-hidden="true" /> Add
      </button>
     </div>

     {inlineError && <p className="tracker-error-text" role="alert">{inlineError}</p>}

     {activeDrafts.length > 0 && (
      <ul className="tracker-draft-list" aria-label="Selected habits">
       {activeDrafts.map((h, i) => (
        <li key={(h.id ?? h.name) + i}>
         <span className="tracker-draft-index">{i + 1}</span>
         <strong>{h.name}</strong>
         <span className="tracker-cat-badge">{h.category}</span>
         <button
          type="button"
          className="tracker-remove-btn"
          aria-label={`Remove ${h.name}`}
          onClick={() => {
           markFormEdit()
           if (isEdit && h.id) {
            setHabits(prev => prev.map(item => item.id === h.id ? { ...item, archived: true } : item))
           } else {
            setHabits(prev => prev.filter(item => item !== h))
           }
          }}
         >
          <X size={14} />
         </button>
        </li>
       ))}
      </ul>
     )}
    </div>

    <label className="tracker-toggle-row">
     <input type="checkbox" checked={useWallpaper} onChange={e => { markFormEdit(); setUseWallpaper(e.target.checked) }} />
     <span>Show blurred <strong>“BREAK THE PATTERN TODAY…”</strong> manifesto behind this tracker</span>
    </label>

    {!isEdit && (
     <div className="tracker-paste-box tracker-live-code-box">
      <div className="tracker-code-head">
       <span className="tracker-code-title">
        Live .tracker JSON Code
        <span className={'tracker-sync-badge ' + codeStatus} role="status">
         {codeStatus === 'error' ? 'Waiting for valid JSON…' : codeStatus === 'code' ? 'Synced from code ✓' : 'Synced with form ✓'}
        </span>
       </span>
       <div className="tracker-code-actions">
        <button type="button" className="tracker-tool-btn compact" onClick={() => { setCodeDirty(false); setCodeStatus('form') }}>Format</button>
        <button type="button" className="tracker-tool-btn compact" onClick={() => void handleCopyCode()}>
         {codeCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
         <span>{codeCopied ? 'Copied' : 'Copy Code'}</span>
        </button>
       </div>
      </div>
      <textarea
       ref={codeBoxRef}
       rows={8}
       aria-label="Live tracker JSON code"
       className="tracker-code-textarea"
       value={codeDirty ? codeDraft : liveJson}
       spellCheck={false}
       placeholder='Paste AI JSON or full "1. Copy Code" response here — all fields above fill immediately'
       onChange={e => syncFromCodeInput(e.target.value, false)}
       onPaste={e => {
        const pasted = e.clipboardData?.getData('text')
        if (!pasted) return
        const el = e.currentTarget
        if (el.selectionStart === 0 && el.selectionEnd === el.value.length) {
         e.preventDefault()
         syncFromCodeInput(pasted, true)
        } else if (parseTrackerLiveDraft(pasted)) {
         e.preventDefault()
         syncFromCodeInput(pasted, true)
        }
       }}
       onBlur={() => {
        if (codeDirty && codeStatus !== 'error') {
         setCodeDirty(false)
         setCodeStatus('form')
        }
       }}
      />
      <small className="tracker-code-hint">Two-way live sync: edit the form above to generate code here, or paste/edit code here to auto-fill everything above.</small>
     </div>
    )}
   </div>

   <footer className="tracker-wizard-footer">
    <button type="button" className="tracker-secondary-btn" onClick={onClose}>Cancel</button>
    <button
     type="submit"
     className="tracker-primary-btn"
     style={themeMode === 'color' ? { background: activeAccent.hex, color: '#05080c' } : undefined}
     disabled={!canSubmit}
    >
     {busy ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Tracker App'}
    </button>
   </footer>
  </form>
 )
}

function mountDialog(label: string, render: (close: () => void) => React.ReactNode) {
 const existing = document.querySelector<HTMLDialogElement>('dialog.tracker-wizard-dialog[open]')
 if (existing) return
 const el = document.createElement('dialog')
 el.className = 'tracker-wizard-dialog'
 el.setAttribute('aria-label', label)
 document.body.append(el)
 const root = createRoot(el)
 let closed = false
 const cleanup = () => {
  if (closed) return
  closed = true
  root.unmount()
  el.remove()
 }
 const close = () => {
  if (el.open) el.close()
  cleanup()
 }
 el.addEventListener('close', cleanup, { once: true })
 el.addEventListener('cancel', e => {
  e.preventDefault()
  close()
 })
 root.render(render(close))
 el.showModal()
}

export function openTrackerWizard(_parent: string, onCreated: (entry: Entry) => void): void {
 mountDialog('New Tracker', close => (
  <TrackerWizardForm mode="create" parent="" onClose={close} onSaved={onCreated} />
 ))
}

export function openTrackerEditor(entry: Entry, onUpdated?: (entry: Entry) => void): void {
 const parsed = parseTrackerDocument(entry.answer, { id: entry.id, title: entry.name })
 if (!parsed) {
  toast('Could not parse this tracker file.')
  return
 }
 mountDialog('Edit Tracker', close => (
  <TrackerWizardForm
   mode="edit"
   parent={entry.parentId}
   existingEntry={entry}
   existingDoc={parsed}
   onClose={close}
   onSaved={updated => onUpdated?.(updated)}
  />
 ))
}

export async function copyTrackerCode(entry: Entry): Promise<void> {
 const parsed = parseTrackerDocument(entry.answer, { id: entry.id, title: entry.name })
 if (!parsed) {
  toast('Could not read this tracker file.')
  return
 }
 const code = formatTrackerLiveJson(parsed)
 try {
  if (navigator.clipboard?.writeText) {
   await navigator.clipboard.writeText(code)
   toast('Tracker code copied')
   return
  }
 } catch { /* fallback below */ }
 try {
  const ta = document.createElement('textarea')
  ta.value = code
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.append(ta)
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  if (ok) { toast('Tracker code copied'); return }
 } catch { /* modal fallback below */ }
 modal('Copy code', <textarea readOnly rows={10} defaultValue={code} style={{ width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: '.78rem' }} onFocus={e => e.currentTarget.select()} />)
}

export function openTrackerAbout(entry: Entry): void {
 const parsed = parseTrackerDocument(entry.answer, { id: entry.id, title: entry.name })
 if (!parsed) {
  toast('Could not read this tracker file.')
  return
 }
 const habits = activeHabits(parsed)
 const today = todayDateKey()
 const streak = computeStreakAndResilience(parsed, today)
 const xpInfo = computeXpAndRank(parsed)
 const accent = parsed.meta.themeMode === 'color' ? getTrackerAccent(parsed.meta.accentColor).name : 'Minimal (Nothing OS)'
 const created = Number.isFinite(Date.parse(parsed.meta.createdAt)) ? new Date(parsed.meta.createdAt).toLocaleDateString() : '—'
 const updated = Number.isFinite(Date.parse(parsed.meta.updatedAt)) ? new Date(parsed.meta.updatedAt).toLocaleString() : '—'
 modal(`About ${parsed.meta.title}`, (
  <div className="tracker-about-body">
   <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
    <TrackerIconDisplay icon={parsed.meta.icon} size={36} />
    <div style={{ minWidth: 0 }}>
     <strong style={{ display: 'block', fontSize: '1rem' }}>{parsed.meta.title}</strong>
     <small className="muted">{parsed.meta.description || 'Daily habit tracker'}</small>
    </div>
   </div>
   <dl className="finder-properties">
    <dt>Style</dt><dd>{accent}</dd>
    <dt>Habits</dt><dd>{habits.length} active</dd>
    <dt>Streak</dt><dd>{streak.activeStreak} days (best: {streak.bestStreak})</dd>
    <dt>Rank</dt><dd>{xpInfo.rank.badge} {xpInfo.rank.name} · {xpInfo.xp.toLocaleString()} XP</dd>
    <dt>Storage</dt><dd>Browser · Google Drive · .dc backup</dd>
    <dt>Created</dt><dd>{created}</dd>
    <dt>Updated</dt><dd>{updated}</dd>
   </dl>
  </div>
 ))
}
