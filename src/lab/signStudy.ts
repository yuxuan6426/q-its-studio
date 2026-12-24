import archive from '../content/sign-study.json' with { type: 'json' }
import { exact, integer, labels, pct, wilson } from './engine.ts'
import { id } from './runs.ts'
import {
  signCircuits,
  signChecks,
  signControls,
  signDevices,
  signSchedule,
  type SignDevice,
} from '../composer/signExperiment.ts'
import { state, probabilities, distance } from '../composer/wave.ts'
import { parseRun, runReport } from '../composer/records.ts'

const iso = (x: string) =>
  typeof x === 'string' && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x
const bit = (k: string) => parseInt(k, 2)
const slug = (s: string) => s.replace('+', 'plus')
const fraction = (hits: number, total: number) => ({
  hits,
  total,
  value: hits / total,
  interval: wilson(hits, total),
})
export function unpackSign(data: typeof archive) {
  if (!exact(data, ['batches']) || !Array.isArray(data.batches) || data.batches.length !== 4)
    throw Error('翻转对照需要四个批次。')
  return Array.from(data.batches, (batch, j) => {
    if (
      !exact(batch, ['type', 'backend', 'path', 'calibration', 'shots', 'submitted', 'received', 'rows'])
    )
      throw Error('批次元数据不符。')
    const { submitted, received, path, shots, calibration, rows } = batch
    const kind = j < 2 ? 'primary' : 'diagnostic',
      backend = signDevices[j % 2]
    const plan = j < 2 ? signCircuits(backend) : signChecks(backend)
    if (
      batch.type !== kind ||
      batch.backend !== backend ||
      calibration !== 'disabled' ||
      shots !== 512 ||
      !Array.isArray(path) ||
      path.length !== 2 ||
      plan[0].path.some((q, i) => q !== path[i]) ||
      !iso(submitted) ||
      !iso(received) ||
      submitted >= received ||
      (j && data.batches[j - 1].received >= submitted) ||
      !Array.isArray(rows) ||
      rows.length !== plan.length
    )
      throw Error('设备、采样参数或时间顺序与实验设计不符。')
    return Array.from(rows, (raw, i) => {
      const { input, side, axis, qcis, score, program } = plan[i]
      if (
        !exact(raw, ['input', 'axis', 'side', 'qcis', 'counts']) ||
        input !== raw.input ||
        side !== raw.side ||
        axis !== raw.axis ||
        qcis !== raw.qcis ||
        !Array.isArray(raw.counts) ||
        raw.counts.length !== 4 ||
        ![...raw.counts].every((v) => integer(v, 0, shots)) ||
        raw.counts.reduce((a, b) => a + b, 0) !== shots
      )
        throw Error('线路、顺序或原始计数不符。')
      const counts = raw.counts,
        ideal = probabilities(state(score))
      // Physical indices and the final layout are in the same order. Any
      // future compiler change must explicitly account for a permutation.
      if (program.layout.join(',') !== '0,1' || path[0] >= path[1]) throw Error('实测位序与设计不符。')
      const equal = counts[0] + counts[3]
      const expected =
        input === '0+'
          ? null
          : bit(input) ^ ((side === 'A' || side === 'B' || side === 'linked') && input[1] === '1' ? 2 : 0)
      if (expected !== null && ideal[expected] < 1 - 1e-10) throw Error('真值表与理想预言不符。')
      if (
        expected === null &&
        Math.abs(ideal[0] + ideal[3] - (axis === 'XX' && side === 'B' ? 0 : 1)) > 1e-10
      )
        throw Error('预定判别规则有误。')
      const hits =
        expected === null ? (axis === 'XX' && side === 'B' ? shots - equal : equal) : counts[expected]
      const target =
        expected === null ? (axis === 'XX' && side === 'B' ? '异值' : '同值') : labels[expected]
      const name = [kind, backend, slug(input), axis, side].join('-')
      return {
        input,
        side,
        axis,
        qcis,
        counts,
        ideal,
        expected,
        equal,
        target,
        observed: fraction(hits, shots),
        program,
        score,
        submitted,
        received,
        backend,
        shots,
        path,
        sequence: i + 1,
        kind,
        name,
      }
    })
  }).flat()
}
export type SignRow = ReturnType<typeof unpackSign>[number]
export const signRows = unpackSign(archive)
export const signTotal = signRows.reduce((n, v) => n + v.shots, 0)
function combine(list: SignRow[]) {
  const hits = list.reduce((a, x) => a + x.observed.hits, 0),
    total = list.reduce((a, x) => a + x.shots, 0)
  return { hits, total, value: hits / total }
}
export function signPanel(backend: SignDevice) {
  const rows = signRows.filter((t) => t.backend === backend)
  const at = (input: string, axis: string, side: string) =>
    rows.find((t) => t.input === input && t.axis === axis && t.side === side)!
  const pairs = signSchedule.map(([input, axis]) => {
    const a = at(input, axis, 'A'),
      b = at(input, axis, 'B')
    return {
      a,
      b,
      input,
      axis,
      observed: combine([a, b]),
      empirical: distance(
        a.counts.map((x) => x / a.shots),
        b.counts.map((x) => x / b.shots),
      ),
      ideal: distance(a.ideal, b.ideal),
    }
  })
  const diagnostics = labels.map((input) => ({
    input,
    rows: signControls.map((side) => at(input, 'ZZ', side)),
  }))
  const groups = ['0', '1'].map((control) => ({
    control,
    values: signControls.map((side) =>
      combine(rows.filter((r) => r.input[1] === control && r.side === side)),
    ),
  }))
  return { backend, rows, pairs, diagnostics, groups, test: pairs[5].observed }
}
export const signPanels = signDevices.map(signPanel)
export function signReport() {
  const analysis = signPanels.map(({ backend, pairs, test, groups }) => ({
    backend,
    comparisons: pairs.map(({ input, axis, empirical, ideal }) => ({ input, axis, empirical, ideal })),
    test,
    groups,
  }))
  return {
    format: 'qits.sign.1',
    total: signTotal,
    order: 'Q1 Q0',
    data: archive,
    analysis,
    primaryDecision: { input: '0+', basis: 'XX', prior: [0.5, 0.5], guess: ['A', 'B', 'B', 'A'] },
    diagnosticColumns: signControls,
  }
}
export function signRecord(t: SignRow) {
  const result = runReport({
    id: id(),
    backend: t.backend,
    score: t.score,
    at: t.received,
    path: t.path,
    program: t.program,
    seed: null,
    noise: [0, 0],
    raw: t.counts,
    shots: t.shots,
  })
  parseRun(result)
  return result
}
export function signCsv() {
  return (
    [
      [
        'batch',
        'backend',
        'sequence',
        'q0',
        'q1',
        'input',
        'axis',
        'variant',
        '00',
        '01',
        '10',
        '11',
        'shots',
        'target',
        'hits',
        'observed',
        'submitted_utc',
        'received_utc',
      ],
      ...signRows.map((t) => [
        t.kind,
        t.backend,
        t.sequence,
        ...t.path,
        t.input,
        t.axis,
        t.side,
        ...t.counts,
        t.shots,
        t.target,
        t.observed.hits,
        t.observed.value,
        t.submitted,
        t.received,
      ]),
    ]
      .map((row) => row.join(','))
      .join('\r\n') + '\r\n'
  )
}
export function resultText(t: ReturnType<typeof combine>) {
  return t.hits + ' / ' + t.total + ' · ' + pct(t.value, 2)
}
