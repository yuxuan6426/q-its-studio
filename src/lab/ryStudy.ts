import patterns from '../content/ry-study.json' with { type: 'json' }
import { beat, score } from '../composer/score.ts'
import { bare, compileDirect, nativeCode, verify } from '../composer/compiler.ts'
import { runReport } from '../composer/records.ts'
import { probabilities, state } from '../composer/wave.ts'
import { valueAt, type Harmonic } from '../composer/sweep.ts'
import { exact, integer, wilson } from './engine.ts'
import { id } from './runs.ts'

export type RyAxis = 'X' | 'Z'
type Device = 'tianyan176' | 'tianyan_sw'
export const order = [0, 210, 120, 330, 240, 90, 300, 150, 60, 270, 180, 30]
export const candidates = [120, 240]
export const objective = 0.75
const rad = Math.PI / 180
export const prepareRy = (deg: number, axis: RyAxis) => score(1, [beat('RY', 0, 0, -1, deg)], [axis])
export const prediction = (deg: number, axis: RyAxis) =>
  (1 - (axis === 'Z' ? Math.cos(deg * rad) : Math.sin(deg * rad))) / 2
const iso = (s: string) =>
  typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s
function batch(
  raw: (typeof patterns.batches)[number],
  backend: Device,
  axis: RyAxis,
  prior: string,
  plan?: number[],
) {
  const wire = backend === 'tianyan176' ? 20 : 0
  const angles = plan ?? order
  const keys = [
    'backend',
    'stage',
    'basis',
    'wire',
    'shots',
    'submitted',
    'received',
    'calibration',
    'rows',
  ]
  if (
    !exact(raw, keys) ||
    raw.backend !== backend ||
    raw.wire !== wire ||
    raw.stage !== (plan ? 'verify' : 'scan') ||
    raw.basis !== axis ||
    raw.shots !== (plan ? 1024 : 512) ||
    raw.calibration !== 'disabled' ||
    !iso(raw.submitted) ||
    !iso(raw.received) ||
    raw.submitted <= prior ||
    raw.received < raw.submitted ||
    !Array.isArray(raw.rows) ||
    raw.rows.length !== angles.length
  )
    throw Error('单轨扫描的批次与预定方案不符。')
  const { submitted, received, shots } = raw
  const rows = Array.from(raw.rows, (t, j) => {
    const deg = angles[j]
    if (
      !exact(t, ['deg', 'qcis', 'counts']) ||
      t.deg !== deg ||
      !Array.isArray(t.counts) ||
      t.counts.length !== 2 ||
      !integer(t.counts[0], 0, shots) ||
      !integer(t.counts[1], 0, shots) ||
      t.counts[0] + t.counts[1] !== shots
    )
      throw Error('单轨扫描的角度或计数不符。')
    const s = prepareRy(deg, axis),
      program = bare(verify(s, compileDirect(s))),
      path = [wire]
    const qcis = nativeCode(program, path)
    const ideal = probabilities(state(s))[1]
    if (qcis !== t.qcis || Math.abs(ideal - prediction(deg, axis)) > 1e-11)
      throw Error('单轨原生线路或理想值无法复现。')
    const value = t.counts[1] / shots
    return {
      axis,
      deg,
      qcis,
      counts: t.counts,
      positive: t.counts[1],
      shots,
      ideal,
      value,
      interval: wilson(t.counts[1], shots),
      sequence: j + 1,
      submitted,
      received,
      wire,
      backend,
      score: s,
      program,
      validation: !!plan,
    }
  }).sort((a, b) => a.deg - b.deg)
  const rmse = Math.sqrt(rows.reduce((sum, t) => sum + (t.value - t.ideal) ** 2, 0) / rows.length)
  const at = (deg: number) => {
    const row = rows.find((t) => t.deg === deg)
    if (!row) throw Error('这个角度没有实测。')
    return row
  }
  return { rows, at, rmse, wire, axis, backend, submitted, received, shots }
}
type Series = ReturnType<typeof batch>
export type RyPoint = Series['rows'][number]

// Equal-weight least squares on the 30° grid with 120° and 240° held
// out. The normal matrix for columns (1, cos, sin) on these ten rows
// is [[10,1,0],[1,5.5,0],[0,0,4.5]]. Its upper block has determinant 54.
export function calibrate(train: Array<{ deg: number; value: number }>) {
  const all = order.filter((t) => !candidates.includes(t))
  if (
    train.length !== all.length ||
    all.some((t) => !train.some((row) => row.deg === t)) ||
    train.some((t) => !Number.isFinite(t.value) || t.value < 0 || t.value > 1)
  )
    throw Error('拟合只用预先选定的十个角度。')
  const ordered = [...train].sort((a, b) => a.deg - b.deg)
  const sum = (fn: (deg: number) => number) => ordered.reduce((a, t) => a + t.value * fn(t.deg * rad), 0)
  const k = sum(() => 1),
    x = sum(Math.cos),
    y = sum(Math.sin)
  const f: Harmonic = { constant: (5.5 * k - x) / 54, cos: (10 * x - k) / 54, sin: y / 4.5 }
  const radius = Math.hypot(f.cos, f.sin),
    low = f.constant - radius,
    high = f.constant + radius
  const result = {
    f,
    low,
    high,
    residual: Math.sqrt(
      ordered.reduce((a, t) => a + (valueAt(f, t.deg) - t.value) ** 2, 0) / train.length,
    ),
  }
  if (!(low < objective - 1e-12 && high > objective + 1e-12)) return { ...result, plan: [] }
  const phase = Math.atan2(f.sin, f.cos),
    offset = Math.acos((objective - f.constant) / radius)
  const [left, right] = [phase + offset, phase - offset]
    .map((d) => (Math.round(((d / rad + 360) % 360) * 10 + 1e-10) % 3600) / 10)
    .sort((a, b) => a - b)
  const plan = [120, right, left, 240]
  return { ...result, plan: left < 180 && right > 180 && new Set(plan).size === 4 ? plan : [] }
}

