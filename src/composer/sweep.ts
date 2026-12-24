import { exact, integer, isNum, shotsList, wilson } from '../lab/engine.ts'
import { axisName, ordered, rotary, validScore, word, type Basis, type Score } from './score.ts'
import { estimate, product, projection } from './observe.ts'
import { sampleFrequencies, state, type State } from './wave.ts'

// The spelling of each mask, including a wildcard or an identity, runs
// left-to-right from the highest wire to Q0, matching the spectrum.
export type Meter = { kind: 'prob' | 'pauli'; basis: string; read: string }
export type Aim = 'max' | 'min' | number
export type Dial = { source: Score; index: number }
export type Sweep = Dial & { meter: Meter; goal: Aim }
export type Harmonic = { constant: number; cos: number; sin: number }
export type SamplePlan = { points: number; shots: number; seed: number }
export const sampleSizes = [12, 24, 36, 72]
const rad = Math.PI / 180,
  epsilon = 1e-12
export function principal(deg: number) {
  if (!Number.isFinite(deg)) throw Error('角度必须是有限数。')
  const v = ((deg % 360) + 360) % 360
  return v > 360 - 1e-11 || v < 1e-11 ? 0 : v
}
export function single(s: Score, q: number, bit = 1): Meter {
  return {
    kind: 'prob',
    basis: axisName(s),
    read: s.axes
      .map((_, i) => (q === i ? String(bit) : '*'))
      .reverse()
      .join(''),
  }
}
export function pauli(s: Score, read: string): Meter {
  return {
    kind: 'pauli',
    basis: [...read].map((v, i) => (v === 'I' ? s.axes[s.n - 1 - i] : v)).join(''),
    read,
  }
}
export function validMeter(s: Score, m: unknown): m is Meter {
  if (
    !exact(m, ['kind', 'basis', 'read']) ||
    typeof m.basis !== 'string' ||
    m.basis.length !== s.n ||
    !/^[XYZ]+$/.test(m.basis) ||
    typeof m.read !== 'string' ||
    m.read.length !== s.n
  )
    return false
  if (m.kind === 'prob') return /^[01*]+$/.test(m.read) && /[01]/.test(m.read)
  return (
    m.kind === 'pauli' &&
    /^[IXYZ]+$/.test(m.read) &&
    /[XYZ]/.test(m.read) &&
    [...m.read].every((v, i) => v === 'I' || v === (m.basis as string)[i])
  )
}
export function validDial(s: unknown, index: unknown): s is Score {
  return validScore(s) && integer(index, 0, s.notes.length - 1) && rotary(ordered(s.notes)[index].op)
}
export function validSweep(p: unknown): p is Sweep {
  return (
    exact(p, ['source', 'index', 'meter', 'goal']) &&
    validDial(p.source, p.index) &&
    validMeter(p.source, p.meter) &&
    (p.goal === 'max' || p.goal === 'min' || isNum(p.goal, p.meter.kind === 'pauli' ? -1 : 0, 1))
  )
}
export function replaceAngle(d: Dial, deg: number): Score {
  if (!validDial(d.source, d.index) || !isNum(deg, -720, 720))
    throw Error('选一个完整的旋转门，角度在 −720° 到 720° 之间。')
  const g = ordered(d.source.notes)[d.index]
  return { ...d.source, notes: d.source.notes.map((v) => (v === g ? { ...v, deg } : v)) }
}
export function previewAt(p: Sweep, deg: number) {
  if (!validSweep(p)) throw Error('请确认要调的门、读出与目标值。')
  return { ...replaceAngle(p, deg), axes: [...p.meter.basis].reverse() as Basis[] }
}
export function readAt(p: Sweep, deg: number) {
  const s = previewAt(p, deg),
    { kind, read } = p.meter
  // Preserve small expectations here. The short card in the assistant
  // rounds near zero for display and must not feed the harmonic solver.
  const mask = parseInt(read.replace(/[01]/g, '1').replaceAll('*', '0'), 2),
    bits = parseInt(read.replaceAll('*', '0'), 2)
  const obs =
    kind === 'pauli'
      ? product(s, read)
      : projection(s, s.axes, 'P(' + read + ')', (x) => Number((x & mask) === bits))
  const raw = obs.values.reduce((sum, v, i) => sum + v * obs.p[i], 0)
  return { ...obs, value: Math.max(kind === 'pauli' ? -1 : 0, Math.min(1, raw)) }
}

