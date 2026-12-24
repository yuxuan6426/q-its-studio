import { ordered, validScore, type Score } from './score.ts'
import { separation } from './distinguish.ts'
import { distance, fidelity, probabilities, processOverlap, state } from './wave.ts'

// Both versions advance on the same beat clock. A shorter version waits in
// its final state. A dangling control is never silently interpreted as a gate.
export function duet(before: Score, after: Score) {
  if (!validScore(before, true) || !validScore(after)) throw Error('对照需要一份完整的新稿。')
  const steps = Math.max(before.steps, after.steps)
  const complete = validScore(before)
  const sameWidth = complete && before.n === after.n
  const sameReadout = sameWidth && before.axes.join() === after.axes.join()
  const padded = [
    { ...before, steps },
    { ...after, steps },
  ]
  const notes = padded.map((s) => ordered(s.notes))
  const frames = Array.from({ length: steps + 1 }, (_, head) => {
    const gates = notes.map((list) => list.filter((g) => g.at === head - 1))
    const changed =
      gates[0].length !== gates[1].length ||
      gates[0].some((g, i) => {
        const h = gates[1][i]
        return g.op !== h.op || g.q !== h.q || g.to !== h.to || g.deg !== h.deg
      })
    const left = sameWidth ? state(before, false, head) : null,
      right = sameWidth ? state(after, false, head) : null
    const overlap = left && right ? fidelity(left, right) : null
    const apart = left && right ? separation(left, right) : null
    const tv = sameReadout
      ? distance(probabilities(state(before, true, head)), probabilities(state(after, true, head)))
      : null
    return { head, gates, changed, overlap, apart, tv }
  })
  const first = (f: (frame: (typeof frames)[number]) => boolean) => frames.find(f)?.head ?? null
  return {
    padded,
    steps,
    frames,
    complete,
    sameWidth,
    sameReadout,
    process: sameReadout ? processOverlap(before, after) : null,
    gate: first((f) => f.changed),
    state: first((f) => f.apart !== null && f.apart >= 1e-8),
    distribution: first((f) => f.tv !== null && f.tv >= 1e-8),
  }
}
export type Comparison = ReturnType<typeof duet>
