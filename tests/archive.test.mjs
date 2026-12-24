import test from 'node:test'
import assert from 'node:assert/strict'
import { inventory } from '../tools/archive.mjs'
import reference from '../audit/archive.json' with { type: 'json' }
import { periods } from '../src/lab/stability.ts'

test('archive · one count per original circuit result, separate hardware, simulation and missing results', () => {
  const actual = inventory()
  assert.deepEqual(actual, reference)
  const { files, totals, backends } = actual
  assert.equal(Object.keys(files).length, 7)
  assert.equal(files.stability.total.records, 8 * periods.filter((t) => t.batch).length)
  assert.equal(files.stability.fromConsole, 8)
  assert.equal(files.premieres.fromConsole, 1)
  assert.equal(totals.withoutCounts, 25 + 8 * periods.filter((t) => !t.batch).length)
  assert.deepEqual(backends.tianyan176, totals.hardware)
  for (const key of ['records', 'shots']) {
    assert.equal(
      Object.values(backends).reduce((a, b) => a + b[key], 0),
      totals.total[key],
    )
    assert.equal(totals.total[key], totals.hardware[key] + totals.simulation[key])
    assert.equal(totals.hardware[key], files.stability.hardware[key] + (key === 'records' ? 177 : 87424))
  }
})