function classify(b: Series) {
  const [a, c] = candidates.map(b.at)
  const x = b.axis === 'X'
  const hitA = x ? a.counts[0] : b.shots,
    hitB = x ? c.counts[1] : 0
  const correct = hitA + hitB,
    total = 2 * b.shots
  return {
    axis: b.axis,
    backend: b.backend,
    ideal: x ? (1 + Math.sqrt(3) / 2) / 2 : 0.5,
    hitA,
    hitB,
    correct,
    total,
    accuracy: correct / total,
  }
}
function error(t: RyPoint) {
  return Math.abs(t.value - objective)
}
export function readRy(raw: typeof patterns) {
  if (
    !exact(raw, ['batches', 'settled']) ||
    !Array.isArray(raw.batches) ||
    raw.batches.length !== 5 ||
    !iso(raw.settled)
  )
    throw Error('单轨扫描归档不完整。')
  const simZ = batch(raw.batches[0], 'tianyan_sw', 'Z', '')
  const simX = batch(raw.batches[1], 'tianyan_sw', 'X', simZ.received)
  const deviceZ = batch(raw.batches[2], 'tianyan176', 'Z', simX.submitted)
  const deviceX = batch(raw.batches[3], 'tianyan176', 'X', deviceZ.received)
  const training = deviceZ.rows.filter((t) => !candidates.includes(t.deg))
  const fit = calibrate(training)
  if (!fit.plan.length) throw Error('这份训练数据不满足复测条件。')
  const check = batch(raw.batches[4], 'tianyan176', 'Z', deviceX.received, fit.plan)
  if (
    check.received > raw.settled ||
    [simZ, simX, deviceZ, deviceX].some((batch) => batch.received >= check.submitted)
  )
    throw Error('单轨扫描与检验批次时间不符。')
  const paired = candidates.map((d, i) => ({ base: check.at(d), adjusted: check.at(fit.plan[2 - i]) }))
  const mae = (k: 'base' | 'adjusted') => paired.reduce((a, t) => a + error(t[k]), 0) / paired.length
  const base = mae('base'),
    adjusted = mae('adjusted')
  const series = [simZ, simX, deviceZ, deviceX]
  const points = [...series, check].flatMap((b) => b.rows)
  return {
    points,
    simZ,
    simX,
    deviceZ,
    deviceX,
    check,
    paired,
    base,
    adjusted,
    fit,
    training,
    total: points.reduce((n, t) => n + t.shots, 0),
    classifications: series.map(classify),
    rmse: series.map((b) => b.rmse),
  }
}
export const ry = readRy(patterns)
export function ryReport() {
  const { training, fit, rmse, classifications, base, adjusted, total } = ry
  return {
    format: 'qits.ry.1',
    target: objective,
    input: 'zero',
    data: patterns,
    total,
    rmse,
    training: training.map((t) => t.deg),
    fit,
    prior: [0.5, 0.5],
    rule: { Z: ['A', 'A'], X: ['A', 'B'] },
    classifications,
    validation: { metric: 'mean absolute error', base, adjusted },
  }
}
export function ryRecord(t: RyPoint) {
  return runReport({
    backend: t.backend,
    score: t.score,
    id: id(),
    program: t.program,
    path: [t.wire],
    shots: t.shots,
    raw: t.counts,
    seed: null,
    noise: [0, 0],
    at: t.received,
  })
}
export function ryCsv() {
  return (
    [
      [
        'stage',
        'backend',
        'physical_wire',
        'axis',
        'sequence',
        'degrees',
        'count_0',
        'count_1',
        'shots',
        'ideal_1',
        'observed_1',
        'lower95',
        'upper95',
        'submitted_utc',
        'received_utc',
        'batch_stage',
      ],
      ...ry.points.map((t) => [
        t.validation
          ? 'verify'
          : t.backend === 'tianyan176' && t.axis === 'Z'
            ? candidates.includes(t.deg)
              ? 'held_out'
              : 'train'
            : 'scan',
        t.backend,
        t.wire,
        t.axis,
        t.sequence,
        t.deg,
        ...t.counts,
        t.shots,
        t.ideal,
        t.value,
        ...t.interval,
        t.submitted,
        t.received,
        t.validation ? 'verify' : 'scan',
      ]),
    ]
      .map((v) => v.join(','))
      .join('\r\n') + '\r\n'
  )
}
