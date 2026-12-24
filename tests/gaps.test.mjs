import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compareGaps,
  createDeck,
  emptyPicks,
  grade,
  openDeck,
  possibilities,
  randomDeck,
  selectableGaps,
  solutionReport,
} from '../src/composer/gaps.ts'
import { exampleDeck, rounds } from '../src/composer/gapExamples.ts'
import { axisName, beat, ordered, score, validScore } from '../src/composer/score.ts'
import { fidelity, state } from '../src/composer/wave.ts'
import { chord, rateHz } from '../src/composer/music.ts'
import { replay } from '../tools/replay.mjs'

const close = (x, y, tolerance = 2e-11) => assert.ok(Math.abs(x - y) <= tolerance, x + ' vs ' + y)
const submitted = (x) => JSON.parse(JSON.stringify(x))
const bit = (n, r) => Array.from({ length: n }, (_, i) => r(i))
test('gaps · six examples, every completion, every valid export and hints from each partial assignment', () => {
  assert.equal(rounds.length, 6)
  for (const [i, round] of rounds.entries()) {
    const deck = exampleDeck(i)
    assert.ok(replay(submitted(deck.card)).length)
    assert.deepEqual(deck, openDeck(submitted(deck.card)))
    const n = round.hide.length
    assert.equal(deck.table.length, 4 ** n)
    assert.equal(grade(deck, emptyPicks(deck.card)).pass, false)
    const v = state(round.s, false)
    for (const candidate of deck.table) {
      const { picks } = candidate
      const g = grade(deck, picks)
      assert.equal(g.pass, candidate.pass)
      assert.equal(g.filled, true)
      assert.ok(validScore(g.current))
      assert.equal(axisName(g.current), axisName(round.s))
      close(g.overlap, fidelity(v, state(g.current, false)))
      if (g.pass) {
        assert.equal(g.next, -1)
        const report = solutionReport(deck, picks)
        assert.ok(replay(submitted(report)).length)
        assert.throws(() => replay({ ...report, combinations: 17 }))
        assert.throws(() => replay({ ...report, score: deck.card.base }))
      } else assert.throws(() => solutionReport(deck, picks))
    }
    for (let m = 0; m < 5 ** n; m++) {
      const picks = bit(n, (j) => (Math.floor(m / 5 ** j) % 5) - 1)
      const g = grade(deck, picks)
      const costs = deck.solutions.map((s) =>
        s.picks.reduce((n, k, j) => n + Number(picks[j] >= 0 && picks[j] !== k), 0),
      )
      assert.equal(g.fits, costs.filter((x) => !x).length)
      assert.equal(g.required, Math.min(...costs))
      if (!g.pass) {
        const move = possibilities(deck, picks, g.next)[g.preferred[g.next]]
        const copy = picks.slice()
        copy[g.next] = g.preferred[g.next]
        const after = grade(deck, copy)
        assert.equal(after.required, g.required - Number(g.required > 0))
        assert.equal(after.fits, move.fits)
        close(after.overlap, move.overlap)
      }
    }
  }
})

