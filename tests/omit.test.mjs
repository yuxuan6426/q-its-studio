import test from 'node:test'
import assert from 'node:assert/strict'
import { plan } from '../src/composer/copilot.ts'
import { beat, score } from '../src/composer/score.ts'
import { standard, starter } from '../src/composer/targets.ts'
import { processOverlap } from '../src/composer/wave.ts'
import {
  cancelPairs,
  omissionReport,
  optimizePairs,
  without,
  pairTolerance,
} from '../src/composer/omit.ts'
import { omitIntent } from '../src/composer/omitIntent.ts'
import { replay } from '../tools/replay.mjs'

test('omissions preserve the clock, readout and original gates and sort by beat then wire', () => {
  const s = starter()
  s.notes.reverse()
  assert.deepEqual(cancelPairs(s), [[1, 3]])
  for (const i of [1, 3]) assert.equal(omissionReport(s, [i]).tv, 1)
  const both = omissionReport(s, [3, 1])
  assert.equal(both.verdict, 'equivalent')
  assert.equal(both.processOverlap, 1)
  assert.deepEqual(both.removed, [1, 3])
  assert.equal(both.modified.steps, 8)
  assert.deepEqual(
    both.modified.notes.map((t) => t.at),
    [0, 2, 5],
  )
  assert.equal(s.notes.length, 5)
  assert.deepEqual(both.original, s)
  assert.deepEqual(both.output[0], both.output[1])
  assert.equal(omissionReport(s, []).verdict, 'original')
})
test('the ideal output, zero-input state, and whole transform answer different questions', () => {
  const z = beat('Z', 0, 1)
  const h = beat('H', 0, 0)
  for (const [s, expected] of [
    [score(1, [h, z]), 'state'],
    [score(1, [h, z], ['X']), 'readout'],
    [score(1, [z]), 'process'],
    [score(1, [beat('RZ', 0, 1, -1, 360)]), 'equivalent'],
  ]) {
    const result = omissionReport(s, [s.notes.length - 1])
    assert.equal(result.verdict, expected)
    assert.ok(replay(structuredClone(result)).length)
  }
  const tiny = omissionReport(score(1, [beat('RY', 0, 0, -1, 0.0000005)], ['X']), [0])
  assert.ok(tiny.tv > 1e-9 && tiny.tv < 1e-8)
  assert.equal(tiny.verdict, 'small')
  assert.ok(tiny.normalizedResidual > pairTolerance)
})
test('a gate can cross a touching operation in one orientation but not in the other', () => {
  for (const w of [1, 0]) {
    const s = score(2, [beat('X', w, 0), beat('CX', 0, 1, 1), beat('X', w, 2)])
    assert.deepEqual(cancelPairs(s), w ? [[0, 2]] : [])
    const simplified = optimizePairs(s)
    assert.equal(simplified.score.notes.length, w ? 1 : 3)
    assert.equal(processOverlap(s, simplified.score), 1)
    const answer = plan({
      request: '保持变换，调优。',
      mode: 'tune',
      score: s,
      limits: standard,
      history: [],
    })
    assert.deepEqual(answer.score, simplified.score)
  }
  const rotated = score(1, [beat('X', 0, 0), beat('H', 0, 1), beat('Z', 0, 2)])
  assert.deepEqual(cancelPairs(rotated), [[0, 2]])
  assert.equal(optimizePairs(rotated).score.notes.length, 1)
})
test('shared and interleaved suggestions do not give permission to delete their union', () => {
  const s = score(
    1,
    ['RZ', 'RY', 'RX', 'RZ'].map((op, i) => beat(op, 0, i, -1, i === 2 ? -90 : 90)),
  )
  assert.deepEqual(cancelPairs(s), [
    [0, 2],
    [1, 3],
  ])
  assert.ok(omissionReport(s, [0, 1, 2, 3]).normalizedResidual > 0.99)
  const result = optimizePairs(s)
  assert.equal(result.score.notes.length, 2)
  assert.ok(result.overlap > 1 - 1e-14)
  assert.deepEqual(
    cancelPairs(
      score(
        1,
        [0, 1, 2].map((i) => beat('H', 0, i)),
      ),
    ),
    [
      [0, 1],
      [1, 2],
      [0, 2],
    ],
  )
  assert.deepEqual(
    cancelPairs(
      score(
        1,
        [0, 1].map((i) => beat('RZ', 0, i, -1, 360)),
      ),
    ),
    [],
  )
})
test('tiny residuals remain visible when squared overlap rounds to one', () => {
  const s = score(6, [
    ...Array.from({ length: 6 }, (_, q) => beat('H', q, 0)),
    beat('RZ', 0, 1, -1, 0.114858),
  ])
  const r = omissionReport(s, [6])
  assert.ok(Math.abs(r.normalizedResidual - 2 * Math.sin((0.114858 * Math.PI) / 720)) < 1e-14)
  const t = omissionReport(score(1, [beat('RY', 0, 0, -1, 1.2e-9)]), [0])
  assert.equal(t.verdict, 'small')
  assert.equal(t.processOverlap, 1)
  for (const patch of [
    { pairTolerance: 0 },
    { compareTolerance: t.compareTolerance + 1e-12 },
    { normalizedResidual: 1e-12 },
    { removed: [] },
    {
      output: [
        [0.5, 0.5],
        [1, 0],
      ],
    },
    { verdict: 'readout' },
  ]) {
    assert.throws(() => replay({ ...t, ...patch }))
  }
})
test('no dangling, repeated, out-of-range or nonintegral gate IDs', () => {
  for (const ids of [[1, 1], [-1], [5], [1.1], ['2'], [null], Array(3), {}, null])
    assert.throws(() => without(starter(), ids))
  const bad = score(2, [beat('CX', 1, 1)])
  assert.throws(() => without(bad, [0]))
  assert.throws(() => cancelPairs(bad))
})
test('omission questions open an experiment while commands stay with the assistant', () => {
  for (const [question, off] of [
    ['拿掉第 2 拍的 X 会怎样？', [1]],
    ['第4拍Q2的X能不能删？', [3]],
    ['这两个 X 能删吗', [1, 3]],
    ['第2拍和第4拍的X能一起删吗？', [1, 3]],
    ['关掉第6拍的CNOT，结果会变吗？', [4]],
    ['哪些门能互相抵消', []],
    ['这个 H 能删吗？', [0]],
    ['第 1 拍的 H 门删掉以后会怎么样？', [0]],
  ]) {
    assert.deepEqual(omitIntent(starter(), question), { off }, question)
  }
  for (const question of ['X 能删吗？', '这两个 H 能删吗？', '拿掉第 6 拍的 X 会怎样', '去掉第9拍会变吗'])
    assert.ok(omitIntent(starter(), question)?.issue)
  for (const question of [
    '删除第 2 拍 X',
    '把第二项改到 40%',
    '保持 X 门不变改测 Y',
    '加上一个 H 会怎样',
  ])
    assert.equal(omitIntent(starter(), question), null)
})
