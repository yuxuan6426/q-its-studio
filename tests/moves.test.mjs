import assert from 'node:assert/strict'
import test from 'node:test'
import {
  atAngle,
  dial,
  findSteps,
  firstStep,
  moveReport,
  rotationCurve,
  rotIndex,
} from '../src/composer/moves.ts'
import { beat, blank, counts, ordered, score, validScore } from '../src/composer/score.ts'
import { goalVector, readSketch, shapeOf, weightsOf } from '../src/composer/distribution.ts'
import { goal, prepare, standard } from '../src/composer/targets.ts'
import { distance, fidelity, probabilities, state } from '../src/composer/wave.ts'
import { replay } from '../tools/replay.mjs'

const roundTrip = (x) => replay(JSON.parse(JSON.stringify(x)))
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-10, `${x} vs ${y}`)
const cat = (n) => shapeOf(prepare(goal('cat', n)))
const ry = (d, n = 1) => score(1, [beat('RY', 0, 0, -1, d)], ['Z'], n)
function verified(s, goal, mode = 'grow', limits = standard) {
  const out = findSteps(s, goal, limits, mode)
  assert.ok(out.attempts > 0)
  assert.ok(out.choices.length)
  for (const p of out.choices) {
    const after = p.next
    assert.ok(validScore(after))
    assert.deepEqual(after.axes, s.axes)
    assert.ok(after.steps >= s.steps)
    for (const g of s.notes.filter((t) => !p.removed.includes(t))) assert.ok(after.notes.includes(g))
    close(p.result.overlap, fidelity(state(after, false), goalVector(goal)))
    close(p.result.tv, distance(probabilities(state(after, false)), weightsOf(goal)))
    const m = counts(after)
    assert.ok(m.total <= limits.maxGates && m.two <= limits.maxTwo && m.depth <= limits.maxDepth)
    if (mode === 'grow' && p.kind !== 'link') assert.deepEqual(p.removed, [])
  }
  return out.choices[0]
}

test('a chosen starting note can be extended on any control, preserving all prior beats', () => {
  for (let n = 2; n <= 6; n++)
    for (const root of [0, n - 1]) {
      const s = score(n, [beat('H', root, 2)])
      const best = verified(s, cat(n))
      assert.ok(best.result.match)
      assert.deepEqual(best.next.notes[0], s.notes[0])
      if (n === 2) assert.equal(best.next.notes[1].op, 'CX')
      assert.equal(firstStep(s, best).notes.length, 2)
    }
  const s = blank(3)
  const p = verified(s, cat(3))
  assert.ok(p.result.match)
  assert.equal(firstStep(s, p).notes.length, 1)
  assert.ok(roundTrip(moveReport(s, cat(3), standard, 'grow', p)))
})
test('a control and its target need not use adjacent or identical physical wires', () => {
  const g = cat(3)
  const incomplete = score(3, [beat('H', 2, 1), beat('CX', 2, 3), beat('CX', 1, 4)])
  const step = verified(incomplete, g)
  assert.equal(step.kind, 'link')
  assert.equal(step.added.length, 2)
  assert.ok(step.result.match)
  assert.ok(roundTrip(moveReport(incomplete, g, standard, 'grow', step)))
  const frozen = { ...standard, keep: true }
  assert.equal(findSteps(incomplete, g, frozen).choices.length, 0)
  assert.equal(findSteps(incomplete, g, { ...standard, maxTwo: 1 }).choices.length, 0)
  assert.match(findSteps(score(1, [beat('CX', 0, 0)]), cat(1)).message, /增加轨道/)
})
test('two-branch continuations can change the leading wire, weights and relative phase without erasing a block', () => {
  for (const [a, b] of [
    ['0001 0.8 31; 0011 0.2 -48', '0010 1; 0110 4 90'],
    ['1000 0.4; 0110 0.6 77', '0100 1 113; 0011 3'],
    ['011 1;111 1', '010 4 51; 011 6 18'],
  ]) {
    const target = readSketch(b),
      pairs = readSketch(a)
    const names = pairs.weights.flatMap((v, k) => (v ? [k.toString(2).padStart(pairs.n, '0')] : []))
    const first = parseInt(names[0], 2),
      last = parseInt(names[1], 2)
    const s = prepare(
      goal('duo', pairs.n, names, weightsOf(pairs)[first], pairs.phases[last] - pairs.phases[first]),
    )
    const found = verified({ ...s, axes: s.axes.map(() => 'Y') }, target)
    assert.ok(found.result.match)
  }
})
test('one-parameter curves agree at non-grid angles for all four gates through a nontrivial suffix', () => {
  const g = readSketch('000 2 13; 011 5 -28; 110 3 71; 111 7 -91')
  for (const kind of ['RX', 'RY', 'RZ', 'CP']) {
    const s = score(
      3,
      [
        beat('H', 0, 0),
        beat('RY', 2, 0, -1, 39),
        beat('S', 2, 1),
        beat(kind, 2, 2, 0, 111),
        beat('SXDG', 2, 3),
        beat('H', 1, 3),
        beat('SWAP', 0, 4, 1),
        beat('T', 0, 5),
      ],
      ['X', 'Y', 'X'],
    )
    const curve = rotationCurve(s, g, 3)
    for (const n of [-710, -180, -125.4, 0, 47.89, 111, 135.7, 360, 714, curve.angle]) {
      const original = ordered(s.notes),
        t = { ...s, notes: original.map((v, k) => (k === 3 ? { ...v, deg: n } : v)) }
      const expected = fidelity(state(t, false), goalVector(g))
      close(atAngle(curve, n), expected)
      assert.ok(expected <= curve.peak + 1e-10)
    }
    close(atAngle(curve, curve.angle), curve.peak)
    const scan = dial(s, g, 3, -41.25)
    assert.ok(roundTrip(moveReport(s, g, standard, 'dial', scan)))
  }
})

