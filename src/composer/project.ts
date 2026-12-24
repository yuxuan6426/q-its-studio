import { exact, integer } from '../lab/engine.ts'
import { validScore, type Score } from './score.ts'
import { isSketch, type Sketch } from './distribution.ts'
import { mixes, type Mix } from './music.ts'

export type Settings = { bpm: number; mix: Mix; objective: Sketch | null }
export type Snapshot = { score: Score; settings?: Settings }
export const isMix = (v: unknown): v is Mix => typeof v === 'string' && Object.hasOwn(mixes, v)
export function validSettings(s: unknown): s is Settings {
  return (
    exact(s, ['bpm', 'mix', 'objective']) &&
    integer(s.bpm, 48, 180) &&
    isMix(s.mix) &&
    (s.objective === null || isSketch(s.objective))
  )
}

export function settingsFrom(s: { bpm: number; mix?: Mix; objective?: Sketch | null }): Settings {
  return { bpm: s.bpm, mix: s.mix ?? 'blend', objective: s.objective ?? null }
}
// Sharing a score must not share local history, prompts, account data,
// cloud receipts, a challenge solution log, or even the mute preference.
export function projectFile(score: Score, settings?: Settings) {
  if (!validScore(score, true) || (settings !== undefined && !validSettings(settings)))
    throw Error('请先检查谱面和声音设置。')
  return settings ? { format: 'qits.edit.2', score, settings } : { format: 'qits.edit.1', score }
}
export function readProject(x: unknown): Snapshot {
  if (exact(x, ['format', 'score']) && x.format === 'qits.edit.1' && validScore(x.score, true))
    return { score: x.score }
  if (
    exact(x, ['format', 'score', 'settings']) &&
    x.format === 'qits.edit.2' &&
    validScore(x.score, true) &&
    validSettings(x.settings)
  )
    return { score: x.score, settings: x.settings }
  throw Error('仅支持有效的谱面文件。运行记录请到实验簿导入。')
}
