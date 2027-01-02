/**
 * Deterministic 100,000-quote combinatorial engine.
 * 50 openers × 50 truths × 40 actions = 100,000 unique, grounded quotes.
 * Zero external API calls, < 12 KB, 100% offline.
 */
export const TRACKER_QUOTE_TOTAL = 100_000

const OPENERS: readonly string[] = [
 'Quit doomscrolling before it steals another week.',
 'Embrace boredom so your mind can breathe.',
 'Slow your mornings down and own the hour.',
 'Walk without headphones and hear your thoughts.',
 'Create phone boundaries that protect your focus.',
 'Eat without stimulation and reset your senses.',
 'Visualise your future clearly, then build it.',
 'Learn new skills even when starting feels slow.',
 'Seek discomfort; comfort hides the same loop.',
 'Start believing in yourself through quiet proof.',
 'Stare out the window and let clarity return.',
 'Experience life outside a glowing rectangle.',
 'Every sunrise resets the scoreboard.',
 'Discomfort is temporary; regret stays.',
 'Tiny daily promises build unbreakable trust.',
 'Nobody sees the quiet reps.',
 'Your future self is watching right now.',
 'Motivation starts fires; discipline keeps them lit.',
 'One honest day beats ten perfect plans.',
 'Waiting for the right mood wastes a year.',
 'Standards rise the moment excuses stop.',
 'Clarity follows action, never overthinking.',
 'Show up even at sixty percent.',
 'Consistency turns ordinary effort into armor.',
 'The loop breaks on a regular Tuesday.',
 'Action cures the fog faster than theory.',
 'Small wins stack louder than loud goals.',
 'Respect your calendar more than your cravings.',
 'You do not need permission to begin.',
 'Hard choices now buy easy mornings later.',
 'Momentum obeys whoever moves first.',
 'Energy follows attention; guard both fiercely.',
 'Focus on the next square, not the mountain.',
 'Today is the only day you can actually edit.',
 'A missed mood is not a missed habit.',
 'Quiet repetition rewires what feels natural.',
 'Protect the streak with humility, not ego.',
 'Comfort zones shrink when left untested.',
 'The cost of delay compounds silently.',
 'Discipline is self-respect in motion.',
 'Start clumsy; refine after you show up.',
 'Proof beats promises every single morning.',
 'Keep your promises when nobody checks.',
 'Yesterday is data; today is leverage.',
 'Build a routine that survives bad days.',
 'Excellence hides inside boring checklists.',
 'Stop negotiating with the snooze button.',
 'Progress loves people who track honestly.',
 'A calm mind chooses the harder right path.',
 'Break the pattern before the year repeats.'
]

const TRUTHS: readonly string[] = [
 'systems outlast bursts of willpower,',
 'small daily reps rewire identity,',
 'habits compound faster than talent,',
 'honest tracking removes blind spots,',
 'missed days only hurt when doubled,',
 'environment shapes focus more than hope,',
 'showing up protects your confidence,',
 'clarity grows from finished tasks,',
 'boring consistency wins every season,',
 'effort today trims tomorrow’s resistance,',
 'identity shifts with repeated evidence,',
 'routine frees willpower for hard work,',
 'unfinished loops drain quiet energy,',
 'momentum forgives imperfect starts,',
 'attention is your scarcest currency,',
 'steady pacing beats reckless sprints,',
 'self-trust is earned in private,',
 'friction drops with every repetition,',
 'one solid hour changes the whole day,',
 'discipline creates real freedom,',
 'tiny improvements multiply over months,',
 'excuses grow louder when entertained,',
 'clear cues beat vague intentions,',
 'simplicity keeps streaks alive longer,',
 'results lag behind effort—keep going,',
 'presence beats frantic multitasking,',
 'recovery powers sharper execution,',
 'honesty keeps your standard sharp,',
 'real change feels unglamorous at first,',
 'good defaults save tired evenings,',
 'daily review prevents silent drift,',
 'action shrinks fear down to size,',
 'consistency turns effort into instinct,',
 'focused blocks outperform long hours,',
 'ownership starts where blame ends,',
 'strong mornings anchor wild afternoons,',
 'progress rewards those who return,',
 'depth beats scattered busyness,',
 'calm execution outpaces panic,',
 'restarting fast saves the entire week,',
 'visible grids turn time into proof,',
 'boundaries protect your best energy,',
 'clarity beats chasing perfection,',
 'every rep casts a permanent vote,',
 'follow-through separates wish from craft,',
 'quiet work speaks loudest at day 66,',
 'measured days stay firmly in reach,',
 'resilience grows when you bounce back,',
 'order around you quiets the mind,',
 'tomorrow inherits what you repeat now,'
]

