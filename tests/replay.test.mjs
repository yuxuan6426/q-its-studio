import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { replay } from '../tools/replay.mjs'
import { bare, compileDirect, nativeCode, outputs, verify } from '../src/composer/compiler.ts'
import { localRun, runReport } from '../src/composer/records.ts'
import {
  comparisonReport,
  flipChoice,
  inspectBasis,
  rankReadouts,
  tryBasis,
} from '../src/composer/distinguish.ts'
import { exportTerms, timeline } from '../src/composer/interference.ts'
import { beat, score } from '../src/composer/score.ts'
import { bell, labels } from '../src/lab/engine.ts'
import { simulate, report } from '../src/lab/runs.ts'
import { fullLine, getBatch, physicalProjection, tomography } from '../src/lab/evidence.ts'
import { libraryRows } from '../src/lab/stability.ts'

const s = score(3, [beat('H', 0, 0), beat('CX', 0, 1, 1), beat('SWAP', 0, 2, 2)], ['Y', 'X', 'Z'])
const chosen = verify(s, compileDirect(s)),
  path = [20, 26, 33]
const clone = (x) => JSON.parse(JSON.stringify(x))
const pass = (x) => assert.ok(replay(clone(x)).length)
function altered(x, change) {
  const y = clone(x)
  change(y)
  assert.throws(() => replay(y))
}

test('command line retains the original report check and rejects unrelated files', () => {
  const invoke = (file) =>
    spawnSync(process.execPath, ['tools/check-report.mjs', file], { encoding: 'utf8' })
  const original = invoke('audit/example.json')
  assert.equal(original.status, 0)
  assert.match(original.stdout, /复算一致/)
  for (const filename of ['package.json', 'LICENSE', 'tools', 'missing.json']) {
    const x = invoke(filename)
    assert.equal(x.status, 1)
    assert.match(x.stderr, /无法确认一致性/)
  }
})

test('the editor, native compilation, two-wire and multi-wire trials use their own verification rules', () => {
  const edit = { format: 'qits.edit.1', score: s }
  pass(edit)
  altered(edit, (x) => {
    x.score.notes[0].q = 9
  })
  const f = {
    format: 'qits.compiled.1',
    score: s,
    chosen,
    path,
    readout: outputs(chosen, path),
    qcis: nativeCode(chosen, path),
  }
  pass(f)
  for (const mod of [
    (x) => x.chosen.cz++,
    (x) => x.path.reverse(),
    (x) => (x.qcis += ' '),
    (x) => x.readout.reverse(),
    (x) => x.score.axes.reverse(),
    (x) => (x.chosen.engine = 'unknown'),
  ])
    altered(f, mod)
  const r = runReport(localRun(s, bare(chosen), 256, [0, 0], 1924))
  pass(r)
  altered(r, (x) => {
    x.entry.seed += 1
  })
  const bench = report(simulate(bell(33), 256, [0, 0], 7))
  pass(bench)
  altered(bench, (x) => x.computed.same++)
})

test('even a phase-only difference is retained by the interference report', () => {
  const echo = score(1, [beat('H', 0, 0), beat('H', 0, 2)])
  const doc = exportTerms(timeline(echo), 1, 0, 0, 43.5)
  pass(doc)
  altered(doc, (x) => (x.coherent += 0.001))
  altered(doc, (x) => (x.angleDegrees += 5))
  altered(doc, (x) => (x.terms[0].contribution[0] += 0.1))
  altered(doc, (x) => (x.afterIgnoredZ += 0.02))
})

test('readout ranking, ideal rule and both raw samples replay as one unit', () => {
  const t = rankReadouts(s, flipChoice(s).b),
    exp = inspectBasis(t, t.options[0].basis)
  const doc = comparisonReport(t, exp, tryBasis(exp, 512, [51, 89]))
  pass(doc)
  pass(comparisonReport(t, exp))
  for (const mutate of [
    (x) => x.trial.a.entry.raw[0]++,
    (x) => x.trial.b.entry.seed++,
    (x) => x.trial.hitB++,
    (x) => (x.trial.correct += 1e-12),
    (x) => x.settings.reverse(),
    (x) => (x.decision[2].guess = '?'),
    (x) => (x.stateFidelity += 0.1),
    (x) => x.prior.reverse().pop(),
    (x) => x.preparation[1].notes.pop(),
  ])
    altered(doc, mutate)
})

test('single rows, filtered archives and both tomography estimates require the actual bundled observations', () => {
  const rows = libraryRows.map(({ batch, row }) => ({ ...batch, entries: [row] }))
  pass(rows[0])
  pass(rows)
  assert.throws(() => replay([rows[0], rows[0]]))
  altered(rows, (x) => x.at(-1).entries[0].counts[0]++)
  const b = getBatch(fullLine, 'pauli'),
    linear = tomography(b),
    projected = physicalProjection(linear.rho)
  const doc = {
    basis: labels,
    source: b,
    method: 'linear inversion + Frobenius projection',
    linear,
    projected,
  }
  pass(doc)
  altered(doc, (x) => (x.projected.rho[0][0][0] += 0.01))
  altered(doc, (x) => x.source.entries[0].counts[0]++)
})