test('gaps · replay arbitrary blank positions, shuffled choices and unsorted source with an X/Y readout', () => {
  const s = score(
    4,
    [
      beat('H', 0, 0),
      beat('RY', 1, 1, -1, -22),
      beat('CX', 1, 2, 2),
      beat('CX', 0, 4, 3),
      beat('CP', 1, 5, 3, 121),
    ],
    ['Y', 'X', 'Z', 'Y'],
  )
  const v = state(s, false)
  s.notes.reverse()
  const frozen = structuredClone(s)
  assert.deepEqual(selectableGaps(s), [0, 1, 2, 3, 4])
  for (let i = 0; i < 40; i++) {
    const d = randomDeck(s, 1 + (i % 4), i)
    assert.deepEqual(d, randomDeck(s, 1 + (i % 4), i))
    for (const answer of d.solutions) {
      const g = grade(d, answer.picks)
      close(fidelity(v, state(g.current, false)), 1)
      assert.equal(g.pass, true)
    }
    const current = compareGaps(d, emptyPicks(d.card))
    assert.equal(current.original.basis, 'YZXY')
    assert.ok(current.best.tv >= current.original.tv - 1e-12)
    assert.ok(current.best.tv >= current.z.tv - 1e-12)
  }
  assert.deepEqual(s, frozen)
  const slots = createDeck(s, [4, 3], 991).card.slots
  assert.equal(slots[0][0].at, ordered(s.notes)[3].at)
  assert.equal(slots[1][0].at, ordered(s.notes)[4].at)
})
test('gaps · distinguish phase-only mismatches, small magnitude errors and approximate solutions', () => {
  const d = exampleDeck(1),
    p = emptyPicks(d.card)
  const data = compareGaps(d, p)
  assert.equal(grade(d, p).phaseOnly, true)
  assert.equal(data.best.basis, 'XX')
  close(data.z.tv, 0)
  close(data.best.tv, 1)
  const small = openDeck({
    format: 'qits.gaps.1',
    base: score(1, []),
    target: { n: 1, weights: [1, 0], phases: [0, 0] },
    slots: [[0.006, 0, 45, 90].map((a) => beat('RY', 0, 2, -1, a))],
  })
  const result = grade(small, [0])
  assert.ok(result.tv < 1e-8 && result.tv > 0)
  assert.equal(result.pass, false)
  assert.equal(result.phaseOnly, false)
  const almost = openDeck({
    format: 'qits.gaps.1',
    base: score(1, [beat('H', 0, 0)]),
    target: { n: 1, weights: [1, 1], phases: [0, -0.003] },
    slots: [[beat('RZ', 0, 1, -1, 0), beat('S', 0, 1), beat('T', 0, 1), beat('SDG', 0, 1)]],
  })
  assert.equal(grade(almost, [0]).pass, true)
  for (const v of [-1, 0, 1]) {
    const g = compareGaps(almost, [v]).best
    assert.equal(g.basis, 'Y')
    close(g.tv, ((v === 1 ? 1 : 0) + Math.sin((0.003 * Math.PI) / 180)) / 2)
  }
})

test('gaps · no unbounded search, impossible targets, identical choices, incompatible footprints or unfinished control', () => {
  const d = exampleDeck(0),
    s = rounds[0].s
  for (const invalid of [[], [-1], [1, 1], [3], [1, 2, 3, 4, 5]])
    assert.throws(() => createDeck(s, invalid, 99))
  for (const bad of [null, '1', [0], [0, 1.5], [0, -2], [0, 4], [0, ,]])
    assert.throws(() => grade(d, bad))
  for (const change of [
    (a) => (a.user = 'private'),
    (a) => (a.slots = []),
    (a) => (a.slots = Array(5).fill(a.slots[0])),
    (a) => (a.slots[1][0] = a.slots[1][1]),
    (a) => a.slots[0].pop(),
    (a) => (a.slots[1] = a.slots[0]),
    (a) => (a.slots[0][1].q = 2),
    (a) => (a.slots[1][1].at += 1),
    (a) => (a.slots[1][0].to = -1),
    (a) => (a.slots[0][2] = null),
    (a) => (a.slots[0][1].op = 'U1'),
    (a) => a.target.weights.fill(0),
    (a) => (a.target.weights[2] = 26),
    (a) => (a.target.n = 2),
  ]) {
    const doc = submitted(d.card)
    change(doc)
    assert.throws(() => openDeck(doc))
    assert.throws(() => replay(doc))
  }
  const source = score(2, [beat('CX', 0, 0, 1)])
  assert.deepEqual(selectableGaps(source), [])
  assert.throws(() => randomDeck(source, 1, 1))
  assert.throws(() => createDeck(source, [0], 30))
  assert.throws(() => createDeck(score(2, [beat('CX', 0, 0)]), [0], 0))
  assert.throws(() =>
    openDeck({
      format: 'qits.gaps.1',
      base: score(1, []),
      target: { n: 1, weights: [1, 0], phases: [0, 0] },
      slots: [['Z', 'S', 'T', 'SDG'].map((op) => beat(op, 0, 0))],
    }),
  )
})
test('gaps · short chord playback is repeatable, stereo, bounded and sensitive to relative phase', () => {
  const plus = score(1, [beat('H', 0, 0)])
  const negative = score(1, [...plus.notes, beat('Z', 0, 1)])
  const a = chord(state(plus, false)),
    b = chord(state(negative, false))
  assert.deepEqual(a, chord(state(plus, false)))
  assert.notDeepEqual(a, b)
  assert.notDeepEqual(b.left, b.right)
  for (const channel of [a.left, a.right, b.left, b.right]) {
    assert.equal(channel.length, rateHz)
    assert.ok(channel.every((x) => Number.isFinite(x) && Math.abs(x) < 1))
    assert.ok(channel.some((x) => Math.abs(x) > 0.05))
    assert.equal(channel[channel.length - 1], 0)
  }
})