// Each permitted generator has just two eigenvalues separated by one.
// A single occurrence of the parameter may therefore have only the
// constant and first Fourier modes in a linear measurement.
function harmonic(zero: number, ninety: number, opposite: number) {
  const constant = (zero + opposite) / 2
  return { constant, cos: zero - constant, sin: ninety - constant }
}
export function valueAt(f: Harmonic, deg: number) {
  if (![f.constant, f.cos, f.sin, deg].every(Number.isFinite)) throw Error('参数必须是有限数。')
  return f.constant + f.cos * Math.cos(deg * rad) + f.sin * Math.sin(deg * rad)
}
const distance = (x: number, y: number) => Math.abs(principal(x - y + 180) - 180)
const rounded = (d: number) => Math.round(d * 1e9)
export function nearby(deg: number, start: number) {
  if (!isNum(start, -720, 720)) throw Error('原角度需在 −720° 到 720° 之间。')
  return [-2, -1, 0, 1, 2]
    .map((v) => 360 * v + principal(deg))
    .filter((v) => v >= -720 && v <= 720)
    .sort(
      (a, b) =>
        rounded(Math.abs(a - start)) - rounded(Math.abs(b - start)) ||
        rounded(Math.abs(a)) - rounded(Math.abs(b)) ||
        b - a,
    )[0]
}
export function solution(p: Sweep) {
  if (!validSweep(p)) throw Error('请确认要调的门、读出与目标值。')
  const g = ordered(p.source.notes)[p.index]
  const evaluate = (d: number) => readAt(p, d).value!
  const f = harmonic(evaluate(0), evaluate(90), evaluate(180))
  const size = Math.hypot(f.cos, f.sin),
    flat = size < epsilon
  const radius = flat ? 0 : size
  const bound = (v: number) => Math.max(p.meter.kind === 'prob' ? 0 : -1, Math.min(1, v))
  const low = bound(f.constant - radius),
    high = bound(f.constant + radius)
  const target = p.goal === 'min' ? low : p.goal === 'max' ? high : p.goal
  const attainable = target >= low - epsilon && target <= high + epsilon
  const best = Math.max(low, Math.min(high, target)),
    phase = flat ? 0 : Math.atan2(f.sin, f.cos) / rad
  const offset =
    flat || high - best < epsilon
      ? 0
      : best - low < epsilon
        ? 180
        : Math.acos(Math.max(-1, Math.min(1, (best - f.constant) / radius))) / rad
  // One representative per period. A flat response needs no edit.
  const candidates = flat
    ? [g.deg]
    : [phase + offset, ...(offset === 0 || offset === 180 ? [] : [phase - offset])].map((d) =>
        nearby(d, g.deg),
      )
  const checks = [270, -45, g.deg].map((deg) => ({
    deg,
    direct: evaluate(deg),
    prediction: valueAt(f, deg),
  }))
  const answers = candidates
    .map((deg) => ({ deg, value: evaluate(deg) }))
    .sort(
      (a, b) =>
        rounded(distance(a.deg, g.deg)) - rounded(distance(b.deg, g.deg)) ||
        rounded(Math.abs(a.deg - g.deg)) - rounded(Math.abs(b.deg - g.deg)) ||
        principal(a.deg) - principal(b.deg),
    )
  if (
    checks.some((x) => Math.abs(x.direct - x.prediction) > 1e-10) ||
    answers.some((x) => Math.abs(x.value - best) > 1e-10)
  )
    throw Error('整圈曲线和完整线路复算不符，保留原稿。')
  return { f, radius, flat, low, high, target, best, attainable, checks, answers }
}
export type Solution = ReturnType<typeof solution>

