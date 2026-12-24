// Count archived circuit results exactly once, independently of the number
// of catalogue views that refer to them. Never infer counts for rejected runs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { parseRun } from '../src/composer/records.ts'
import { assemble } from '../src/lab/stability.ts'

const group = () => ({ records: 0, shots: 0 })
const summary = () => ({
  total: group(),
  hardware: group(),
  simulation: group(),
  withoutCounts: 0,
  fromConsole: 0,
})
export function inventory() {
  const totals = summary(),
    backends = {},
    files = {}
  const nominal = ['tianyan176', 'tianyan_sw', 'tianyan_s', 'tianyan_swn', 'tianyan_tn']
  function load(name) {
    const bytes = readFileSync(new URL('../src/content/' + name + '.json', import.meta.url))
    const stats = (files[name] = {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      ...summary(),
    })
    function point(b, n, counts, consoleFile = false) {
      assert.ok(nominal.includes(b))
      assert.ok(Number.isSafeInteger(n) && n > 0)
      assert.ok(Array.isArray(counts) && [2, 4, 8, 16, 32, 64].includes(counts.length))
      assert.ok(counts.every((k) => Number.isSafeInteger(k) && k >= 0))
      assert.equal(
        counts.reduce((a, c) => a + c, 0),
        n,
      )
      const backend = (backends[b] ??= group())
      backend.records++
      backend.shots += n
      for (const target of [stats, totals]) {
        for (const sum of [target.total, b === 'tianyan176' ? target.hardware : target.simulation]) {
          sum.records++
          sum.shots += n
        }
        if (consoleFile) target.fromConsole++
      }
    }
    function missing(n = 1) {
      assert.ok(Number.isSafeInteger(n) && n > 0)
      totals.withoutCounts += n
      stats.withoutCounts += n
    }
    return { data: JSON.parse(bytes), point, missing }
  }
  {
    const { data, point } = load('runs')
    for (const x of data) point(x.backend, x.shots, x.counts)
  }
  {
    const { data, point, missing } = load('bench')
    for (const b of data.batches) for (const x of b.entries) point(b.backend, b.shots, x.counts)
    for (const b of data.failed) missing(b.keys.length)
  }
  {
    const { data, point, missing } = load('premieres')
    for (const x of data.entries) {
      const r = parseRun(x.report)
      point(r.backend, r.shots, r.raw, x.recovery === 'console')
    }
    missing(data.failed.length)
  }
  for (const name of ['phase-study', 'ry-study', 'sign-study']) {
    const { data, point, missing } = load(name)
    for (const b of data.batches)
      for (const x of b.rows) {
        if (name === 'phase-study' && b.status === 'failed') {
          assert.equal(x.raw, null)
          missing()
        } else point(b.backend, b.shots, name === 'phase-study' ? x.raw : x.counts)
      }
  }
  {
    const { data, point, missing } = load('stability')
    for (const t of assemble(data)) {
      if (!t.batch) {
        missing(8)
        continue
      }
      for (const x of t.batch.entries) point(data.backend, data.shots, x.counts, t.method === 'console')
    }
  }
  return { format: 'qits.archive.1', totals, backends, files }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  console.log(JSON.stringify(inventory(), null, 2))
