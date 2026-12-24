import assert from 'node:assert/strict'
import test from 'node:test'
import { start, close } from '../server/app.mjs'
import { compiler, compilerSettings } from '../server/compiler.mjs'
import {
  checkShape,
  isSketch,
  readSketch,
  selectPreparation,
  shapeOf,
  sketchOptions,
  sketchText,
  weightsOf,
} from '../src/composer/distribution.ts'
import { beat, blank, score, validScore, word } from '../src/composer/score.ts'
import { goal, prepare, standard } from '../src/composer/targets.ts'
import { bare, compileDirect, verify } from '../src/composer/compiler.ts'
import { localRun, validRecord } from '../src/composer/records.ts'

const range = (n) => Array.from({ length: n }, (_, i) => i)
const first = readSketch('001 7 90°;110 3')
const same = (a, b) => {
  assert.ok(validScore(a))
  const { match, overlap, tv } = checkShape(a, b)
  assert.ok(match && overlap > 1 - 1e-10 && tv < 1e-10)
}
function generator(seed) {
  let value = seed
  return () => (value = (value * 16807) % 2147483647) / 2147483647
}
test('the score chart can round-trip exact ratios, percent values, relative phases and very small amplitudes', () => {
  const ref = readSketch('110 30％；001，70%，90°')
  assert.deepEqual(weightsOf(first), weightsOf(ref))
  for (const line of [first, ref, readSketch('1 3.5e-9 -4e-5;0 1.75')]) {
    assert.deepEqual(readSketch(sketchText(line)), line)
  }
  const tiny = shapeOf(score(1, [beat('RY', 0, 0, -1, 0.001)]))
  assert.ok(tiny.weights[1] > 0 && tiny.weights[1] < 1e-7)
  assert.deepEqual(readSketch(sketchText(tiny)), tiny)
  assert.deepEqual(weightsOf(first), [0, 0.7, 0, 0, 0, 0, 0.3, 0])
  for (const invalid of [
    '',
    '1',
    '0 -2',
    '0 1;1 0 361',
    '0 1e380',
    '0 NaN',
    '0 1000001',
    '0 0',
    '0 100%;1 1',
    '1 101%',
    '00 1;00 2',
    '1 1;00 1',
    '1111111 1',
    '0 1 0 1',
    '1 50%;2 50%',
    ' ; ',
    '1 80%;0 10%',
  ]) {
    assert.throws(() => readSketch(invalid))
  }
  for (const x of [
    null,
    {},
    { ...first, n: 7 },
    { ...first, weights: [1] },
    { ...first, weights: Array(8) },
    { ...first, phases: Array(8) },
    { ...first, code: '' },
  ]) {
    assert.equal(isSketch(x), false)
    assert.deepEqual(sketchOptions(x), [])
  }
})
test('Z histograms do not certify phases, rotations of the whole state are immaterial, and non-Z axes remain explicit', () => {
  const ref = readSketch('00 1;11 1 180')
  const minus = prepare(goal('minus', 2))
  same(minus, ref)
  same(minus, readSketch('00 1 -95;11 1 85'))
  const wrong = checkShape(prepare(goal('cat', 2)), ref)
  assert.equal(wrong.match, false)
  assert.ok(wrong.tv < 1e-12 && wrong.overlap < 1e-12)
  const rotated = { ...minus, axes: ['X', 'X'] }
  assert.equal(checkShape(rotated, ref).match, false)
  assert.deepEqual(shapeOf(rotated), shapeOf(minus))
  assert.equal(
    sketchOptions(ref, prepare(goal('cat', 2))).some((x) => x.origin === 'stateprep'),
    false,
  )
  assert.equal(
    sketchOptions(ref, { axes: [] }).some((x) => x.origin === 'stateprep'),
    false,
  )
})
test('sparse, single-excitation, product and complex states recompile to editable circuits on 1–6 wires', () => {
  const rand = generator(159260)
  for (let n = 1; n <= 6; n++) {
    const cases = ['word', 'one', 'uniform', 'minus', 'cluster'].map((kind) =>
      shapeOf(prepare(goal(kind, n, kind === 'word' ? ['1'.repeat(n)] : []))),
    )
    const product = score(
      n,
      range(n).flatMap((q) => [beat('RY', q, 0, -1, 24 + q * 13), beat('RZ', q, 1, -1, q * 71 - 67)]),
    )
    // Use an exactly separable weight vector. A rounded, sampled vector need
    // not factor into independent wires and must pass the ordinary budget.
    const weights = range(1 << n).map((i) => range(n).reduce((w, j) => w * ((i >> j) & 1 ? 2 + j : 1), 1))
    const phases = range(1 << n).map((i) => range(n).reduce((a, j) => a + ((i >> j) & 1 ? 11 * j : 0), 0))
    cases.push({ n, weights, phases })
    cases.push(shapeOf(product))
    assert.equal(selectPreparation(sketchOptions(shapeOf(product)), blank(n))[0].cz, 0)
    for (let trial = 0; trial < 16; trial++) {
      const active = new Set()
      while (active.size < Math.min(1 << n, n <= 4 ? 1 << n : 4))
        active.add(Math.floor(rand() * (1 << n)))
      const weights = range(1 << n).map((i) => (active.has(i) ? 1 + rand() * 100 : 0))
      const phases = weights.map(() => rand() * 720 - 360)
      cases.push({ n, weights, phases })
    }
    for (const target of cases) {
      const options = sketchOptions(target)
      assert.ok(
        options.length > 0,
        'no exact candidate ' + n + ' wires, ' + target.weights.filter(Boolean).length + ' occupied',
      )
      for (const option of options) same(option.score, target)
      const choice = selectPreparation(options, blank(n))[0]
      const compiled = verify(choice.score, compileDirect(choice.score))
      assert.equal(compiled.cz, choice.cz)
      assert.equal(compiled.size, choice.size)
      assert.equal(validRecord(localRun(choice.score, bare(compiled), 512, [0, 0], 123), true), true)
    }
  }
})
test('unused controls vanish and a 1:2:1 trio costs the same number of CZs with idle wires', () => {
  for (let n = 2; n <= 6; n++) {
    const s = readSketch([0, 1, 2].map((i) => word(i, n) + (i === 1 ? ' 2 90' : ' 1')).join(';'))
    const v = sketchOptions(s).find((x) => x.origin === 'multiplex')
    same(v.score, s)
    assert.ok(v.metrics.total <= 6 && v.cz <= 2)
    assert.equal(
      v.score.notes.some((x) => x.q >= 2 || x.to >= 2),
      false,
    )
  }
})
test('limits, gate locks, and the 64-note cap never silently change a target', () => {
  const choices = sketchOptions(first)
  assert.ok(choices.length)
  for (const limits of [{ keep: true }, { maxGates: 1 }, { maxDepth: 1 }, { maxTwo: 0 }]) {
    assert.deepEqual(selectPreparation(choices, blank(3), { ...standard, ...limits }), [])
  }
  assert.ok(selectPreparation(choices, choices[0].score, { ...standard, keep: true }).length)
  const rand = generator(135)
  const dense = { n: 6, weights: range(64).map(() => rand()), phases: range(64).map(() => 360 * rand()) }
  assert.deepEqual(sketchOptions(dense), [])
})
test('prepare accepts bounded same-origin typed sketches only and operates with no optional compiler', async () => {
  const seen = []
  const compilerPool = {
    ...compiler(),
    prepare: async (s) => {
      seen.push(s)
      return null
    },
  }
  const { server, url } = await start({ config: null, compilerPool })
  try {
    const post = (value, origin = url) =>
      fetch(url + '/api/prepare', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify(value),
      })
    assert.equal((await post(first, 'https://example.invalid')).status, 403)
    for (const value of [
      null,
      { ...first, raw: 'untyped instructions' },
      { ...first, weights: [] },
      { ...first, n: 12 },
    ])
      assert.equal((await post(value)).status, 400)
    assert.equal((await post({ x: '0'.repeat(7200) })).status, 413)
    assert.equal(seen.length, 0)
    const ok = await post(first)
    assert.equal(ok.status, 200)
    assert.deepEqual(await ok.json(), { score: null })
    assert.deepEqual(seen, [first])
  } finally {
    await close(server)
  }
})
test('optional Qiskit StatePreparation candidates agree with independent target amplitudes', async (t) => {
  const pool = compiler(compilerSettings())
  try {
    if (!pool.second) {
      assert.equal(await pool.prepare(first), null)
      t.diagnostic('Qiskit is optional. Verified the missing-compiler response.')
      return
    }
    const rand = generator(242321)
    for (let n = 1; n <= 4; n++) {
      const s = {
        n,
        weights: range(1 << n).map(() => rand()),
        phases: range(1 << n).map(() => 720 * rand() - 360),
      }
      const candidate = await pool.prepare(s)
      same(candidate, s)
    }
    assert.equal(await pool.prepare({ ...first, n: 55 }), null)
  } finally {
    pool.close()
  }
})
