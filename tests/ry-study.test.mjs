import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { calibrate, readRy, ry, ryCsv, ryReport, ryRecord } from '../src/lab/ryStudy.ts'
import { parseRun } from '../src/composer/records.ts'
import { replay } from '../tools/replay.mjs'
const archive = JSON.parse(readFileSync(new URL('../src/content/ry-study.json', import.meta.url), 'utf8'))
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12)

test('independent rotation batches · fixed classifier, uncorrected counts, recoverable one-wire records', () => {
  assert.equal(ry.points.length, 52)
  assert.equal(ry.total, 28672)
  assert.deepEqual(
    ry.classifications.map((x) => x.correct),
    [512, 966, 512, 935],
  )
  assert.deepEqual(
    ry.classifications.map((x) => x.total),
    Array(4).fill(1024),
  )
  for (const t of ry.points) {
    const report = ryRecord(t)
    const parsed = parseRun(report)
    assert.equal(parsed.score.notes[0].deg, t.deg)
    assert.equal(parsed.score.axes[0], t.axis)
    assert.deepEqual(parsed.raw, t.counts)
    assert.equal(report.qcis, t.qcis)
    assert.ok(replay(report).length)
  }
  const [keys, ...rows] = ryCsv()
    .trim()
    .split('\r\n')
    .map((s) => s.split(','))
  assert.equal(rows.length, 52)
  const seen = new Set()
  for (const row of rows) {
    const r = Object.fromEntries(keys.map((key, i) => [key, row[i]]))
    const batch = archive.batches.find(
      (t) => t.stage === r.batch_stage && t.backend === r.backend && t.basis === r.axis,
    )
    const source = batch.rows[Number(r.sequence) - 1]
    assert.equal(source.deg, Number(r.degrees))
    assert.deepEqual(source.counts, [Number(r.count_0), Number(r.count_1)])
    seen.add(source)
  }
  assert.equal(seen.size, 52)
  assert.ok(replay(ryReport()).join(' ').includes('28672'))
})
test('rotation fit · hold out the two ideal solutions, use only ten training settings and score fresh samples', () => {
  assert.equal(ry.training.length, 10)
  assert.ok(!ry.training.some((t) => [120, 240].includes(t.deg)))
  assert.deepEqual(ry.fit.plan, [120, 236.8, 128.7, 240])
  assert.deepEqual(
    ry.paired.map(({ base: a, adjusted: b }) => [a.positive, b.positive]),
    [
      [682, 777],
      [713, 751],
    ],
  )
  near(ry.base, 141 / 2048)
  near(ry.adjusted, 26 / 2048)
  assert.equal(ry.deviceZ.at(120).positive, 342)
  assert.equal(ry.deviceZ.at(240).positive, 358)
  const held = structuredClone(archive)
  for (const b of held.batches)
    for (const t of b.rows) {
      if (
        b.stage === 'verify' ||
        b.backend !== 'tianyan176' ||
        b.basis !== 'Z' ||
        [120, 240].includes(t.deg)
      )
        t.counts = [b.shots, 0]
    }
  const alternative = readRy(held)
  assert.deepEqual(alternative.fit, ry.fit)
  near(alternative.base, 0.75)
  assert.throws(() => replay({ ...ryReport(), data: held }))
})
test('rotation fit · round half up, require two distinct intersections, reject flat or missing training data', () => {
  const sample = (f) => ry.training.map((t) => ({ deg: t.deg, value: f((t.deg * Math.PI) / 180) }))
  const flat = sample(() => 0.75)
  for (const train of [
    flat,
    [...flat].reverse(),
    sample((x) => 0.5 - 0.25 * Math.cos(x)),
    sample((x) => 0.2 - 0.05 * Math.cos(x)),
    sample((x) => 0.5 - 0.5 * Math.cos(x)),
  ]) {
    assert.deepEqual(calibrate(train).plan, [])
  }
  const half = sample((x) => 0.75 + 0.2 * Math.cos((150.05 * Math.PI) / 180) - 0.2 * Math.cos(x))
  assert.deepEqual(calibrate(half).plan, [120, 210, 150.1, 240])
  assert.deepEqual(calibrate(half.reverse()), calibrate([...half].reverse()))
  assert.throws(() => calibrate(ry.training.slice(1)))
  assert.throws(() => calibrate([...ry.training.slice(1), ry.training[1]]))
  assert.throws(() => calibrate(sample(() => Infinity)))
})
test('rotation archive · chronology, angle order, native programs and held-out verification are enforced', () => {
  for (const change of [
    (x) => (x[0].rows[0].qcis = 'M Q0'),
    (x) => (x[1].received = '2099-01-01T00:00:00.000Z'),
    (x) => x[2].rows.reverse(),
    (x) => (x[3].wire = 22),
    (x) => (x[4].rows[2].deg += 0.1),
    (x) => (x[0].rows[0].counts = [-1, 513]),
    (x) => (x[2].rows[0].counts = [2.5, 509.5]),
    (x) => (x[4].submitted = x[2].submitted),
    (x) => (x[1].calibration = 'enabled'),
    (x) => (x[0].extra = 'x'),
    (x) => x[4].rows.pop(),
    (x) => x.pop(),
  ]) {
    const altered = structuredClone(archive)
    change(altered.batches)
    assert.throws(() => readRy(altered))
  }
})
