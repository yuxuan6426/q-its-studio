// Local, synthetic probes for moves_reference.py. The reference supplies the
// scores, goals and angle grid on stdin and consumes one JSON line per case.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { asKey, counts, ordered, rotary, validScore } from '../src/composer/score.ts'
import { standard } from '../src/composer/targets.ts'
import {
  atAngle,
  dial,
  findSteps,
  firstStep,
  moveReport,
  replayMove,
  rotationCurve,
  rotIndex,
} from '../src/composer/moves.ts'
import { compileDirect, verify } from '../src/composer/compiler.ts'

const clone = (x) => JSON.parse(JSON.stringify(x))
const near = (a, b) => assert.ok(Math.abs(a - b) < 4e-11, String(a) + ' != ' + b)
const slot = (g) => [g.at, g.q].join(':')

function sweep({ id, s, goal }, grid) {
  assert.ok(validScore(s), id)
  const original = clone([s, goal])
  const notes = ordered(s.notes)
  const layout = compileDirect(s).layout
  const { choices } = findSteps(s, goal, standard, 'dial')
  const indices = notes.flatMap((g, i) => (rotary(g.op) ? [i] : []))
  assert.equal(choices.length, indices.length)
  const output = indices.map((index) => {
    const g = notes[index]
    const curve = rotationCurve(s, goal, index)
    const automatic = choices.find((plan) => rotIndex(s, plan) === index)
    assert.ok(automatic)
    assert.equal(automatic.added[0].deg, curve.angle)
    assert.equal(automatic.next.steps, s.steps)
    assert.deepEqual(automatic.next.axes, s.axes)
    near(automatic.result.overlap, curve.peak)

    // Check both the continuous curve and the complete score after an edit.
    const angles = [-720, -359.875, -173.475, 0, 131.338, 360, 720, curve.angle, curve.angle + 180, g.deg]
    const probes = angles.map((angle) => {
      const { next, result } = dial(s, goal, index, angle)
      assert.deepEqual(next.notes, notes.with(index, { ...g, deg: angle }))
      assert.equal(next.n, s.n)
      assert.deepEqual(next.axes, s.axes)
      assert.equal(next.steps, s.steps)
      assert.deepEqual(compileDirect(next).layout, layout)
      return { angle, result }
    })
    return { index, curve, values: grid.map((d) => atAngle(curve, d)), probes }
  })
  assert.deepEqual([s, goal], original)
  return { id, output, layout }
}

function checkEdit(s, scope, plan) {
  const { kind, next, added, removed } = plan
  assert.ok(validScore(next))
  assert.deepEqual(next.axes, s.axes)
  assert.equal(next.n, s.n)
  const dropped = new Map(removed.map((g) => [slot(g), g]))
  assert.equal(dropped.size, removed.length)
  const kept = s.notes.filter((g) => {
    if (!dropped.has(slot(g))) return true
    assert.deepEqual(dropped.get(slot(g)), g)
    dropped.delete(slot(g))
    return false
  })
  assert.equal(dropped.size, 0)
  assert.deepEqual(next.notes, ordered([...kept, ...added]))
  if (scope === 'grow' && kind !== 'link') assert.equal(removed.length, 0)
  if (scope === 'edit' && kind !== 'link') assert.equal(removed.length, 1)

  const first = firstStep(s, plan)
  assert.ok(validScore(first))
  assert.deepEqual(first.axes, s.axes)
  if ((kind === 'continue' || kind === 'tail') && added.length > 1) {
    assert.deepEqual(first.notes, ordered([...s.notes, added[0]]))
  } else assert.deepEqual(first, next)
}

function search({ id, s, goal, scope, limits: custom, check }) {
  assert.ok(validScore(s, true), id)
  const original = clone([s, goal])
  const limits = { ...standard, ...custom }
  const found = findSteps(s, goal, limits, scope)
  const seen = new Set()
  let replayed = false
  const choices = found.choices.map((plan, i) => {
    const { kind, next, added, result } = plan
    checkEdit(s, scope, plan)
    const cost = counts(next)
    assert.ok(cost.total <= limits.maxGates && cost.two <= limits.maxTwo && cost.depth <= limits.maxDepth)
    if (scope !== 'dial') {
      assert.ok(!seen.has(asKey(next)))
      seen.add(asKey(next))
    }
    const program = compileDirect(next)
    if (check && i === 0) {
      verify(next, program)
      const report = clone(moveReport(s, goal, limits, scope, plan))
      assert.deepEqual(clone(replayMove(report)), report)
      replayed = true
    }
    if (plan.curve) {
      // Refit an inserted gate in its new context, including any fixed tail.
      const rotation = added.find((g) => rotary(g.op))
      assert.ok(rotation)
      const index = ordered(next.notes).findIndex((g) => slot(g) === slot(rotation))
      const curve = rotationCurve(next, goal, index)
      for (const key of ['peak', 'average', 'sine', 'cosine']) near(curve[key], plan.curve[key])
    }
    return { kind, next, added, result, cost, layout: program.layout }
  })
  assert.deepEqual([s, goal], original)
  return { id, choices, before: found.before, attempts: found.attempts, replayed }
}

const { sweeps, searches, grid } = JSON.parse(readFileSync(0, 'utf8'))
console.log(JSON.stringify({ node: process.version }))
for (const item of sweeps) console.log(JSON.stringify(sweep(item, grid)))
for (const item of searches) console.log(JSON.stringify(search(item)))
