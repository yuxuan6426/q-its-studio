import archive from '../content/phase-study.json' with { type: 'json' }
import {
  phaseAxes,
  phaseBackends,
  phasePlan,
  phasePrograms,
  probePrograms,
  type StudyAxis,
} from '../composer/phaseStudy.ts'
import { inspectBasis, judge } from '../composer/distinguish.ts'
import { asLogical, validRecord } from '../composer/records.ts'
import { exact, integer, wilson } from './engine.ts'
import { id } from './runs.ts'

const groupNames = ['全振幅', '真机首轮', '原路径复测', '换路径', '补充路径'] as const
function iso(s: unknown) {
  if (
    typeof s !== 'string' ||
    !s.endsWith('Z') ||
    ![20, 24].includes(s.length) ||
    !Number.isFinite(Date.parse(s))
  )
    return false
  return new Date(s).toISOString() === (s.length === 20 ? s.slice(0, -1) + '.000Z' : s)
}
export function readStudy(source: typeof archive) {
  if (!exact(source, ['batches']) || !Array.isArray(source.batches) || source.batches.length !== 5)
    throw Error('三轨判别的批次数不符。')
  return Array.from(source.batches).map(
    ({ path, shots, backend, submitted, received, checked, calibration, status, rows }, index) => {
      const plans =
        index === 0
          ? phasePrograms(phaseBackends[0])
          : index === 1
            ? phasePrograms(phaseBackends[1])
            : probePrograms(index === 2 ? 0 : index === 3 ? 1 : 2)
      const example = plans[0]
      const prev = source.batches[index - 1]
      if (
        !exact(source.batches[index], [
          'backend',
          'path',
          'shots',
          'submitted',
          'received',
          'checked',
          'calibration',
          'status',
          'rows',
        ]) ||
        backend !== example.backend ||
        calibration !== 'disabled' ||
        shots !== example.shots ||
        !Array.isArray(path) ||
        path.length !== example.path.length ||
        example.path.some((q, j) => path[j] !== q) ||
        !Array.isArray(rows) ||
        rows.length !== plans.length ||
        status !== (index < 3 ? 'completed' : 'failed') ||
        !iso(submitted) ||
        !iso(checked) ||
        Date.parse(checked) < Date.parse(submitted) ||
        (index > 0 && Date.parse(prev.received ?? prev.checked) >= Date.parse(submitted)) ||
        (index >= 3
          ? received !== null
          : !received ||
            !iso(received) ||
            Date.parse(received) < Date.parse(submitted) ||
            Date.parse(checked) < Date.parse(received))
      )
        throw Error('判别批次参数与采集顺序不符。')
      const records = [...rows].map((row, k) => {
        const { qcis, axis, branch, score, program, backend } = plans[k]
        if (
          !exact(row, ['qcis', 'axis', 'branch', 'raw']) ||
          row.qcis !== qcis ||
          row.axis !== axis ||
          row.branch !== branch
        )
          throw Error('判别归档与预先选定的线路不符。')
        if (received === null) {
          if (row.raw !== null) throw Error('缺失的读数不能作为零计数使用。')
          return { qcis, axis, branch, score, record: null }
        }
        const record: unknown = {
          id: id(),
          score,
          program,
          backend,
          shots,
          path,
          at: received,
          noise: [0, 0],
          seed: null,
          raw: row.raw,
        }
        if (!validRecord(record, true)) throw Error('判别样本的物理计数、位序或编译不匹配。')
        return { qcis, axis, branch, score, record }
      })
      return {
        index,
        name: groupNames[index],
        backend: example.backend,
        path,
        shots,
        submitted,
        checked,
        received,
        status,
        records,
      }
    },
  )
}
export const phaseStudy = readStudy(archive)
export const phaseTotal = phaseStudy
  .flatMap((b) => b.records.flatMap((x) => (x.record ? [x.record] : [])))
  .reduce((s, r) => s + r.shots, 0)
export type Selection = 'A' | 'B'
export function referenceRule(axis: StudyAxis) {
  return inspectBasis(phasePlan, axis)
    .rules.map((r) => r.guess)
    .join('')
}
export const evenRule = 'ABBABAAB'
export function theory(axis: StudyAxis, rule: string) {
  if (!phaseAxes.includes(axis) || typeof rule !== 'string' || !/^[AB]{8}$/.test(rule))
    throw Error('请选择 ZZZ 或 YXX，并为八个读数标记 A 或 B。')
  const exp = inspectBasis(phasePlan, axis)
  const rules = exp.rules.map((r, i) => ({ ...r, guess: rule[i] as Selection }))
  const a = rules.reduce((p, x) => p + (x.guess === 'A' ? x.pa : 0), 0)
  const b = rules.reduce((p, x) => p + (x.guess === 'B' ? x.pb : 0), 0)
  return { exp: { ...exp, rules }, a, b, expected: (a + b) / 2, original: rule === referenceRule(axis) }
}
export function matched(index: number, axis: StudyAxis) {
  if (!integer(index, 0, phaseStudy.length - 1) || !phaseAxes.includes(axis))
    throw Error('该批次没有指定读出。')
  const group = phaseStudy[index]
  const get = (branch: Selection) =>
    group.records.find((t) => t.axis === axis && t.branch === branch)!.record
  const a = get('A'),
    b = get('B')
  return a && b ? { a, b } : null
}
export function decision(index: number, axis: StudyAxis, rule = referenceRule(axis)) {
  const expected = theory(axis, rule)
  const batch = matched(index, axis)
  if (!batch) return null
  const a = asLogical(batch.a),
    b = asLogical(batch.b),
    obs = judge(expected.exp, a, b)
  return { a, b, obs, intervalA: wilson(obs.hitA, obs.shots), intervalB: wilson(obs.hitB, obs.shots) }
}
export function controlsFor(index: number) {
  const group = phaseStudy[index]
  return group.records
    .filter((r) => r.branch !== 'A' && r.branch !== 'B')
    .map((x) => {
      const word = x.branch.slice(-3),
        correct = x.record ? asLogical(x.record)[parseInt(word, 2)] : null
      return {
        word,
        branch: x.branch,
        record: x.record,
        correct,
        rate: correct === null ? null : correct / group.shots,
        linked: x.branch.startsWith('linked'),
      }
    })
}
export function decisionReport(axis: StudyAxis, rule: string) {
  const { exp, expected, original } = theory(axis, rule)
  return {
    format: 'qits.decision.1',
    axis,
    rule,
    original,
    expected,
    reference: referenceRule(axis),
    referenceRate: exp.accuracy,
    raw: structuredClone(archive.batches),
    estimates: phaseStudy.map(({ index }) => ({
      index,
      score: decision(index, axis, rule),
      reference: decision(index, axis),
      controls: controlsFor(index).map(({ word, linked, correct }) => ({ word, linked, correct })),
    })),
  }
}
