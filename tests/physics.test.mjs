import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gapTail, observedGap } from '../src/domain/physics.ts'
import { createHash } from 'node:crypto'
test('exact two-batch model retains rare outcomes beyond the visible 24 bins', () => {
  assert.equal(observedGap, 9)
  assert.equal(percent(gapTail(9)), '28.8%')
  assert.equal(gapTail(0), 1)
  assert.ok(Math.abs(gapTail(128) * 2 ** 255 - 1) < 1e-12)
  for (let d = 1; d <= 128; d++) assert.ok(gapTail(d) < gapTail(d - 1))
  for (const d of [-1, 129, 2.3, NaN]) assert.throws(() => gapTail(d), RangeError)
})
import {
  candidates,
  control,
  datasetHash,
  distribution,
  faultPredictions,
  hardwareStats,
  matchRate,
  pair,
  percent,
  reverse,
  runs,
  total,
  wilson,
} from '../src/domain/physics.ts'

test('10 whitelisted archives, immutable, all cells including missing outcomes', () => {
  const expected = [
    [0, 128, 0, 0],
    [62, 0, 0, 66],
    [0, 128, 0, 0],
    [71, 0, 0, 57],
    [0, 128, 0, 0],
    [66, 0, 0, 62],
    [5, 123, 0, 0],
    [63, 0, 2, 63],
    [13, 114, 0, 1],
    [48, 66, 8, 6],
  ]
  const bytes = readFileSync('src/content/runs.json')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), datasetHash)
  assert.deepEqual(
    runs.map((r) => r.counts),
    expected,
  )
  for (const run of runs) {
    assert.deepEqual(
      Object.keys(run).sort(),
      [
        'backend',
        'basis',
        'counts',
        'end',
        'id',
        'kind',
        'mitigation',
        'noise',
        'program',
        'qcis',
        'shots',
        'start',
      ].sort(),
    )
    assert.equal(total(run.counts), 128)
    assert.equal(run.basis, 'ZZ')
    assert.equal(run.mitigation, false)
    assert.ok(Object.isFrozen(run) && Object.isFrozen(run.counts))
    assert.equal(run.kind === 'noisy', run.noise !== null)
    assert.match(run.qcis, /^(?:(?:Y2P|Y2M|H|X|CX|CZ|M) Q\d(?: Q\d)?\n?)+$/)
  }
  assert.deepEqual(
    runs.filter((r) => r.kind === 'hardware'),
    [control, pair],
  )
  assert.throws(() => {
    pair.counts[0] = 999
  }, TypeError)
})
test('analytical endpoints and 45 degrees retain the sign of interference', () => {
  const rateAt = (theta) => candidates.map((k) => matchRate(distribution(k, theta)))
  assert.deepEqual(rateAt(0), [1, 1, 1])
  assert.deepEqual(rateAt(45), [0.5, 1, 0.75])
  assert.deepEqual(rateAt(90), [0, 1, 0.5])
  assert.deepEqual(distribution('C', 90), [0.25, 0.25, 0.25, 0.25])
  for (let x = 0; x <= 900; x++) {
    const theta = x / 10
    for (const k of candidates) {
      const p = distribution(k, theta)
      assert.ok(p.every((v) => v >= 0 && v <= 1))
      assert.ok(Math.abs(total(p) - 1) < 1e-12)
      assert.deepEqual(p, reverse(p))
    }
  }
  for (const t of [-1, 91, NaN, Infinity, '90']) assert.throws(() => distribution('A', t), RangeError)
  assert.throws(() => distribution('a', 90), RangeError)
})
test('historical 176 batch statistics survive swapping labels', () => {
  const observed = hardwareStats()
  assert.equal(observed.same, 54)
  assert.equal(percent(observed.rate), '42.19%')
  assert.deepEqual(
    observed.interval.map((x) => percent(x)),
    ['33.98%', '50.85%'],
  )
  assert.deepEqual(observed.margins, { left: 14, right: 72 })
  assert.deepEqual([observed.tvTarget, observed.tvOmit, observed.tvReset], [0.578125, 0.125, 0.125])
  for (const r of runs) {
    assert.deepEqual(reverse(reverse(r.counts)), r.counts)
    assert.equal(matchRate(reverse(r.counts)), matchRate(r.counts))
  }
  assert.equal(wilson(0, 128)[0], 0)
  assert.equal(wilson(128, 128)[1], 1)
  for (const args of [
    [0, 0],
    [1, 0],
    [12, 3],
    [-1, 3],
    [0.5, 3],
    [1, 2, NaN],
  ])
    assert.throws(() => wilson(...args), RangeError)
})
test('two simplified mechanisms are indistinguishable on ZZ and XX parity, not Q1 on X', () => {
  const zz = faultPredictions('Z', 'Z'),
    zx = faultPredictions('Z', 'X'),
    xx = faultPredictions('X', 'X')
  assert.deepEqual(zz.omit, zz.reset)
  assert.equal(matchRate(xx.omit), matchRate(xx.reset))
  assert.equal(matchRate(xx.reset), 0.5)
  for (const p of [zx, xx]) {
    assert.equal(p.omit[0] + p.omit[2], 1)
    assert.equal(p.reset[0] + p.reset[2], 0.5)
  }
})
