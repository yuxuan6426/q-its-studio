import {
  beat,
  label,
  ordered,
  place,
  rotary,
  validScore,
  type Note,
  type Score,
  type SymbolName,
} from './score.ts'
import { processOverlap } from './wave.ts'

type Candidate = { source: Score; index: number; message: string }
const spins: Partial<Record<SymbolName, [SymbolName, number]>> = {
  X: ['RX', 180],
  Y: ['RY', 180],
  Z: ['RZ', 180],
  S: ['RZ', 90],
  SDG: ['RZ', -90],
  T: ['RZ', 45],
  TDG: ['RZ', -45],
  SX: ['RX', 90],
  SXDG: ['RX', -90],
  CZ: ['CP', 180],
}
// Promote a fixed gate in a preview only. Every proposal preserves the
// input-output transformation up to one common phase at its initial angle.
export function makeKnob(s: Score, which?: Note): Candidate | null {
  if (!validScore(s)) return null
  const list = ordered(s.notes)
  if (!which) {
    const index = list.findIndex((g) => rotary(g.op))
    if (index !== -1) return { source: s, index, message: '' }
  } else if (!list.includes(which)) return null
  else if (rotary(which.op)) return { source: s, index: list.indexOf(which), message: '' }
  function check(source: Score, g: Note, message: string) {
    const index = ordered(source.notes).indexOf(g)
    if (index === -1 || processOverlap(s, source) < 1 - 1e-10) throw Error('初始角度未通过等价检查。')
    return { source, index, message }
  }
  for (const note of which ? [which] : list) {
    const mapped = spins[note.op],
      start = '第 ' + (note.at + 1) + ' 拍 ' + label(note)
    if (mapped) {
      const gate = beat(mapped[0], note.q, note.at, note.to, mapped[1])
      return check(
        { ...s, notes: s.notes.map((v) => (v === note ? gate : v)) },
        gate,
        start + ' 暂换为 ' + label(gate),
      )
    }
    if (note.op === 'H') {
      const gate = beat('RY', note.q, note.at + 1, -1, 90)
      const first = { ...s, notes: s.notes.map((v) => (v === note ? beat('Z', note.q, note.at) : v)) }
      let next: Score
      try {
        next = place(first, gate)
        next.steps = Math.max(s.steps, 1 + Math.max(...next.notes.map((v) => v.at)))
      } catch {
        continue
      }
      return check(
        next,
        gate,
        start +
          ' 暂时展开为 Z 和 RY(90°)' +
          (s.notes.some((v) => v !== note && v.at !== next.notes.find((g) => g === v)?.at)
            ? '，后面的拍号顺延'
            : ''),
      )
    }
  }
  if (which) return null
  // With no replaceable note, offer an identity rotation at the start.
  for (const at of [0, ...Array.from({ length: s.steps - 1 }, (_, i) => i + 1)]) {
    const gate = beat('RY', 0, at, -1, 0)
    let next: Score
    try {
      next = place(s, gate)
      next.steps = Math.max(s.steps, 1 + Math.max(...next.notes.map((v) => v.at)))
    } catch {
      continue
    }
    return check(
      next,
      gate,
      '第 ' +
        (at + 1) +
        ' 拍暂加 RY(0°) Q0' +
        (s.notes.some((v) => !next.notes.includes(v)) ? '，后面的拍号顺延' : ''),
    )
  }
  return null
}
