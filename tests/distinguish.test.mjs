import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { axisName, beat, blank, score } from '../src/composer/score.ts'
import { state } from '../src/composer/wave.ts'
import { parseRun } from '../src/composer/records.ts'
import {
  comparisonReport,
  flipChoice,
  groupReadouts,
  inspectBasis,
  judge,
  rankReadouts,
  tryBasis,
} from '../src/composer/distinguish.ts'

const close = (x, y, tol = 1e-11) => assert.ok(Math.abs(x - y) < tol, `${x} differs from ${y}`)
const cat = (n) =>
  score(n, [beat('H', 0, 0), ...Array.from({ length: n - 1 }, (_, q) => beat('CX', q, q + 1, q + 1))])
const x = cat(1),
  y = score(1, [beat('H', 0, 0), beat('S', 0, 1)])

test('positive and negative GHZ differ in X parity for every width', () => {
  for (let n = 1; n <= 6; n++) {
    const a = cat(n),
      flip = flipChoice(a)
    assert.equal(flip.wire, 0)
    const v = rankReadouts(a, flip.b)
    assert.equal(v.options.length, 3 ** n)
    assert.equal(new Set(v.options.map((t) => t.basis)).size, 3 ** n)
    close(v.bound, 1)
    close(v.overlap, 0)
    close(v.options[0].tv, 1)
    close(inspectBasis(v, 'Z'.repeat(n)).accuracy, 0.5)
    assert.equal(v.options.filter((t) => t.tv === 1).length, 2 ** (n - 1))
    const exp = inspectBasis(v, 'X'.repeat(n))
    close(exp.accuracy, 1)
    for (const r of exp.rules) assert.equal(r.guess, r.word.split('1').length % 2 === 1 ? 'A' : 'B')
    for (const row of v.options) {
      assert.ok(row.tv >= 0 && row.tv <= 1)
      close(row.tv, !row.basis.includes('Z') && row.basis.split('Y').length % 2 === 1 ? 1 : 0)
    }
  }
})

test('a general one-copy measurement may outperform every product Pauli basis', () => {
  const v = rankReadouts(x, y)
  close(v.overlap, 0.5)
  close(v.bound, (1 + Math.SQRT1_2) / 2)
  close(v.options[0].tv, 0.5)
  close(inspectBasis(v, 'X').accuracy, 0.75)
  close(inspectBasis(v, 'Y').accuracy, 0.75)
  close(inspectBasis(v, 'Z').accuracy, 0.5)
  assert.deepEqual(
    inspectBasis(v, 'X').rules.map((r) => r.guess),
    ['A', 'B'],
  )
})

test('identical preparations keep their equal prior, regardless of original readout choices', () => {
  const a = cat(3),
    b = { ...a, axes: ['X', 'X', 'X'] }
  const v = rankReadouts(a, b)
  assert.equal(v.options[0].basis, axisName(a))
  close(v.bound, 0.5)
  assert.ok(v.options.every((t) => t.tv === 0))
  const exp = inspectBasis(v, 'XXX')
  const { judgement: j } = tryBasis(exp, 512, [7, 19])
  assert.equal(j.ties, 1024)
  assert.equal(j.hitA, 512)
  assert.equal(j.hitB, 0)
  close(j.accuracy, 0.5)
  // Two different operations can also have the same output from |0>.
  const hidden = rankReadouts(blank(1), score(1, [beat('Z', 0, 0)]))
  close(hidden.bound, 0.5)
})

test('two independent samples use a fixed ideal decision, and both reports replay from seed', () => {
  const plan = rankReadouts(x, y),
    exp = inspectBasis(plan, 'X')
  const out = judge(exp, [7, 3], [8, 2])
  assert.deepEqual(out, { hitA: 7, hitB: 2, shots: 10, correct: 9, total: 20, ties: 0, accuracy: 0.45 })
  const trial = tryBasis(exp, 512, [123, 987])
  const data = JSON.parse(JSON.stringify(comparisonReport(plan, exp, trial)))
  assert.equal(data.trial.hitA, 512)
  assert.deepEqual(parseRun(data.trial.a).raw, trial.a.raw)
  assert.deepEqual(parseRun(data.trial.b).raw, trial.b.raw)
  assert.deepEqual(judge(exp, trial.a.raw, trial.b.raw), trial.judgement)
  assert.equal(comparisonReport(plan, inspectBasis(plan, 'Y'), trial).trial, null)
})

test('nearly parallel states use the stable pure-state bound', () => {
  for (const deg of [1e-7, 0.01, 60, 120, 359.9999]) {
    const b = score(1, [beat('H', 0, 0), beat('RZ', 0, 1, -1, deg)])
    const v = rankReadouts(x, b)
    close(v.bound, (1 + Math.abs(Math.sin((deg * Math.PI) / 360))) / 2, 1e-14)
    for (const row of v.options) assert.ok(inspectBasis(v, row.basis).accuracy <= v.bound + 1e-13)
  }
})

test('incomplete or mismatched preparations, seeds, states and counts are not classified', () => {
  const v = rankReadouts(x, y),
    e = inspectBasis(v, 'Z')
  assert.equal(flipChoice(blank(2)), null)
  assert.equal(flipChoice(score(1, [beat('H', 0, 63)])), null)
  assert.throws(() => rankReadouts(x, blank(2)))
  assert.throws(() => rankReadouts(blank(2), score(2, [beat('CZ', 0, 0)])))
  assert.throws(() => inspectBasis(v, 'ZZ'))
  assert.throws(() => inspectBasis(v, 'I'))
  assert.throws(() => groupReadouts(x, 'X', new Float64Array(4)))
  assert.throws(() => groupReadouts(x, 'X', state(blank(2))))
  assert.throws(() => groupReadouts(x, 'X', new Float64Array([NaN, 0, 0, 0])))
  for (const seeds of [null, [], [12], [1, 1], [1, null], [1, 2, 3], -3, [3, -3], [3, 2 ** 32]])
    assert.throws(() => tryBasis(e, 512, seeds))
  for (const [a, b] of [
    [
      [1, 0],
      [2, 0],
    ],
    [[0], [0]],
    [
      [1, -1],
      [0, 0],
    ],
    [
      [0, 0],
      [0, 0],
    ],
    [
      [Number.MAX_SAFE_INTEGER, 0],
      [Number.MAX_SAFE_INTEGER, 0],
    ],
  ])
    assert.throws(() => judge(e, a, b))
})
