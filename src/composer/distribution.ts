import template from '../content/rotations.json' with { type: 'json' }
import { exact, integer, isNum } from '../lab/engine.ts'
import {
  asKey,
  beat,
  counts,
  makeCompact,
  score,
  validScore,
  word,
  type Note,
  type Score,
} from './score.ts'
import {
  apply,
  argument,
  distance,
  fidelity,
  readings,
  localAxis,
  probabilities,
  processOverlap,
  simplify,
  state,
} from './wave.ts'
import { goal, prepare, standard, type Limits } from './targets.ts'
import { compileDirect } from './compiler.ts'
import { withinLimits } from './synthesis.ts'
export type Sketch = { n: number; weights: number[]; phases: number[] }
export type Origin = 'pairs' | 'separable' | 'multiplex' | 'stateprep'
export const originName: Record<Origin, string> = {
  pairs: '简式制备',
  separable: '独立单轨制备',
  multiplex: 'Qiskit 旋转模板',
  stateprep: 'Qiskit StatePreparation',
}
export function isSketch(x: unknown): x is Sketch {
  if (!exact(x, ['n', 'weights', 'phases']) || !integer(x.n, 1, 6)) return false
  const n = 1 << x.n
  return (
    Array.isArray(x.weights) &&
    x.weights.length === n &&
    [...x.weights].every((w) => isNum(w, 0, 1e6)) &&
    x.weights.some((w) => w > 0) &&
    Array.isArray(x.phases) &&
    x.phases.length === n &&
    [...x.phases].every((t) => isNum(t, -360, 360))
  )
}
export const circular = (deg: number) => (((deg % 360) + 540) % 360) - 180
export function shapeOf(s: Score): Sketch {
  const v = state(s, false, s.steps, 0, true)
  const p = probabilities(v),
    base = argument(
      v,
      p.findIndex((x) => x > 0),
    )
  return {
    n: s.n,
    weights: p.map((x) => x * 100),
    phases: p.map((x, i) => (x > 0 ? circular(argument(v, i) - base) : 0)),
  }
}
export const weightsOf = (s: Sketch) => {
  if (!isSketch(s)) throw Error('至少保留一个正权重。')
  const sum = s.weights.reduce((a, b) => a + b, 0)
  return s.weights.map((x) => x / sum)
}
export function goalVector(s: Sketch) {
  const p = weightsOf(s)
  const v = new Float64Array(p.length * 2)
  p.forEach((x, i) => {
    const phase = (s.phases[i] * Math.PI) / 180
    v[i * 2] = Math.cos(phase) * Math.sqrt(x)
    v[i * 2 + 1] = Math.sin(phase) * Math.sqrt(x)
  })
  return v
}
// A preparation target is fixed in the computational basis. Only the
// plotted reference follows the active measurement axes.
export function objectiveBins(desired: Sketch, s: Score) {
  if (!isSketch(desired) || s.n !== desired.n || !validScore(s, true))
    throw Error('目标轨数或测量基不符。')
  if (s.axes.every((axis) => axis === 'Z')) return weightsOf(desired)
  const vector = goalVector(desired)
  for (const gate of readings(s)) apply(vector, gate)
  return probabilities(vector)
}
export function preparationCheck(s: Score, desired: Sketch) {
  return checkShape({ ...s, axes: s.axes.map(() => 'Z') }, desired)
}
export function checkShape(s: Score, desired: Sketch) {
  if (!validScore(s) || !isSketch(desired) || s.n !== desired.n)
    return { match: false, overlap: 0, tv: 1 }
  const tv = distance(probabilities(state(s)), weightsOf(desired))
  const overlap = fidelity(state(s, false), goalVector(desired))
  return { match: overlap > 1 - 1e-9 && tv < 1e-8 && s.axes.every((v) => v === 'Z'), tv, overlap }
}
export function readSketch(text: string): Sketch {
  if (!text || text.length > 5500) throw Error('每行输入一个读数、权重与可选相位。')
  const rows = text
    .normalize('NFKC')
    .replaceAll('−', '-')
    .trim()
    .split(/[;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  let n = 0
  const taken = new Set<string>(),
    weights: number[] = [],
    phases: number[] = []
  for (const [j, row] of rows.entries()) {
    const [bits, weight, phase = '0', ...extra] = row.replace(/[：:,，]/g, ' ').split(/\s+/)
    if (
      !/^[01]{1,6}$/.test(bits) ||
      !weight ||
      extra.length ||
      !/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?%?$/.test(weight) ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?°?$/.test(phase)
    )
      throw Error('第 ' + (j + 1) + ' 行格式不对。试试 001 7 90°。')
    if (weight.endsWith('%') !== rows[0].includes('%')) throw Error('请统一使用权重，或全部写百分数。')
    if ((n && bits.length !== n) || taken.has(bits))
      throw Error('每个读数只能出现一次，所有位串长度必须相同。')
    if (!n) {
      n = bits.length
      weights.push(...Array(1 << n).fill(0))
      phases.push(...Array(1 << n).fill(0))
    }
    taken.add(bits)
    const i = parseInt(bits, 2)
    weights[i] = Number(weight.replace('%', ''))
    phases[i] = Number(phase.replace('°', ''))
  }
  if (rows[0]?.includes('%') && Math.abs(weights.reduce((a, b) => a + b, 0) - 100) > 1e-7)
    throw Error('百分数总和应为 100%，也可以只写相对权重。')
  const value = { n, weights, phases }
  if (!isSketch(value)) throw Error('相位范围 ±360°，单项权重 0 至 1000000，至少保留一项。')
  return value
}
export function sketchText(s: Sketch) {
  return s.weights
    .map((w, i) => (w ? word(i, s.n) + ' ' + w + ' ' + s.phases[i] + '°' : ''))
    .filter(Boolean)
    .join('\n')
}
function simple(s: Sketch) {
  const active = s.weights.flatMap((v, i) => (v ? [i] : []))
  const p = weightsOf(s),
    n = s.n
  const bits = active.map((i) => word(i, n))
  if (active.length === 1) return prepare(goal('word', n, bits))
  if (active.length === 2)
    return prepare(
      goal('duo', n, bits, p[active[0]], circular(s.phases[active[1]] - s.phases[active[0]])),
    )
  if (
    active.length === n &&
    active.every(
      (i, j) =>
        i === 1 << j &&
        Math.abs(p[i] - 1 / n) < 1e-12 &&
        Math.abs(circular(s.phases[i] - s.phases[1])) < 1e-10,
    )
  )
    return prepare(goal('one', n))
  if (
    active.length === p.length &&
    active.every(
      (i) =>
        Math.abs(p[i] - 1 / p.length) < 1e-12 && Math.abs(circular(s.phases[i] - s.phases[0])) < 1e-10,
    )
  )
    return prepare(goal('uniform', n))
  return null
}
// Single-wire factors are cheap to recognize even after decimal rounding.
// A pure reduced state has a unit Bloch vector. As with all candidates, the
// full complex vector and Z distribution are independently checked below.
function separable(s: Sketch) {
  if (s.n === 1 || s.weights.filter(Boolean).length < 3) return null
  const goal = goalVector(s),
    notes: Note[] = []
  for (let q = 0; q < s.n; q++) {
    const [x, y, z] = localAxis(goal, q)
    if (Math.hypot(x, y, z) < 1 - 1e-10) return null
    const theta = (Math.atan2(Math.hypot(x, y), z) * 180) / Math.PI
    const phase = (Math.atan2(y, x) * 180) / Math.PI
    if (theta > 1e-11) notes.push(beat('RY', q, 0, -1, theta))
    if (Math.abs(phase) > 1e-11) notes.push(beat('RZ', q, 1, -1, phase))
  }
  return score(s.n, notes)
}
// An unoccupied branch imposes no rotation constraint. Keep the smallest
// subset of higher wires that distinguishes all required angles. We only
// search masks of at most five wires, preferring closer controls on a tie.
type Slice = { controls: number[]; angles: number[]; index: (base: number) => number }
function reduceControls(table: (number | null)[]): Slice {
  const axis = Array.from({ length: Math.log2(table.length) }, (_, i) => i)
  const candidates = table
    .map((_, mask) => axis.filter((i) => (mask >> i) & 1))
    .sort((a, b) => a.length - b.length)
  for (const controls of candidates) {
    const index = (v: number) => controls.reduce((r, q, j) => r | (((v >> q) & 1) << j), 0)
    const values = Array<number | null>(1 << controls.length).fill(null)
    if (
      table.every((angle, i) => {
        if (angle === null) return true
        const j = index(i),
          previous = values[j]
        if (previous === null) values[j] = angle
        return previous === null || Math.abs(previous - angle) < 1e-11
      })
    )
      return { controls, index, angles: values.map((x) => x ?? 0) }
  }
  throw Error('旋转模板不完整。')
}
// Factor the state into conditional magnitude and phase rotations. For two
// occupied children RZ(beta) produces phases (parent ± beta/2). When only one
// child is occupied, recover the parent using that same equation, including
// any angle shared with a different branch by reduceControls.
function multiplex(s: Sketch) {
  const turns: { RY: Slice; RZ: Slice }[] = []
  let mass = weightsOf(s),
    phase = s.phases
  for (let q = 0; q < s.n; q++) {
    const ids = Array.from({ length: mass.length / 2 }, (_, i) => 2 * i)
    const RY = reduceControls(
      ids.map((i) =>
        mass[i] + mass[i + 1]
          ? (Math.atan2(Math.sqrt(mass[i + 1]), Math.sqrt(mass[i])) * 360) / Math.PI
          : null,
      ),
    )
    const RZ = reduceControls(
      ids.map((i) => (mass[i] && mass[i + 1] ? circular(phase[i + 1] - phase[i]) : null)),
    )
    turns.push({ RY, RZ })
    phase = ids.map((i, j) => {
      const half = RZ.angles[RZ.index(j)] / 2
      return mass[i] ? phase[i] + half : phase[i + 1] - half
    })
    mass = ids.map((i) => mass[i] + mass[i + 1])
  }
  const notes: Note[] = []
  const add = (g: Note) => {
    const last = notes.at(-1)
    if (g.op === 'CX' && last?.op === 'CX' && g.q === last.q && g.to === last.to) notes.pop()
    else notes.push({ ...g, at: notes.length })
  }
  // Each nontrivial rotation uses the public Qiskit decomposition generated
  // offline by tools/rotation_templates.py. Restore the selected controls.
  for (const op of ['RY', 'RZ'] as const)
    for (let q = s.n - 1; q >= 0; q--) {
      const { controls, angles } = turns[q][op]
      const apply = (deg: number) => {
        if (Math.abs(deg) > 1e-12) add(beat(op, q, 0, -1, deg))
      }
      if (!controls.length) {
        apply(angles[0])
        continue
      }
      const box = template.templates[controls.length - 1]
      for (const [i, sign] of box.sign.entries()) {
        apply(angles.reduce((sum, v, j) => sum + (sign[j] === '+' ? v : -v), 0) / angles.length)
        add(beat('CX', q + 1 + controls[box.control[i] - 1], 0, q))
      }
    }
  if (notes.length > 64) return null
  const c = makeCompact(score(s.n, notes))
  return validScore(c) ? simplify(c).score : null
}
export function sketchOptions(s: Sketch, remote?: Score | null) {
  if (!isSketch(s)) return []
  const choices: [Score | null, Origin][] = [
    [simple(s), 'pairs'],
    [separable(s), 'separable'],
    [multiplex(s), 'multiplex'],
    [remote ?? null, 'stateprep'],
  ]
  const seen = new Set<string>()
  return choices.flatMap(([v, origin]) => {
    if (!v || !validScore(v) || seen.has(asKey(v))) return []
    const verified = checkShape(v, s)
    if (!verified.match) return []
    seen.add(asKey(v))
    const metrics = counts(v),
      native = compileDirect(v)
    return [
      {
        score: v,
        origin,
        metrics,
        verified,
        cz: native.gates.filter((g) => g[0] === 'CZ').length,
        size: native.gates.length,
      },
    ]
  })
}
export type Prepared = ReturnType<typeof sketchOptions>[number]
export function selectPreparation(candidates: Prepared[], before: Score, limits: Limits = standard) {
  const cost = (p: Prepared) =>
    limits.priority === 'depth' ? p.metrics.depth : limits.priority === 'cz' ? p.cz : p.size
  return candidates
    .filter(
      (p) =>
        withinLimits(p.score, limits) && (!limits.keep || processOverlap(before, p.score) > 1 - 1e-10),
    )
    .sort((a, b) => cost(a) - cost(b) || a.metrics.total - b.metrics.total || a.size - b.size)
}
