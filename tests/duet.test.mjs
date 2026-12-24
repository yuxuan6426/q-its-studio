import { test } from 'node:test'
import assert from 'node:assert/strict'
import { duet } from '../src/composer/duet.ts'
import { beat, blank, score } from '../src/composer/score.ts'
import { starter } from '../src/composer/targets.ts'
import { simplify } from '../src/composer/wave.ts'

test('duet · a phase mark can precede the first visible probability change', () => {
  const left = score(1, [beat('H', 0, 0), beat('H', 0, 3)], ['Z'], 5)
  const right = score(1, [beat('H', 0, 0), beat('Z', 0, 1), beat('H', 0, 3)], ['Z'], 4)
  const d = duet(left, right)
  assert.equal(d.steps, 5)
  assert.equal(d.gate, 2)
  assert.equal(d.state, 2)
  assert.equal(d.distribution, 4)
  assert.equal(d.frames.length, 6)
  assert.deepEqual(
    d.frames.map((t) => t.gates.map((g) => g.length)),
    [
      [0, 0],
      [1, 1],
      [0, 1],
      [0, 0],
      [1, 1],
      [0, 0],
    ],
  )
  assert.ok(d.frames[2].overlap < 1e-10 && d.frames[3].tv < 1e-10)
  assert.ok(d.frames[4].tv > 1 - 1e-10 && d.frames[5].tv > 1 - 1e-10)
  assert.equal(right.steps, 4)
  assert.equal(d.padded[1].steps, 5)
})
test('duet · distinguish path, input fidelity, readout and process, and never replace incomplete gates', () => {
  const quiet = blank(1)
  const invisible = duet(quiet, score(1, [beat('Z', 0, 1)]))
  assert.equal(invisible.gate, 2)
  assert.equal(invisible.state, null)
  assert.equal(invisible.distribution, null)
  assert.ok(invisible.process < 1e-12)
  const unreadable = duet(quiet, { ...quiet, axes: ['X'] })
  assert.equal(unreadable.process, null)
  assert.ok(unreadable.frames.every((t) => t.overlap === 1 && t.tv === null))
  const unrelated = duet(quiet, blank(2))
  assert.ok(unrelated.frames.every((t) => t.overlap === null && t.tv === null))
  const incomplete = score(2, [beat('CX', 0, 0, -1)])
  const d = duet(incomplete, blank(2))
  assert.equal(d.complete, false)
  assert.equal(d.process, null)
  assert.ok(d.frames.every((t) => t.overlap === null && t.tv === null))
  assert.equal(d.frames[1].gates[0][0].to, -1)
  assert.throws(() => duet(quiet, incomplete))
})
test('duet · the optimized version shares a final unitary even if intermediate readings differ', () => {
  const before = starter()
  const d = duet(before, simplify(before).score)
  assert.ok(d.process > 1 - 1e-10)
  assert.ok(d.gate >= 1 && d.state >= d.gate)
  assert.ok(d.frames.at(-1).overlap > 1 - 1e-9 && d.frames.at(-1).tv < 1e-10)
})

test('duet · structural gate equality and a stable small-angle threshold', () => {
  const a = score(1, [beat('RY', 0, 0, -1, 70)])
  const b = score(1, [{ op: 'RY', deg: 70, at: 0, to: -1, q: 0 }])
  assert.equal(duet(a, b).gate, null)
  const d = duet(score(1, [], ['X']), score(1, [beat('RY', 0, 0, -1, 0.001)], ['X']))
  assert.equal(d.state, 1)
  assert.equal(d.distribution, 1)
  assert.ok(d.frames[1].apart >= d.frames[1].tv - 1e-12)
})
