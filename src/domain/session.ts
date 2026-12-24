import { paths, questions, type Answers, type Mode, type PickMap, type Step } from './lesson.ts'
import { version } from './physics.ts'

export type Entry = { step: Step; data: PickMap }
export type Attempt = { mode: Mode; entries: Entry[]; draft: PickMap }
export type Ledger = {
  schema: 1
  dataset: string
  active: Mode
  tracks: Record<Mode, Attempt>
  past: Attempt[]
}
export const historyLimit = 12
export const fresh = (mode: Mode): Attempt => ({ mode, entries: [], draft: {} })
export const initial = (): Ledger => ({
  schema: 1,
  dataset: version,
  active: 'quick',
  tracks: { quick: fresh('quick'), full: fresh('full') },
  past: [],
})
export const current = (a: Attempt) => paths[a.mode][a.entries.length]
export const complete = (a: Attempt) => current(a) === 'summary'
export const answersOf = (a: Attempt): Answers =>
  Object.fromEntries(a.entries.map((e) => [e.step, e.data]))
export function values(a: Attempt, step: Step) {
  return a.entries.find((e) => e.step === step)?.data ?? (step === current(a) ? a.draft : {})
}
export function allowed(a: Attempt, step: Step) {
  const index = paths[a.mode].indexOf(step)
  return index >= 0 && index <= a.entries.length && (current(a) !== 'transfer' || step === 'transfer')
}
export function started(a: Attempt) {
  return a.entries.length > 0 || Object.keys(a.draft).length > 0
}
export function changed(a: Attempt, key: string, value: string): Attempt {
  if (complete(a)) return a
  const d = { ...a.draft, [key]: value }
  if (current(a) === 'verify' && key === 'angle' && value === '90') d.sawX = '1'
  if (current(a) === 'swap' && key === 'flipped' && value === '1') d.didFlip = '1'
  if (!checkData(current(a), d, answersOf(a), a.mode, false)) return a
  return { ...a, draft: d }
}
function record(x: unknown): x is Record<string, unknown> {
  return (
    typeof x === 'object' &&
    x !== null &&
    !Array.isArray(x) &&
    Object.getPrototypeOf(x) === Object.prototype
  )
}
function keys(x: Record<string, unknown>, expected: string[]) {
  return Object.keys(x).length === expected.length && expected.every((k) => Object.hasOwn(x, k))
}
function checkData(step: Step, d: unknown, known: Answers, mode: Mode, final: boolean): d is PickMap {
  if (!record(d)) return false
  const fields = questions(step, known, mode)
  if (final && fields.some((f) => !Object.hasOwn(d, f.key))) return false
  for (const [name, value] of Object.entries(d)) {
    if (typeof value !== 'string') return false
    if (step === 'verify') {
      if (name === 'angle' && /^(0|[1-9]\d?)$/.test(value) && Number(value) <= 90) continue
      if (name === 'sawX' && value === '1') continue
    }
    if (step === 'swap') {
      if (name === 'flipped' && ['0', '1'].includes(value)) continue
      if (name === 'didFlip' && value === '1') continue
    }
    if (!fields.some((f) => f.key === name && f.options.some(([code]) => code === value))) return false
  }
  if (step === 'verify') {
    if (d.angle === '90' && d.sawX !== '1') return false
    if (d.sawX === '1' && !Object.hasOwn(d, 'angle')) return false
    if (final && d.sawX !== '1') return false
  }
  if (step === 'swap') {
    if (d.flipped === '1' && d.didFlip !== '1') return false
    if (d.didFlip === '1' && !Object.hasOwn(d, 'flipped')) return false
    if (final && d.didFlip !== '1') return false
  }
  return true
}
export function ready(a: Attempt) {
  return !complete(a) && checkData(current(a), a.draft, answersOf(a), a.mode, true)
}
// The caller must supply the step it rendered. A duplicate DOM event can never
// advance a second step, even if the next one has no required fields.
export function submit(a: Attempt, step: Step): Attempt {
  if (step !== current(a) || !ready(a)) return a
  return { ...a, entries: [...a.entries, { step, data: { ...a.draft } }], draft: {} }
}
export function isAttempt(v: unknown): v is Attempt {
  if (
    !record(v) ||
    !keys(v, ['mode', 'entries', 'draft']) ||
    (v.mode !== 'quick' && v.mode !== 'full') ||
    !Array.isArray(v.entries)
  )
    return false
  const mode = v.mode
  if (v.entries.length >= paths[mode].length) return false
  const known: Answers = {}
  for (let i = 0; i < v.entries.length; i++) {
    const e = v.entries[i],
      step = paths[mode][i]
    if (
      !record(e) ||
      !keys(e, ['step', 'data']) ||
      e.step !== step ||
      !checkData(step, e.data, known, mode, true)
    )
      return false
    known[step] = e.data
  }
  return checkData(paths[mode][v.entries.length], v.draft, known, mode, false)
}
export function isLedger(v: unknown): v is Ledger {
  if (
    !record(v) ||
    !keys(v, ['schema', 'dataset', 'tracks', 'active', 'past']) ||
    v.schema !== 1 ||
    v.dataset !== version ||
    (v.active !== 'quick' && v.active !== 'full') ||
    !record(v.tracks) ||
    !keys(v.tracks, ['quick', 'full'])
  )
    return false
  const { quick, full } = v.tracks
  return (
    isAttempt(quick) &&
    quick.mode === 'quick' &&
    isAttempt(full) &&
    full.mode === 'full' &&
    Array.isArray(v.past) &&
    v.past.length <= historyLimit &&
    v.past.every((p) => isAttempt(p) && started(p))
  )
}
export type Action =
  | { type: 'choose'; mode: Mode; step: Step; key: string; value: string }
  | { type: 'commit'; mode: Mode; step: Step }
  | { type: 'switch'; mode: Mode }
  | { type: 'restart'; mode: Mode }
export function reduce(s: Ledger, act: Action): Ledger {
  const a = s.tracks[s.active]
  if (act.type === 'switch') {
    if (current(a) === 'transfer' || s.active === act.mode) return s
    return { ...s, active: act.mode }
  }
  if (s.active !== act.mode) return s
  if (act.type === 'restart') {
    if (!started(a)) return s
    return {
      ...s,
      past: [a, ...s.past].slice(0, historyLimit),
      tracks: { ...s.tracks, [s.active]: fresh(s.active) },
    }
  }
  if (current(a) !== act.step) return s
  const next = act.type === 'commit' ? submit(a, act.step) : changed(a, act.key, act.value)
  return a === next ? s : { ...s, tracks: { ...s.tracks, [s.active]: next } }
}
