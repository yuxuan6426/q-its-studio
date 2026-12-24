import { integer, randomSeed, shotsList } from '../lab/engine.ts'
import {
  axisName,
  beat,
  endOf,
  maxEvents,
  maxSteps,
  place,
  validScore,
  word,
  type Basis,
  type Score,
} from './score.ts'
import { apply, distance, fidelity, probabilities, readings, state, type State } from './wave.ts'
import { compileDirect, verify } from './compiler.ts'
import { asLogical, localRun, runReport, type RecordRun } from './records.ts'

export type AxisChoice = { basis: string; tv: number; edits: number }
export type ReadoutPair = { a: Score; b: Score; overlap: number; bound: number; options: AxisChoice[] }
const cardinals = ['Z', 'X', 'Y'] as const
const clip = (v: number) => (v < 1e-13 ? 0 : v > 1 - 1e-13 ? 1 : v)
// The sum of squared complex 2x2 minors is the Gram determinant.
// For normalized pure states this is 1-F, without catastrophic loss of
// precision when the two states only differ by a tiny relative phase.
export function separation(a: State, b: State) {
  let sum = 0
  for (let i = 0; i < a.length; i += 2) {
    for (let j = i + 2; j < b.length; j += 2) {
      const x = a[i] * b[j] - a[i + 1] * b[j + 1] - a[j] * b[i] + a[j + 1] * b[i + 1]
      const y = a[i] * b[j + 1] + a[i + 1] * b[j] - a[j] * b[i + 1] - a[j + 1] * b[i]
      sum += x * x + y * y
    }
  }
  return clip(Math.sqrt(sum))
}
const size = (a: string, b: string) => a.split('').reduce((k, x, i) => k + Number(x !== b[i]), 0)
const checkedAxes = (s: Score, basis: string) => {
  if (basis.length !== s.n || !/^[XYZ]+$/.test(basis)) throw Error('读出方向与轨道数不一致。')
  return basis.split('').reverse() as Basis[]
}
export function groupReadouts(s: Score, basis: string, v: State) {
  if (
    !(v instanceof Float64Array) ||
    v.length !== 2 << s.n ||
    !v.every(Number.isFinite) ||
    Math.abs(v.reduce((n, x) => n + x * x, 0) - 1) > 1e-8
  )
    throw Error('状态宽度或归一化不符。')
  const after = v.slice()
  for (const gate of readings({ ...s, axes: checkedAxes(s, basis) })) apply(after, gate)
  return probabilities(after)
}
// Optimize over the 3^n local projective Pauli measurements. Both
// preparations use independent copies, with prior probabilities 1/2.
export function rankReadouts(a: Score, b: Score): ReadoutPair {
  if (!validScore(a) || !validScore(b) || a.n !== b.n) throw Error('需要两份轨数相同、连线完整的谱面。')
  const left = state(a, false),
    right = state(b, false)
  return { a, b, ...rankStates(a, left, right) }
}
export function rankStates(a: Score, left: State, right: State) {
  if (!validScore(a) || left.length !== 2 << a.n || right.length !== left.length)
    throw Error('比较的状态和轨数不匹配。')
  const overlap = clip(fidelity(left, right))
  const bound = (1 + separation(left, right)) / 2,
    reference = axisName(a)
  for (const v of [left, right])
    if (
      !(v instanceof Float64Array) ||
      !v.every(Number.isFinite) ||
      Math.abs(v.reduce((n, x) => n + x * x, 0) - 1) > 1e-8
    )
      throw Error('待选基的制备态无效。')
  const options: AxisChoice[] = []
  // X/Y/Z readouts on disjoint wires commute. Reuse each rotated
  // prefix for the three child branches of this search tree.
  const ops = {
    X: readings({ ...a, axes: a.axes.map(() => 'X') }),
    Y: readings({ ...a, axes: a.axes.map(() => 'Y') }),
  }
  function search(i: number, basis: string, u: State, v: State) {
    if (i === a.n) {
      options.push({
        basis,
        tv: clip(distance(probabilities(u), probabilities(v))),
        edits: size(basis, reference),
      })
      return
    }
    for (const axis of cardinals) {
      if (axis === 'Z') search(i + 1, 'Z' + basis, u, v)
      else {
        const p = u.slice(),
          q = v.slice()
        apply(p, ops[axis][i])
        apply(q, ops[axis][i])
        search(i + 1, axis + basis, p, q)
      }
    }
  }
  search(0, '', left, right)
  options.sort((x, y) => Math.round(y.tv * 1e13) - Math.round(x.tv * 1e13) || x.edits - y.edits)
  return { overlap, bound, options }
}
export function inspectBasis(plan: ReadoutPair, basis: string) {
  const axes = checkedAxes(plan.a, basis)
  const a = { ...plan.a, axes },
    b = { ...plan.b, axes }
  const left = probabilities(state(a)),
    right = probabilities(state(b))
  const tv = clip(distance(left, right))
  const rules = left.map((pa, i) => {
    const pb = right[i],
      delta = pa - pb,
      even = Math.abs(delta) <= 1e-13 / left.length
    return { word: word(i, a.n), pa, pb, index: i, delta, even, guess: even || delta > 0 ? 'A' : 'B' }
  })
  if ((1 + tv) / 2 > plan.bound + 1e-9) throw Error('读出比较与纯态界不一致。')
  return { basis, a, b, tv, accuracy: (1 + tv) / 2, rules }
}
export type Experiment = ReturnType<typeof inspectBasis>

