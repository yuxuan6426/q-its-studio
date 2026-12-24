import {
  beat,
  endOf,
  makeCompact,
  maxEvents,
  maxSteps,
  score,
  validScore,
  word,
  type Note,
  type Score,
} from './score.ts'
import { processOverlap, state, type State } from './wave.ts'
import { rankStates, separation } from './distinguish.ts'

// A and B have identical computational-basis truth tables. In B the
// target rotation has the opposite sign: control=1 acquires phase pi.
export const hiddenSign = {
  a: score(2, [beat('CX', 0, 0, 1)]),
  b: score(2, [beat('RY', 1, 0, -1, 90), beat('CZ', 0, 1, 1), beat('RY', 1, 2, -1, -90)]),
}
export const inputThreshold = 1e-8
export function prefix(pattern: string, n: number) {
  if (
    typeof pattern !== 'string' ||
    pattern.length !== n ||
    !/^[01+]+$/.test(pattern) ||
    pattern.split('+').length > 2
  )
    throw Error('每条轨填 0 或 1，可选一条轨填 +。最右侧是 Q0。')
  return [...pattern].reverse().flatMap((v, q) => (v === '0' ? [] : [beat(v === '1' ? 'X' : 'H', q, 0)]))
}
// Keep the original timing when there is room. Compact only if shifting
// would exceed 64 beats and the actual gate count still fits.
export function feed(s: Score, pattern: string) {
  if (!validScore(s)) throw Error('只有完整谱面能添加输入。')
  const start = prefix(pattern, s.n)
  if (!start.length) return s
  if (start.length + s.notes.length > maxEvents) return null
  const gates = [...start, ...s.notes.map((g) => ({ ...g, at: g.at + 1 }))]
  const padded = score(s.n, gates, s.axes, Math.max(endOf(s) + 1, Math.min(maxSteps, s.steps + 1)))
  const result = padded.steps > maxSteps ? makeCompact(padded) : padded
  if (!validScore(result)) throw Error('输入与谱面不能合并。')
  return result
}

// Compute each basis column once. For an edge of the Boolean cube, the
// output for the corresponding single-plus input is its two endpoints'
// coherent sum. Never align their global phases independently.
function output(columns: State[], pattern: string) {
  const base = parseInt(pattern.replace('+', '0'), 2)
  const a = columns[base]
  if (!pattern.includes('+')) return a
  const b = columns[parseInt(pattern.replace('+', '1'), 2)]
  return a.map((v, i) => (v + b[i]) * Math.SQRT1_2)
}
function columns(s: Score) {
  return Array.from({ length: 1 << s.n }, (_, i) => state(s, false, s.steps, i))
}
function candidates(n: number) {
  const labels: string[] = []
  for (let i = 0; i < 1 << n; i++) {
    const value = word(i, n)
    labels.push(value)
    for (let q = 0; q < n; q++)
      if (value[q] === '0') labels.push(value.slice(0, q) + '+' + value.slice(q + 1))
  }
  return labels
}
type Probe = { pattern: string; distance: number; overhead: number; fits: boolean }
const compare = (a: Probe, b: Probe) =>
  Number(b.distance >= inputThreshold) - Number(a.distance >= inputThreshold) ||
  Math.round(b.distance * 1e12) - Math.round(a.distance * 1e12) ||
  a.overhead - b.overhead ||
  Number(a.pattern.includes('+')) - Number(b.pattern.includes('+')) ||
  (a.pattern < b.pattern ? -1 : a.pattern === b.pattern ? 0 : 1)
export function probeInputs(a: Score, b: Score) {
  if (!validScore(a) || !validScore(b) || a.n !== b.n) throw Error('需要两份完整、轨数相同的谱面。')
  const u = columns(a),
    v = columns(b)
  const tests = candidates(a.n)
    .map((pattern) => {
      const overhead = prefix(pattern, a.n).length
      return {
        pattern,
        overhead,
        fits: overhead + Math.max(a.notes.length, b.notes.length) <= maxEvents,
        distance: separation(output(u, pattern), output(v, pattern)),
      }
    })
    .sort(compare)
  const best = tests[0],
    available = tests.find((t) => t.fits)!,
    binary = tests.find((t) => !t.pattern.includes('+'))!
  const process = processOverlap(a, { ...b, axes: a.axes })
  const levels = {
    a,
    b,
    tests,
    best,
    available,
    binary,
    process,
    zero: tests.find((t) => /^0+$/.test(t.pattern))!,
  }
  return {
    ...levels,
    inspect(pattern: string) {
      const item = tests.find((t) => t.pattern === pattern)
      if (!item) throw Error('输入未列入本轮比较。')
      const gates = prefix(pattern, a.n)
      const prediction = rankStates(a, output(u, pattern), output(v, pattern))
      return { item, gates, prediction, prepared: [feed(a, pattern), feed(b, pattern)] as const }
    },
  }
}
export type InputScan = ReturnType<typeof probeInputs>
export type ProbeView = ReturnType<InputScan['inspect']>
export function probeReport(scan: InputScan, view: ProbeView) {
  const { a, b, tests, best, available, binary, process } = scan
  const { item, prepared, prediction, gates } = view
  return {
    format: 'qits.inputs.1',
    order: 'rightmost bit is Q0',
    family: 'all bit strings plus one optional +',
    original: [a, b],
    processOverlapIgnoringReadout: process,
    tests,
    maximum: best.pattern,
    maximumWithinBudget: available.pattern,
    maximumBinary: binary.pattern,
    selected: item.pattern,
    prefix: gates,
    prepared,
    traceDistance: item.distance,
    stateFidelity: prediction.overlap,
    pureStateBound: prediction.bound,
    readouts: prediction.options,
    threshold: inputThreshold,
  }
}
export function probeSteps(gates: Note[]) {
  return gates.length ? gates.map((g) => g.op + ' Q' + g.q).join('、') : '无需加门'
}
