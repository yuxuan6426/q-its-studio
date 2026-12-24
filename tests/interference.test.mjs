import assert from 'node:assert/strict'
import test from 'node:test'
import { beat, blank, score, validScore, word } from '../src/composer/score.ts'
import { probabilities, state } from '../src/composer/wave.ts'
import {
  contributions,
  exportTerms,
  insertPhase,
  phaseResponse,
  signedAngle,
  timeline,
  vectors,
} from '../src/composer/interference.ts'

const close = (x, y, epsilon = 1e-11) => assert.ok(Math.abs(x - y) < epsilon, `${x} differs from ${y}`)
const h = (q, at) => beat('H', q, at)
const rz = (q, at, deg) => beat('RZ', q, at, -1, deg)
const sum = (a) => a.reduce((s, x) => s + x, 0)
const echo = score(1, [h(0, 0), h(0, 3)], ['Z'], 4)

test('two H gates recombine both paths. Only the three interior cuts can change that result', () => {
  const t = timeline(echo)
  assert.equal(t.best, 1)
  close(t.change, 1)
  for (const [i, c] of t.cuts.entries()) {
    const internal = i > 0 && i < 4
    close(c.tv, internal ? 0.5 : 0)
    close(c.best.modulation, internal ? 1 : 0)
    close(sum(c.without), 1)
    for (let k = 0; k < 2; k++) {
      const terms = contributions(t, i, k)
      const curve = phaseResponse(terms, 0)
      close(curve.measured, internal ? 0.5 : 1 - k)
      close(curve.measured, c.without[k])
      close(curve.probability(0), 1 - k)
      close(curve.probability(120), internal ? (k === 0 ? 0.25 : 0.75) : 1 - k)
      if (internal) {
        assert.equal(terms.length, 2)
        close(curve.probability(180), k)
        close(curve.probability(-90), 0.5)
        close(curve.probability(curve.maxAngle), 1)
        close(curve.probability(curve.minAngle), 0)
      }
    }
  }
})

test('a fixed phase offset requires a signed compensation, including Y readout', () => {
  for (const axis of ['X', 'Y']) {
    for (const phase of [-359.4, -180, -26.417, 0, 41, 64.889, 179.99, 693.5]) {
      const t = timeline(score(1, [h(0, 0), rz(0, 2, phase)], [axis], 3))
      const r = phaseResponse(contributions(t, 1, 0), 0)
      close(signedAngle(r.maxAngle + phase - (axis === 'Y' ? 90 : 0)), 0)
      close(r.probability(r.maxAngle), 1)
      close(r.probability(r.minAngle), 0)
      close(r.probability(r.minAngle - 90), 0.5)
      close(r.measured, 0.5)
    }
  }
})

test('measuring every wire then forgetting the result differs from ignoring one wire', () => {
  // Two independent |+> states, read along X. An ignored Z measurement
  // on just Q0 would give .5 for 00. A full ignored measurement gives .25.
  const t = timeline(score(2, [h(0, 0), h(1, 0)], ['X', 'X']))
  const terms = contributions(t, 1, 0)
  const r = phaseResponse(terms, 0)
  assert.equal(terms.length, 4)
  close(r.measured, 0.25)
  close(r.probability(90), 0.5)
  close(t.cuts[1].tv, 0.75)
  for (const t of terms) {
    close(t.atCut, 0.25)
    close(t.transition, 0.25)
    close(t.power, t.atCut * t.transition)
  }
})

