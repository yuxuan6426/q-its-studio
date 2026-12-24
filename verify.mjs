// Usage: node verify.mjs [path to a checkout of the main branch]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import './experiment.js'

const { probabilities, records, classify } = globalThis.QITS
let checked = 0
for (const flipped of [false, true]) {
  for (let deg = 0; deg <= 90; deg++) {
    // Project (|00> ± |11>)/sqrt(2) onto the two rotated single-qubit vectors.
    const half = (deg * Math.PI) / 360,
      c = Math.cos(half),
      s = Math.sin(half)
    const basis = [
      [c, s],
      [-s, c],
    ]
    const ideal = basis.flatMap((x) =>
      basis.map((y) => ((x[0] * y[0] + (flipped ? -1 : 1) * x[1] * y[1]) / Math.SQRT2) ** 2),
    )
    const values = probabilities(deg, flipped)
    assert.ok(Math.abs(values.reduce((a, b) => a + b) - 1) < 1e-12)
    for (const [i, p] of values.entries()) {
      assert.ok(p >= 0 && p <= 1)
      assert.ok(Math.abs(p - ideal[i]) < 1e-12)
      checked++
    }
  }
}
for (const invalid of [NaN, Infinity, null, -1, 91, 0.5])
  assert.throws(() => probabilities(invalid, true))
assert.deepEqual(
  records.sign.map((rows) => classify('sign', rows)),
  [
    [512, 512],
    [173, 291],
  ],
)
assert.deepEqual(
  records.rotation.map((rows) => classify('rotation', rows)),
  [
    [478, 488],
    [475, 460],
  ],
)
for (const row of Object.values(records).flat(2)) {
  assert.ok(row.every((n) => Number.isSafeInteger(n) && n >= 0))
  assert.equal(
    row.reduce((x, y) => x + y),
    512,
  )
}
let compared = false
if (process.argv[2]) {
  const main = resolve(process.argv[2])
  assert.deepEqual(
    globalThis.QITS.repair,
    JSON.parse(readFileSync(join(main, 'docs/examples/repair.json'), 'utf8')),
  )
  assert.equal(
    globalThis.QITS.repair.counts.reduce((a, b) => a + b),
    2048,
  )
  assert.equal(globalThis.QITS.repair.backend, 'tianyan_sw')
  const data = (name) =>
    JSON.parse(readFileSync(join(main, 'src', 'content', name + '-study.json'))).batches
  const sign = data('sign'),
    rotation = data('ry')
  for (const [i, backend] of ['tianyan_sw', 'tianyan176'].entries()) {
    const primary = sign.filter((b) => b.type === 'primary' && b.backend === backend)
    const scan = rotation.filter((b) => b.stage === 'scan' && b.backend === backend && b.basis === 'X')
    assert.equal(primary.length, 1)
    assert.equal(scan.length, 1)
    const signRows = ['A', 'B'].map((side) =>
      primary[0].rows.filter((r) => r.input === '0+' && r.axis === 'XX' && r.side === side),
    )
    const angleRows = [120, 240].map((deg) => scan[0].rows.filter((r) => r.deg === deg))
    for (const found of [...signRows, ...angleRows]) assert.equal(found.length, 1)
    assert.deepEqual(
      signRows.map((v) => v[0].counts),
      records.sign[i],
    )
    assert.deepEqual(
      angleRows.map((v) => v[0].counts),
      records.rotation[i],
    )
  }
  for (const svg of ['flow.svg', 'flow.dark.svg', 'flow.en.svg', 'flow.en.dark.svg']) {
    assert.ok(
      readFileSync(join(import.meta.dirname, 'assets', svg)).equals(
        readFileSync(join(main, 'docs', 'images', svg)),
      ),
    )
  }
  assert.ok(
    readFileSync(join(import.meta.dirname, 'LICENSE')).equals(readFileSync(join(main, 'LICENSE'))),
  )
  compared = true
}
console.log(
  JSON.stringify({ anglePairs: 182, outcomes: checked, records: 8, comparedWithMain: compared }),
)