test('overlap ties close to one do not hide an exact solution with smaller total variation', () => {
  for (const priority of ['depth', 'gates', 'cz']) {
    const limits = { ...standard, priority }
    const s = ry(89.9999)
    const goal = shapeOf(ry(90))
    const search = findSteps(s, goal, limits, 'edit')
    assert.ok(search.before.overlap > 1 - 1e-11)
    assert.ok(search.before.tv > 1e-7)
    assert.equal(search.before.match, false)
    const edit = verified(s, goal, 'edit', limits)
    assert.ok(edit.result.match)
    const addition = verified(blank(1), shapeOf(ry(90.0001)), 'grow', limits)
    assert.equal(addition.result.match, true)
    assert.ok(addition.added.some((g) => g.op === 'RY'))
  }
})
test('a tuned note preserves non-multiple widths and identifies duplicate rotary gates on replay', () => {
  for (const width of [1, 3, 5, 7, 33, 63, 64]) {
    const s = ry(23, width),
      g = shapeOf(ry(90))
    const p = verified(s, g, 'dial')
    assert.equal(p.next.steps, width)
    assert.equal(rotIndex(s, p), 0)
    assert.ok(roundTrip(moveReport(s, g, standard, 'dial', p)))
  }
  const s = score(1, [beat('RY', 0, 0, -1, 0), beat('RY', 0, 1, -1, 0)], ['Z'], 2)
  const goal = shapeOf(s),
    step = dial(s, goal, 1, 0)
  assert.equal(findSteps(s, goal, standard, 'dial').choices.length, 2)
  assert.equal(rotIndex(s, step), 1)
  const m = moveReport(s, goal, standard, 'dial', step)
  assert.ok(roundTrip(m))
  for (const tamper of [
    (v) => (v.change.remove[0].at = 2),
    (v) => (v.change.add[0].deg = 0.1),
    (v) => (v.next.axes[0] = 'X'),
    (v) => (v.limits.keep = true),
  ]) {
    const draft = JSON.parse(JSON.stringify(m))
    tamper(draft)
    assert.throws(() => roundTrip(draft), String(tamper))
  }
})
test('inapplicable and out-of-domain changes are never accepted', () => {
  const s = ry(82),
    g = shapeOf(s)
  for (const angle of [Infinity, NaN, -721, 721]) assert.throws(() => dial(s, g, 0, angle))
  for (const value of [NaN, Infinity, -Infinity])
    assert.throws(() => atAngle(rotationCurve(s, g, 0), value))
  assert.throws(() => rotationCurve(s, g, -1))
  assert.throws(() => rotationCurve(s, g, 1))
  assert.throws(() => rotationCurve(score(1, [beat('H', 0, 0)]), g, 0))
  assert.throws(() => findSteps(blank(2), g))
  assert.equal(findSteps(s, g).choices.length, 0)
  for (const scope of ['grow', 'edit', 'dial']) {
    const open = score(2, [beat('CP', 0, 0), beat('CX', 0, 1), beat('SWAP', 1, 2)])
    assert.equal(findSteps(open, cat(2), standard, scope).choices.length, 0)
  }
})