const ACTIONS: readonly string[] = [
 'so finish one small rep right now.',
 'so start the timer and protect ten minutes.',
 'so pick the next box and tick it cleanly.',
 'so close the distraction tab and begin.',
 'so keep the chain alive before nightfall.',
 'so lower the bar only to cross it today.',
 'so let your checklist carry the weight.',
 'so do the hard item before noon.',
 'so write one honest line after you finish.',
 'so move first and let mood catch up.',
 'so treat today like day one of the proof.',
 'so put your phone aside and lock in.',
 'so choose the rep your tomorrow needs.',
 'so act in the next sixty seconds.',
 'so build a clean green square today.',
 'so finish what you promised yourself.',
 'so focus on execution over perfection.',
 'so take a breath and complete the step.',
 'so stay steady and respect the process.',
 'so honor the plan you already wrote.',
 'so make the next choice count.',
 'so prove it with action, not intention.',
 'so turn this minute into momentum.',
 'so keep it simple and get it done.',
 'so stack one more win before sleep.',
 'so guard your morning and execute.',
 'so leave zero doubt on the board today.',
 'so step forward with quiet focus.',
 'so protect your streak with one more rep.',
 'so trade hesitation for steady effort.',
 'so anchor your day with this habit.',
 'so finish strong even if you start slow.',
 'so lock the habit in before midnight.',
 'so choose progress over idle scrolling.',
 'so give the next block full attention.',
 'so let discipline finish the sentence.',
 'so show up, tick it off, move forward.',
 'so keep building the evidence daily.',
 'so break the autopilot with one win.',
 'so make today unmistakably yours.'
]

export type DailyQuote = {
 index: number
 displayNumber: number
 total: number
 opener: string
 truth: string
 action: string
 text: string
}

/** Converts a YYYY-MM-DD key to a deterministic UTC day number. */
export function localDayNumber(dateKey: string): number {
 const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
 if (!m) return Math.floor(Date.now() / 86_400_000)
 const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
 return Math.floor(utc / 86_400_000)
}

/** Decodes an exact index 0..99,999 into its unique 3-part quote. */
export function decodeTrackerQuote(rawIndex: number): DailyQuote {
 const total = TRACKER_QUOTE_TOTAL
 const index = ((Math.trunc(rawIndex) % total) + total) % total
 const i = Math.floor(index / 2000) // 0..49
 const j = Math.floor((index % 2000) / 40) // 0..49
 const k = index % 40 // 0..39
 const opener = OPENERS[i]
 const truth = TRUTHS[j]
 const action = ACTIONS[k]
 return {
  index,
  displayNumber: index + 1,
  total,
  opener,
  truth,
  action,
  text: `${opener} ${truth[0].toUpperCase()}${truth.slice(1)} ${action}`
 }
}

export function getDailyTrackerQuote(dayNumber: number, offset = 0): DailyQuote {
 const safeOffset = Number.isFinite(offset) ? Math.trunc(offset) : 0
 const idx = ((Math.trunc(dayNumber) * 7919) + safeOffset * 104729) % TRACKER_QUOTE_TOTAL
 return decodeTrackerQuote(idx)
}

export const QUOTE_PART_COUNTS = Object.freeze({
 openers: OPENERS.length,
 truths: TRUTHS.length,
 actions: ACTIONS.length,
 total: OPENERS.length * TRUTHS.length * ACTIONS.length
})
