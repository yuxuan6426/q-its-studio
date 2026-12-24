import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beat, blank, score, validScore } from '../src/composer/score.ts'
import { state, fidelity } from '../src/composer/wave.ts'
import { inspectBasis, rankReadouts } from '../src/composer/distinguish.ts'
import { hiddenSign, feed, probeInputs, probeReport, inputThreshold } from '../src/composer/probes.ts'
import {
  unpackSign,
  signRows,
  signPanels,
  signRecord,
  signReport,
  signCsv,
} from '../src/lab/signStudy.ts'
import { parseRun } from '../src/composer/records.ts'
import { replay } from '../tools/replay.mjs'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' vs ' + b)
const proof = probeInputs(hiddenSign.a, hiddenSign.b)
test('truth table · an output phase invisible on every bit string becomes visible with one +', () => {
  const d = proof
  assert.equal(d.tests.length, 8)
  assert.equal(d.zero.distance, 0)
  assert.equal(d.binary.distance, 0)
  assert.equal(d.best.pattern, '0+')
  assert.equal(d.best.distance, 1)
  near(d.process, 0)
  const scan = d.inspect('0+')
  assert.deepEqual(scan.gates, [beat('H', 0, 0)])
  const actual = rankReadouts(...scan.prepared)
  near(actual.overlap, 0)
  assert.equal(scan.prediction.options[0].basis, 'XX')
  assert.equal(actual.options[0].basis, 'XX')
  for (const axis of ['XX', 'YY']) near(inspectBasis(actual, axis).accuracy, 1)
  near(inspectBasis(actual, 'ZZ').accuracy, 0.5)
  for (const input of ['00', '01', '10', '11']) {
    const v = d.inspect(input)
    near(v.prediction.overlap, 1)
    assert.ok(v.prediction.options.every((t) => t.tv === 0))
  }
})

test('one-hot superposition probes · complete coverage, coherent column sums and little-endian input gates', () => {
  for (let n = 1; n <= 6; n++) {
    const a = score(n, [beat('H', 0, 2), beat('RY', n - 1, 5, -1, 36)])
    const b = score(n, [beat('Z', 0, 1), ...a.notes])
    const d = probeInputs(a, b)
    assert.equal(d.tests.length, 2 ** n + n * 2 ** (n - 1))
    assert.equal(new Set(d.tests.map((t) => t.pattern)).size, d.tests.length)
    assert.equal(d.binary.distance, 0)
    assert.equal(d.best.pattern, '0'.repeat(n - 1) + '+')
    near(d.best.distance, 1)
    for (const t of d.tests) {
      const left = feed(a, t.pattern),
        right = feed(b, t.pattern)
      assert.ok(t.fits && validScore(left) && validScore(right))
      near(1 - t.distance * t.distance, fidelity(state(left, false), state(right, false)))
    }
    const global = probeInputs(a, score(n, [beat('RX', 0, 1, -1, 360), ...a.notes]))
    near(global.process, 1)
    assert.equal(global.best.distance, 0)
  }
  const micro = probeInputs(
    blank(2),
    score(2, [
      beat('RY', 0, 0, -1, 0.0000011458926719498413),
      beat('RZ', 1, 1, -1, 1.0249380625208506e-8),
    ]),
  )
  assert.ok(micro.zero.distance < inputThreshold && micro.best.distance >= inputThreshold)
})

test('input insertion · preserve occupied beats, compact only if needed, never truncate', () => {
  const late = score(2, [beat('Y', 0, 63)])
  assert.ok(validScore(feed(late, '1+')))
  const full = score(
    2,
    Array.from({ length: 64 }, (_, i) => beat('Y', 0, i)),
  )
  assert.equal(feed(full, '1+'), null)
  assert.equal(feed(full, '00'), full)
  const d = probeInputs(full, score(2, [beat('Z', 0, 0)]))
  assert.equal(d.available.pattern, '00')
  assert.equal(d.inspect('1+').prepared[0], null)
  assert.equal(replay(probeReport(d, d.inspect('00'))).length, 2)
  assert.throws(() => probeInputs(full, blank(1)))
  for (const bad of ['++', '++0', '-0', 'i1', '0', null, {}]) {
    assert.throws(() => feed(late, bad))
    assert.throws(() => proof.inspect(bad))
  }
})
test('portable input evidence · reject changed selection, ordering, basis, table, or fabricated gate', () => {
  const record = probeReport(proof, proof.inspect('0+'))
  assert.match(replay(record)[0], /0\+/)
  for (const fn of [
    (r) => (r.selected = '00'),
    (r) => (r.order = 'Q0 Q1'),
    (r) => (r.maximum = '11'),
    (r) => (r.readouts[0].basis = 'ZZ'),
    (r) => r.tests.pop(),
    (r) => (r.original[0].notes[0].op = 'CZ'),
    (r) => (r.prepared[0].notes[0].op = 'X'),
    (r) => (r.prefix[0].q = 1),
  ]) {
    const copy = structuredClone(record)
    fn(copy)
    assert.throws(() => replay(copy))
  }
})

test('controlled-flip archive · keep primary and subsequent diagnostic separate and apply the fixed XX rule', () => {
  assert.equal(signRows.length, 48)
  assert.equal(new Set(signRows.map((t) => t.name)).size, 48)
  assert.deepEqual(
    signPanels.map((t) => t.test.hits),
    [1024, 464],
  )
  const hw = signPanels[1]
  assert.equal(hw.pairs[5].a.observed.hits, 173)
  assert.equal(hw.pairs[5].b.observed.hits, 291)
  assert.deepEqual(
    hw.groups.map((g) => g.values.map((v) => v.hits)),
    [
      [974, 982, 77],
      [928, 938, 780],
    ],
  )
  for (const t of signRows) assert.deepEqual(parseRun(signRecord(t)).raw, t.counts)
  for (const device of signPanels)
    for (const group of device.diagnostics) {
      const [, round, linked] = group.rows
      assert.deepEqual(
        linked.qcis.split('\n').filter((s) => !s.startsWith('CZ ')),
        round.qcis.split('\n'),
      )
    }
  assert.equal(signCsv().trim().split('\n').length, 49)
  assert.match(replay(signReport()).join(' '), /464 \/ 1024/)
  const stale = structuredClone(signReport())
  stale.primaryDecision.guess[0] = 'B'
  assert.throws(() => replay(stale))
  stale.analysis[1].test.hits++
  assert.throws(() => replay(stale))
})

test('sign records · validate batch order, exact QCIS, wires, raw words and timestamps', () => {
  const data = JSON.parse(readFileSync(new URL('../src/content/sign-study.json', import.meta.url)))
  for (const fn of [
    (b) => b.reverse(),
    (b) => b[2].rows.reverse(),
    (b) => (b[1].rows[0].qcis += ' bad'),
    (b) => b[3].path.reverse(),
    (b) => (b[2].calibration = 'enabled'),
    (b) => (b[1].submitted = b[0].received),
    (b) => (b[2].shots = 0),
    (b) => b[1].rows[4].counts[0]++,
    (b) => (b[0].rows[0].side = 'B'),
    (b) => (b[0].rows[0].input = '0+'),
    (b) => (b[1].rows[0].metadata = {}),
  ]) {
    const copy = structuredClone(data)
    fn(copy.batches)
    assert.throws(() => unpackSign(copy))
  }
})
