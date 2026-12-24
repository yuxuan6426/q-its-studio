import assert from 'node:assert/strict'
import { test } from 'node:test'
import raw from '../src/content/phase-study.json' with { type: 'json' }
import { phaseAxes, phasePlan, probePrograms } from '../src/composer/phaseStudy.ts'
import { parseRun, runReport } from '../src/composer/records.ts'
import {
  controlsFor,
  decision,
  decisionReport,
  evenRule,
  matched,
  phaseStudy,
  phaseTotal,
  readStudy,
  referenceRule,
  theory,
} from '../src/lab/phaseEvidence.ts'
import { replay } from '../tools/replay.mjs'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' vs ' + b)
const chance = (axis, i) => {
  if (axis === 'ZZZ') return i === 1 ? 0.7 : i === 6 ? 0.3 : 0
  const even = [0, 3, 5, 6].includes(i)
  return (1 + (even ? 1 : -1) * Math.sqrt(0.84)) / 8
}
test('study · analytic parity readout and balanced, constant Z rule', () => {
  assert.equal(phasePlan.options.length, 27)
  assert.equal(referenceRule('ZZZ'), 'AAAAAAAA')
  assert.equal(referenceRule('YXX'), evenRule)
  assert.equal(evenRule, 'ABBABAAB')
  close(phasePlan.bound, (1 + Math.sqrt(0.84)) / 2)
  for (const axis of phaseAxes) {
    const { exp, expected } = theory(axis, referenceRule(axis))
    for (const { index: i, pa, pb } of exp.rules) {
      close(pa, chance(axis, i))
      close(pb, chance(axis, axis === 'ZZZ' ? i : i ^ 1))
    }
    close(expected, axis === 'ZZZ' ? 0.5 : phasePlan.bound)
  }
  assert.equal(phaseTotal, 12288)
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) => decision(i, 'YXX')?.obs.correct ?? null),
    [1961, 1074, 566, null, null],
  )
  assert.deepEqual(
    controlsFor(2).map((x) => x.correct),
    [112, 16, 124, 350],
  )
  for (const i of [3, 4])
    assert.equal(
      controlsFor(i).every((x) => x.correct === null && x.rate === null),
      true,
    )
})

test('study · independently tally each of 256 rules against each measured basis and batch', () => {
  for (const axis of phaseAxes) {
    for (let mask = 0; mask < 256; mask++) {
      const rule = Array.from({ length: 8 }, (_, i) => ((mask >> i) & 1 ? 'A' : 'B')).join('')
      let theoryA = 0,
        theoryB = 0
      for (let i = 0; i < 8; i++) {
        if (rule[i] === 'A') theoryA += chance(axis, i)
        else theoryB += chance(axis, axis === 'ZZZ' ? i : i ^ 1)
      }
      const predictive = theory(axis, rule)
      close(predictive.a, theoryA)
      close(predictive.b, theoryB)
      close(predictive.expected, (theoryA + theoryB) / 2)
      for (const [idx, batch] of raw.batches.entries()) {
        const replayed = decision(idx, axis, rule)
        if (batch.status === 'failed') {
          assert.equal(replayed, null)
          continue
        }
        const totals = ['A', 'B'].map((branch) => {
          const values = batch.rows.find((row) => row.branch === branch && row.axis === axis).raw
          return values.reduce((n, v, i) => n + (branch === rule[i] ? v : 0), 0)
        })
        const { obs, intervalA, intervalB } = replayed
        const [a, b] = totals
        assert.deepEqual(
          [obs.hitA, obs.hitB, obs.shots, obs.correct, obs.total, obs.ties],
          [a, b, batch.shots, a + b, 2 * batch.shots, axis === 'ZZZ' ? 2 * batch.shots : 0],
        )
        close(obs.accuracy, (a + b) / (2 * batch.shots))
        for (const [i, [l, h]] of [intervalA, intervalB].entries()) {
          const p = totals[i] / batch.shots
          assert.ok(l >= 0 && h <= 1 && l <= p + 1e-12 && p <= h + 1e-12 && l < h)
        }
      }
    }
  }
})

test('study · missing batches retain QCIS, unsorted paths and null results', () => {
  let valid = 0,
    fail = 0
  for (const [i, batch] of phaseStudy.entries()) {
    for (const row of batch.records) {
      if (row.record) {
        const result = runReport(row.record)
        assert.equal(result.qcis, row.qcis)
        assert.deepEqual(parseRun(result).raw, row.record.raw)
        valid++
      } else {
        assert.equal(matched(i, row.axis), null)
        assert.equal(batch.status, 'failed')
        assert.equal(batch.received, null)
        fail++
      }
    }
  }
  assert.deepEqual([valid, fail], [16, 16])
  for (const item of probePrograms(2)) {
    assert.deepEqual(item.path, [56, 62, 57])
    assert.deepEqual(
      item.qcis.split('\n').filter((x) => x.startsWith('M ')),
      ['M Q56', 'M Q57', 'M Q62'],
    )
  }
  for (const alter of [
    (g) => delete g[4],
    (g) => delete g[4].rows[0],
    (g) => delete g[0].rows[0].raw[0],
    (g) => g.pop(),
    (g) => (g[1].shots = 512),
    (g) => g[1].path.reverse(),
    (g) => (g[0].calibration = 'enabled'),
    (g) => (g[0].rows[0].qcis += ' '),
    (g) => g[2].rows[0].raw[2]++,
    (g) => g[2].rows.reverse(),
    (g) => (g[3].rows[4].raw = Array(8).fill(0)),
    (g) => (g[4].received = g[4].submitted),
    (g) => (g[4].path = ['56,62,57']),
    (g) => (g[3].path[0] = '8'),
    (g) => (g[3].checked = g[4].submitted),
    (g) => (g[4].checked = '2099'),
    (g) => (g[3].rows[2].unexpected = 1),
    (g) => (g[2].status = 'failed'),
    (g) => (g[1].checked = g[0].submitted),
  ]) {
    const v = structuredClone(raw)
    alter(v.batches)
    assert.throws(() => readStudy(v))
  }
})
test('study · reports isolate the archive, pin both scores, reject malformed rules and altered counts', () => {
  for (const axis of phaseAxes) {
    for (const rule of [referenceRule(axis), 'BAABABBA', 'AAAAAAAA']) {
      const report = decisionReport(axis, rule)
      assert.ok(replay(report).length)
      const ref = structuredClone(report)
      report.raw[0].rows[0].raw[0]++
      assert.throws(() => replay(report))
      assert.deepEqual(decisionReport(axis, rule), ref)
      ref.estimates[2].reference.obs.correct++
      assert.throws(() => replay(ref))
    }
  }
  for (const bad of [null, 1, '', 'AAAA', 'AAAAAAAX', 'AAAABBBBA', 'aaaabbbb'])
    assert.throws(() => theory('YXX', bad))
  assert.throws(() => decision(-1, 'YXX'))
  assert.throws(() => decision(0, 'XXX'))
})
