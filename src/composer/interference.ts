import { integer } from '../lab/engine.ts'
import { beat, endOf, ordered, place, validScore, word, type Note, type Score } from './score.ts'
import {
  adjoint,
  apply,
  distance,
  fidelity,
  initial,
  probabilities,
  readings,
  state,
  type State,
} from './wave.ts'

const radians = Math.PI / 180
const clean = (n: number) => (Math.abs(n) < 1e-13 ? 0 : Math.abs(n - 1) < 1e-13 ? 1 : n)
const bounded = (x: number) => Math.max(0, Math.min(1, clean(x)))
const range = (length: number) => Array.from({ length }, (_, i) => i)
export const signedAngle = (x: number) => clean((((x % 360) + 540) % 360) - 180)
export type Term = {
  index: number
  re: number
  im: number
  atCut: number
  transition: number
  power: number
}
type Optimum = { modulation: number; wire: number; outcome: number }
type Cut = { index: number; forward: State; without: number[]; tv: number; best: Optimum }

// At a beat boundary the amplitude of final word k is
//   sum_j <k|suffix|j><j|prefix|0>.
// The adjoint applied to |k> supplies the conjugate of the suffix row.
// Keeping only the squared sizes of these summands corresponds to a full
// Z measurement of all wires at this boundary, forgetting its outcome.
export function timeline(score: Score) {
  if (!validScore(score)) throw Error('先把联动门接完，再检查干涉。')
  const n = score.n,
    width = 1 << n,
    states = range(width)
  const groups = range(score.steps + 1).map(() => [] as Note[])
  for (const op of ordered(score.notes)) groups[op.at].push(op)
  groups[score.steps] = readings(score)
  const v = initial(n)
  const cuts: Cut[] = groups.map((ops, index) => {
    const forward = v.slice()
    for (const op of ops) apply(v, op)
    return {
      index,
      forward,
      without: Array(width).fill(0),
      tv: 0,
      best: { modulation: 0, wire: 0, outcome: 0 },
    }
  })
  const final = probabilities(v),
    re = new Float64Array(n),
    im = new Float64Array(n)
  const inverse = groups.map((ops) => ops.map(adjoint).reverse())
  for (const k of states) {
    const row = initial(n, k)
    for (let i = cuts.length - 1; i >= 0; i--) {
      const cut = cuts[i],
        vec = cut.forward
      for (const op of inverse[i]) apply(row, op)
      re.fill(0)
      im.fill(0)
      let total = 0
      for (let j = 0; j < width; j++) {
        const u = 2 * j,
          ar = vec[u],
          ai = vec[u + 1],
          br = row[u],
          bi = row[u + 1]
        const x = ar * br + ai * bi,
          y = ai * br - ar * bi
        total += x * x + y * y
        if (!x && !y) continue
        for (let q = 0; q < n; q++)
          if ((j >> q) & 1) {
            re[q] += x
            im[q] += y
          }
      }
      cut.without[k] = bounded(total)
      // An RZ at the cut sets a relative phase between the q=0 and q=1
      // groups. The exact peak-to-trough range is four times |A| |B|.
      for (let q = 0; q < n; q++) {
        const modulation = bounded(
          4 * Math.hypot(re[q], im[q]) * Math.hypot(v[2 * k] - re[q], v[2 * k + 1] - im[q]),
        )
        if (modulation > cut.best.modulation + 1e-11) cut.best = { modulation, wire: q, outcome: k }
      }
    }
  }
  let best = 0,
    peak = 0,
    change = 0
  for (const c of cuts) {
    c.tv = bounded(distance(c.without, final))
    const strength = Math.max(c.best.modulation, c.tv)
    peak = Math.max(peak, strength)
    // The recommended cut is for the phase control. Wide distributions can
    // have a large total variation even when no single dial is responsive.
    const modulation = c.best.modulation
    if (
      modulation > change + 1e-11 ||
      (modulation > 1e-11 &&
        Math.abs(change - modulation) < 1e-11 &&
        c.index <= endOf(score) &&
        groups[c.index - 1]?.length)
    ) {
      best = c.index
      change = modulation
    }
  }
  return { score, final, cuts, inverse, groups, peak, best, change }
}
export type Timeline = ReturnType<typeof timeline>
export function contributions(t: Timeline, cut: number, k: number) {
  const { score } = t
  if (!integer(cut, 0, score.steps) || !integer(k, 0, (1 << score.n) - 1))
    throw Error('请选择谱面内的拍号和读数。')
  const row = initial(score.n, k),
    v = t.cuts[cut].forward
  for (let i = score.steps; i >= cut; i--) for (const op of t.inverse[i]) apply(row, op)
  const terms: Term[] = []
  for (let i = 0; i < row.length; i += 2) {
    const ar = v[i],
      ai = v[i + 1],
      br = row[i],
      bi = row[i + 1]
    const re = ar * br + ai * bi,
      im = ai * br - ar * bi
    const power = re * re + im * im
    if (power > 1e-28)
      terms.push({
        index: i / 2,
        re,
        im,
        atCut: bounded(ar * ar + ai * ai),
        transition: bounded(br * br + bi * bi),
        power,
      })
  }
  return terms
}

