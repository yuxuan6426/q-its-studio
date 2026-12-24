import assert from 'node:assert/strict'
import test from 'node:test'
import source from '../src/content/stability.json' with { type: 'json' }
import { replay } from '../tools/replay.mjs'
import {
  assemble,
  closestStarts,
  stabilityReport,
  stabilityCSV,
  duration,
  measures,
  periods,
  repeatRows,
  values,
} from '../src/lab/stability.ts'
import { rawCSV } from '../src/lab/evidence.ts'

test('the eight fixed circuits are grouped by receipt and pre-registered order', () => {
  assert.equal(measures.length, 8)
  assert.equal(repeatRows.length, periods.filter((t) => t.batch).length * 8)
  const single = periods.filter((t) => t.batch).slice(0, 1)
  for (let k = 0; k < 8; k++) {
    const m = values(k, single)
    assert.equal(m.difference, null)
    const { p, low, high, n } = m.points[0]
    assert.equal(p, n / 512)
    assert.ok(low <= p + 1e-13 && p <= high + 1e-13)
  }
  const csv = rawCSV(repeatRows)
  assert.match(csv, /device_start","device_end/)
  for (const t of periods)
    if (t.batch && t.started) assert.ok(csv.includes(t.started) && csv.includes(t.finished))
})
test('console exports and SDK rows preserve actual execution and retrieval order independently', () => {
  const earlier = periods.find((t) => t.index === 1),
    later = periods.find((t) => t.index === 2)
  if (!earlier?.batch || !later?.batch) return
  assert.equal(earlier.method, 'console')
  assert.equal(later.method, 'sdk')
  assert.ok(Date.parse(earlier.submitted) < Date.parse(later.submitted))
  assert.ok(Date.parse(earlier.received) > Date.parse(later.received))
  assert.equal(closestStarts([earlier, later]).gap, 27845)
  assert.deepEqual(earlier.batch.entries[3].counts, [33, 474, 0, 5])
  assert.deepEqual(later.batch.entries[3].counts, [29, 478, 1, 4])
})
test('missing counts stay absent and malformed time, order or counts fail closed', () => {
  const make = () => structuredClone({ ...source, series: source.series.slice(0, 1) })
  for (const amend of [
    (t) => {
      t.started = t.received
      t.finished = t.submitted
    },
    (t) => {
      t.finished = t.started
    },
    (t) => {
      t.started = '2026-01-01'
    },
    (t) => {
      t.received = t.submitted
      t.started = '2027-01-01'
      t.finished = '2027-01-02'
    },
    (t) => {
      t.entries.reverse()
    },
    (t) => {
      t.entries[0].counts[2]++
    },
    (t) => {
      t.entries[4].qcis = t.entries[5].qcis
    },
  ]) {
    const data = make()
    amend(data.series[0])
    assert.throws(() => assemble(data))
  }
  const data = make()
  const noTime = make()
  delete noTime.series[0].started
  delete noTime.series[0].finished
  const row = assemble(noTime)[0].batch
  assert.deepEqual(JSON.parse(JSON.stringify(row)), row)
  Object.assign(data.series[0], { method: 'pending', entries: [], received: null })
  const result = values(0, assemble(data))
  assert.deepEqual(result, { points: [null], difference: null, usable: 0 })
})

test('time series · accept only nonempty, contiguous arrays with valid Beijing instants and numeric qubits', () => {
  for (const edit of [
    (s) => (s.series = []),
    (s) => (s.pair = ['20', '26']),
    (s) => (s.series[0].index = '0'),
    (s) => (s.series[0].submitted = 2025),
    (s) => (s.series[0].submitted = '2026-02-31T23:45:57+08:00'),
    (s) => (s.series[0].submitted = '2026-12-23'),
    (s) => (s.series[0].submitted = '2026-12-23T15:45:58Z'),
    (s) => delete s.series[0],
    (s) => delete s.series[0].entries[4],
    (s) => (s.series[1].extra = true),
    (s) => (s.series[0].entries[0].extra = true),
    (s) => (s.series[0].method = ['console']),
  ]) {
    const changed = structuredClone(source)
    edit(changed)
    assert.throws(() => assemble(changed))
  }
  assert.equal(duration(periods[2].submitted, periods[1].submitted), '1 小时 19 分 56 秒')
})
test('time series · replay every verified prefix, reject rounding noise on exact fields and invalid histories', () => {
  const report = stabilityReport()
  for (let n = 1; n <= periods.length; n++) {
    const file = stabilityReport(n)
    assert.equal(file.timeline.length, n)
    assert.ok(replay(JSON.parse(JSON.stringify(file))).length)
  }
  assert.deepEqual(report.closest, { periods: [2, 3], submissionGapMs: 4796000, startGapMs: 27845 })
  assert.equal(report.metrics.length, 8)
  assert.equal(new Set(report.data.series[0].entries.map((t) => t.qcis)).size, 7)
  assert.equal(report.total, repeatRows.length * 512)
  assert.ok(stabilityCSV().includes('"period","retrieval"'))
  assert.equal(stabilityCSV().split('"2","console"').length - 1, 8)
  for (const edit of [
    (r) => (r.data.series[1].method = 'sdk'),
    (r) => (r.data.series[0].index += 1e-12),
    (r) => (r.data.series[0].entries[0].counts[1] += 1e-12),
    (r) => (r.metrics[3].points[0].n += 1e-12),
    (r) => (r.metrics[3].points[0].p += 1e-12),
    (r) => (r.metrics[2].points[1].high -= 0.01),
    (r) => r.closest.startGapMs++,
    (r) => (r.timeline[0].runMs += 1e-12),
    (r) => r.data.series.splice(2, 1),
  ]) {
    const data = structuredClone(report)
    edit(data)
    assert.throws(() => replay(data))
  }
})