// Find a witness even when the current detector is blind. For X mask a
// and Z mask b the operator is i^popcount(a&b) X^a Z^b. A real Walsh
// transform in b evaluates all Z parities for each offset a at once.
function pop(v: number) {
  let count = 0
  while (v) {
    v &= v - 1
    count++
  }
  return count
}
function spectrum(v: State) {
  const size = v.length / 2,
    table = new Float64Array(size * size)
  const re = new Float64Array(size),
    im = re.slice()
  for (let a = 0; a < size; a++) {
    for (let i = 0; i < size; i++) {
      const j = 2 * (i ^ a),
        k = 2 * i
      re[i] = v[j] * v[k] + v[j + 1] * v[k + 1]
      im[i] = v[j] * v[k + 1] - v[j + 1] * v[k]
    }
    for (const col of [re, im])
      for (let step = 1; step < size; step *= 2) {
        for (let j = 0; j < size; j += 2 * step)
          for (let i = j; i < j + step; i++) {
            const x = col[i],
              y = col[i + step]
            col[i] = x + y
            col[i + step] = x - y
          }
      }
    for (let b = 0; b < size; b++) {
      const k = pop(a & b) % 4
      table[a * size + b] = k === 0 ? re[b] : k === 1 ? -im[b] : k === 2 ? -re[b] : im[b]
    }
  }
  return table
}
export function witnesses(d: Dial) {
  const { source: s } = d
  const n = 1 << s.n,
    original = axisName(s)
  const [x, y, z] = [0, 90, 180].map((deg) => spectrum(state(replaceAngle(d, deg), false)))
  const ranking = []
  for (let i = 1; i < x.length; i++) {
    const a = Math.floor(i / n),
      b = i % n,
      f = harmonic(x[i], y[i], z[i])
    let read = ''
    for (let j = 0; j < s.n; j++) read = 'IXZY'[((a >> j) & 1) + 2 * ((b >> j) & 1)] + read
    const meter = pauli(s, read)
    const radius = Math.min(1, Math.hypot(f.cos, f.sin)),
      edits = [...meter.basis].filter((v, k) => original[k] !== v).length
    ranking.push({ meter, radius: radius < epsilon ? 0 : radius, weight: pop(a | b), edits })
  }
  return ranking.sort(
    (a, b) =>
      Math.round(b.radius * 1e12) - Math.round(a.radius * 1e12) ||
      a.weight - b.weight ||
      a.edits - b.edits,
  )
}
// One fresh ideal preparation per shot. Omit the duplicate 360° endpoint.
// All counts and seeds are retained. Pointwise Wilson intervals are not
// a confidence band for the complete scan or its extremum.
export function trial(p: Sweep, plan: SamplePlan) {
  if (
    !validSweep(p) ||
    !exact(plan, ['points', 'shots', 'seed']) ||
    !sampleSizes.includes(plan.points) ||
    !shotsList.includes(plan.shots) ||
    !integer(plan.seed, 0, 4294967295)
  )
    throw Error('请核对扫描点数、采样次数和种子。')
  const { points, shots, seed } = plan
  const rows = Array.from({ length: points }, (_, i) => {
    const deg = (360 * i) / points,
      subseed = (seed + Math.imul(i, 0x9e3779b9)) >>> 0
    const obs = readAt(p, deg)
    const counts = sampleFrequencies(obs.p, shots, subseed)
    const { value, positive } = estimate(obs, counts)!
    const interval = wilson(positive, shots).map((v) => (p.meter.kind === 'pauli' ? 2 * v - 1 : v))
    return { deg, seed: subseed, counts, positive, value, ideal: obs.value!, interval }
  })
  const average = (fn: (r: (typeof rows)[number]) => number) =>
    rows.reduce((a, r) => a + fn(r), 0) / points
  const fit = {
    constant: average((r) => r.value),
    cos: 2 * average((r) => r.value * Math.cos(r.deg * rad)),
    sin: 2 * average((r) => r.value * Math.sin(r.deg * rad)),
  }
  const rmse = Math.sqrt(average((r) => (r.value - r.ideal) ** 2))
  return { plan, rows, fit, rmse }
}
export type Trial = ReturnType<typeof trial>
export function sweepReport(spec: Sweep, deg: number, plan: SamplePlan | null) {
  const analysis = solution(spec)
  const selected = { deg, value: readAt(spec, deg).value!, score: previewAt(spec, deg) }
  const samples = plan === null ? null : trial(spec, plan)
  return {
    format: 'qits.sweep.1',
    input: 'all zero',
    order: 'rightmost bit is Q0',
    mode: 'local ideal',
    spec,
    analysis,
    selected,
    samples,
  }
}
export function sweepCsv(spec: Sweep, plan: SamplePlan) {
  const data = trial(spec, plan)
  const g = ordered(spec.source.notes)[spec.index]
  const columns = [
    'beat',
    'gate',
    'wire',
    'other',
    'basis',
    'measure',
    'angle_deg',
    'shots',
    'seed',
    'ideal',
    'observed',
    'lower95',
    'upper95',
    ...data.rows[0].counts.map((_, i) => 'count_' + word(i, spec.source.n)),
  ]
  return (
    [
      columns,
      ...data.rows.map((row) => [
        g.at + 1,
        g.op,
        g.q,
        g.to < 0 ? '' : g.to,
        spec.meter.basis,
        'm_' + spec.meter.read,
        row.deg,
        data.plan.shots,
        row.seed,
        row.ideal,
        row.value,
        ...row.interval,
        ...row.counts,
      ]),
    ]
      .map((x) => x.join(','))
      .join('\r\n') + '\r\n'
  )
}