export function phaseResponse(terms: Term[], wire: number) {
  if (!integer(wire, 0, 5)) throw Error('请选择有效轨道。')
  const groups = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]
  let measured = 0
  for (const term of terms) {
    const branch = groups[(term.index >> wire) & 1]
    branch.x += term.re
    branch.y += term.im
    measured += term.power
  }
  const [a, b] = groups
  const real = a.x * b.x + a.y * b.y,
    imag = a.x * b.y - a.y * b.x
  const constant = a.x * a.x + a.y * a.y + b.x * b.x + b.y * b.y
  const offset = Math.hypot(real, imag) * 2
  const maxAngle = offset < 1e-12 ? 0 : signedAngle(-Math.atan2(imag, real) / radians)
  const minAngle = offset < 1e-12 ? 0 : signedAngle(maxAngle + 180)
  const probability = (deg: number) => {
    if (!Number.isFinite(deg)) throw Error('请检查相位角。')
    return bounded(constant + 2 * (real * Math.cos(deg * radians) - imag * Math.sin(deg * radians)))
  }
  return {
    groups,
    probability,
    measured: bounded(measured),
    minAngle,
    maxAngle,
    min: bounded(constant - offset),
    max: bounded(constant + offset),
    wire,
  }
}
export type ResponseCurve = ReturnType<typeof phaseResponse>

// Common global phases do not affect the displayed probabilities. Rotate
// all arrows into the frame where the first nonzero contribution at 0° lies
// along +x. At every setting the origin-to-tip vector is their complex sum.
export function vectors(terms: Term[], wire: number, deg: number) {
  if (!Number.isFinite(deg) || Math.abs(deg) > 360 || !integer(wire, 0, 5))
    throw Error('请检查相位和轨道。')
  const start = terms[0],
    ref = start ? Math.atan2(start.im, start.re) : 0
  let x = 0,
    y = 0
  const parts = terms.map((term) => {
    const theta = ((term.index >> wire) & 1 ? deg * radians : 0) - ref
    const a = x,
      b = y
    const dx = term.re * Math.cos(theta) - term.im * Math.sin(theta)
    const dy = term.im * Math.cos(theta) + term.re * Math.sin(theta)
    x += dx
    y += dy
    return { ...term, a, b, x, y, angle: signedAngle(Math.atan2(dy, dx) / radians) }
  })
  return { parts, x: clean(x), y: clean(y), power: bounded(x * x + y * y) }
}
export function insertPhase(t: Timeline, cut: number, wire: number, deg: number) {
  if (
    !integer(wire, 0, t.score.n - 1) ||
    !integer(cut, 0, t.score.steps) ||
    !Number.isFinite(deg) ||
    Math.abs(deg) > 360
  )
    throw Error('请检查角度、拍号或轨道。')
  const pulse = beat('RZ', wire, cut, -1, deg)
  const next = deg === 0 ? t.score : place(t.score, pulse)
  const ref = t.cuts[cut].forward.slice()
  apply(ref, pulse)
  for (let i = cut; i < t.groups.length; i++) for (const op of t.groups[i]) apply(ref, op)
  if (!validScore(next) || fidelity(ref, state(next)) < 1 - 1e-10)
    throw Error('写回与预演不一致，请保留原稿。')
  return next
}
export function exportTerms(t: Timeline, cut: number, k: number, wire: number, deg: number) {
  if (!integer(wire, 0, t.score.n - 1)) throw Error('请选择谱面内的轨道。')
  const { score } = t,
    terms = contributions(t, cut, k),
    r = vectors(terms, wire, deg)
  return {
    format: 'qits.paths.1',
    score,
    cut,
    readout: word(k, score.n),
    wire,
    angleDegrees: deg,
    frame: 'phase relative to the first nonzero path at 0 degrees, ignoring a shared global phase',
    coherent: r.power,
    afterIgnoredZ: t.cuts[cut].without[k],
    terms: r.parts.map((term) => ({
      word: word(term.index, score.n),
      probabilityAtCut: term.atCut,
      conditional: term.transition,
      contribution: [term.x - term.a, term.y - term.b],
      incoherent: term.power,
    })),
  }
}