test('GHZ coherence is hidden from Z but changes the parity in X', () => {
  for (let n = 2; n <= 6; n++) {
    const ops = [h(0, 0), ...Array.from({ length: n - 1 }, (_, q) => beat('CX', q, q + 1, q + 1))]
    const z = timeline(score(n, ops))
    close(z.peak, 0)
    const t = timeline(score(n, ops, Array(n).fill('X')))
    const size = 1 << n
    close(t.change, 2 / size)
    assert.ok(t.best >= 1 && t.best <= n)
    close(t.cuts[n].tv, 0.5)
    for (let k = 0; k < size; k++) {
      const terms = contributions(t, n, k)
      assert.equal(terms.length, 2)
      const odd = word(k, n).split('1').length % 2 === 0
      for (let wire = 0; wire < n; wire++) {
        const r = phaseResponse(terms, wire)
        close(r.probability(0), odd ? 0 : 2 / size)
        close(r.probability(180), odd ? 2 / size : 0)
        close(r.measured, 1 / size)
      }
    }
  }
})

test('all 64 complex paths export in logical bit order and reconstruct the readout', () => {
  const ops = Array.from({ length: 6 }, (_, q) => [h(q, 0), rz(q, 1, 22 * q - 55)]).flat()
  const t = timeline(score(6, ops, ['Y', 'X', 'X', 'Y', 'X', 'Y']))
  for (const k of [0, 1, 16, 23, 53, 63]) {
    const terms = contributions(t, 1, k)
    const data = JSON.parse(JSON.stringify(exportTerms(t, 1, k, 2, -35.1)))
    assert.equal(data.readout, word(k, 6))
    assert.equal(data.terms.length, 64)
    const re = sum(data.terms.map((x) => x.contribution[0]))
    const im = sum(data.terms.map((x) => x.contribution[1]))
    close(data.coherent, re * re + im * im)
    close(data.afterIgnoredZ, 1 / 64)
    close(data.afterIgnoredZ, sum(data.terms.map((x) => x.incoherent)))
    close(vectors(terms, 2, -35.1).power, data.coherent)
    close(phaseResponse(terms, 2).probability(-35.1), data.coherent)
    assert.equal(data.terms[32].word, '100000')
  }
})

test('phase insertion respects beat collisions and preserves the original score', () => {
  const s = score(
    3,
    [h(0, 0), h(1, 0), beat('CP', 0, 1, 2, 39), beat('SXDG', 1, 2), h(2, 3)],
    ['Y', 'X', 'Z'],
    4,
  )
  const before = structuredClone(s)
  const t = timeline(s)
  for (let c = 0; c <= s.steps; c++) {
    for (let q = 0; q < s.n; q++) {
      for (const a of [-180, -32.19, 0, 90, 179.6]) {
        const next = insertPhase(t, c, q, a)
        assert.ok(validScore(next))
        assert.equal(next.notes.length, s.notes.length + Number(a !== 0))
        const p = probabilities(state(next))
        for (const [k, v] of p.entries()) {
          const r = phaseResponse(contributions(t, c, k), q)
          close(v, r.probability(a))
        }
      }
    }
  }
  assert.deepEqual(s, before)
  assert.equal(insertPhase(t, 1, 1, 90).notes.find((g) => g.op === 'CP').at, 2)
})

test('unfinished, overflowing or out-of-range edits cannot become experiments', () => {
  const end = timeline(score(3, [beat('CX', 0, 1, 2), h(2, 63)]))
  assert.throws(() => insertPhase(end, 1, 1, 90))
  assert.throws(() => insertPhase(end, 64, 0, 90))
  assert.throws(() => timeline(score(2, [beat('CX', 0, 0)])))
  assert.throws(() => insertPhase(end, 1, 7, 34))
  assert.throws(() => insertPhase(end, 1, 1, NaN))
  assert.throws(() => contributions(end, -1, 0))
  assert.throws(() => contributions(end, 0, 8))
  assert.throws(() => exportTerms(end, 1, 0, 3, 40))
  assert.throws(() => phaseResponse([], 1).probability(Infinity))
  const table = exportTerms(timeline(blank(1)), 0, 1, 0, 0)
  assert.deepEqual(table.terms, [])
  close(table.coherent, 0)
  close(table.afterIgnoredZ, 0)
})