// Classify each shot using the rule fixed by the *ideal* distributions.
// Ties are deterministically assigned to A. Do not fit on test counts.
export function judge(exp: Experiment, a: number[], b: number[]) {
  const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0),
    shots = sum(a)
  if (
    !Number.isSafeInteger(shots) ||
    !Number.isSafeInteger(2 * shots) ||
    shots < 1 ||
    shots !== sum(b) ||
    a.length !== exp.rules.length ||
    a.length !== b.length ||
    ![...a, ...b].every((x) => Number.isInteger(x) && x >= 0)
  )
    throw Error('两份对照需要相同的采样次数与读数宽度。')
  let hitA = 0,
    hitB = 0,
    ties = 0
  for (const { guess, index, even } of exp.rules) {
    if (guess === 'A') hitA += a[index]
    else hitB += b[index]
    if (even) ties += a[index] + b[index]
  }
  return {
    hitA,
    hitB,
    shots,
    ties,
    correct: hitA + hitB,
    total: 2 * shots,
    accuracy: (hitA + hitB) / (2 * shots),
  }
}
export type PairTrial = {
  a: RecordRun
  b: RecordRun
  judgement: ReturnType<typeof judge>
  exp: Experiment
}
export function tryBasis(exp: Experiment, shots: number, seeds?: [number, number]): PairTrial {
  if (!shotsList.includes(shots)) throw Error('请使用支持的采样次数。')
  if (
    seeds !== undefined &&
    (!Array.isArray(seeds) ||
      seeds.length !== 2 ||
      !integer(seeds[0], 0, 4294967295) ||
      !integer(seeds[1], 0, 4294967295) ||
      seeds[0] === seeds[1])
  )
    throw Error('两份采样需要两个不同的有效种子。')
  const first = seeds?.[0] ?? randomSeed(),
    second = seeds?.[1] ?? randomSeed()
  const run = (s: Score, seed: number) => localRun(s, verify(s, compileDirect(s)), shots, [0, 0], seed)
  const a = run(exp.a, first),
    b = run(exp.b, first === second ? (second + 1) >>> 0 : second)
  return { a, b, judgement: judge(exp, asLogical(a), asLogical(b)), exp }
}
export function comparisonReport(plan: ReadoutPair, exp: Experiment, trial?: PairTrial) {
  return {
    format: 'qits.discrimination.1',
    input: 'all zero',
    order: 'rightmost bit is Q0',
    prior: [0.5, 0.5],
    ties: 'A',
    preparation: [plan.a, plan.b],
    stateFidelity: plan.overlap,
    pureStateBound: plan.bound,
    settings: plan.options,
    selected: exp.basis,
    idealTV: exp.tv,
    idealSuccess: exp.accuracy,
    decision: exp.rules,
    trial:
      trial && trial.exp === exp
        ? { a: runReport(trial.a), b: runReport(trial.b), ...trial.judgement }
        : null,
  }
}

// A virtual phase contrast preserves the Z probabilities of the current
// state. Prefer the most balanced wire to maximize pure-state separation.
export function flipChoice(a: Score) {
  if (!validScore(a) || a.notes.length >= maxEvents || endOf(a) >= maxSteps) return null
  const p = probabilities(state(a, false))
  const items = a.axes
    .map((_, wire) => {
      const one = p.reduce((s, x, i) => s + ((i >> wire) & 1 ? x : 0), 0)
      return { wire, balance: Math.min(one, 1 - one) }
    })
    .sort((x, y) => Math.round(y.balance * 1e12) - Math.round(x.balance * 1e12))
  const best = items[0]
  if (best.balance < 1e-10) return null
  const b = place(a, beat('Z', best.wire, endOf(a)))
  return { wire: best.wire, b }
}
