import assert from 'node:assert/strict'
import test from 'node:test'
import { Instrument, position, rateHz, chords, render, voices, wav } from '../src/composer/music.ts'
import { starter } from '../src/composer/targets.ts'
import { beat, blank, score } from '../src/composer/score.ts'
import { initial, state } from '../src/composer/wave.ts'

const bits = (x, from, to) => Buffer.from(x, from, to - from).toString('ascii')
const energy = (channel) => channel.reduce((y, x) => y + x * x, 0)
const size = (channel) => channel.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
const recording = (s) => wav(render(s, 104, 'wave'))
test('a local stereo export is a reproducible single loop including empty bars', () => {
  const s = starter(),
    a = render(s, 104, 'blend'),
    b = wav(a),
    view = new DataView(b)
  assert.equal(bits(b, 0, 4), 'RIFF')
  assert.equal(bits(b, 8, 16), 'WAVEfmt ')
  assert.equal(bits(b, 36, 40), 'data')
  assert.equal(view.getUint32(4, true), b.byteLength - 8)
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 2)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getUint32(24, true), rateHz)
  assert.equal(view.getUint32(28, true), 4 * rateHz)
  assert.equal(view.getUint32(40, true), 4 * Math.round((rateHz * s.steps * 60) / 104))
  assert.deepEqual(b, wav(render(s, 104, 'blend')))
  assert.notDeepEqual(a.left, a.right)
  for (const v of [a.left, a.right]) {
    assert.ok(size(v) < 0.98 && size(v) > 0.12)
    assert.equal(v[0], 0)
    assert.equal(v.at(-1), 0)
  }
  for (let k = 0; k < a.samples; k += 61) {
    assert.equal(view.getInt16(44 + k * 4, true), Math.round(a.left[k] * 32767) || 0)
    assert.equal(view.getInt16(46 + k * 4, true), Math.round(a.right[k] * 32767) || 0)
  }
})
test('the pitch bank ignores global phase and distinguishes signed relative phases and basis changes', () => {
  const plus = score(1, [beat('H', 0, 0), beat('S', 0, 1)])
  const minus = score(1, [beat('H', 0, 0), beat('SDG', 0, 1)])
  const equivalent = score(1, [beat('H', 0, 0), beat('RZ', 0, 1, -1, 90)])
  assert.deepEqual(recording(plus), recording(equivalent))
  assert.notDeepEqual(recording(plus), recording(minus))
  assert.notDeepEqual(recording(plus), recording({ ...plus, axes: ['Y'] }))
  assert.equal(voices(state(plus))[1].phase, 90)
  assert.equal(voices(state(minus))[1].phase, -90)
  assert.equal(voices(initial(3))[0].f, 146.8323839587038)
  const dense = score(
    6,
    Array.from({ length: 6 }, (_, q) => beat('H', q, 0)),
  )
  const top = voices(state(dense))
  assert.deepEqual(
    top.map((x) => x.i),
    [0, 1, 2, 3, 4, 5, 6, 7],
  )
  assert.ok(top.every((x) => x.p === 1 / 64 && x.gain === 1 / 8))
})
test('a gate-only track has silence on empty beats and skips unconnected drafts', () => {
  const linked = score(2, [beat('H', 0, 1), beat('CX', 0, 3, 1)])
  const v = render(linked, 60, 'keys')
  assert.equal(energy(v.left.subarray(0, rateHz)), 0)
  assert.ok(energy(v.left.subarray(rateHz, rateHz * 2)) > 5)
  assert.equal(energy(v.left.subarray(rateHz * 2, rateHz * 3)), 0)
  assert.equal(chords(linked)[3].keys[0].partner, 1)
  const draft = score(2, [beat('CX', 0, 1)])
  assert.equal(energy(render(draft, 180, 'keys').left), 0)
  assert.deepEqual(recording(draft), recording(blank(2)))
})
test('clock position survives stutters, pause offsets, and wrapping at the final frame', () => {
  assert.equal(position(0.25, 1, 4, true), 0.5)
  assert.equal(position(0.25, 3, 4, false), 1)
  assert.equal(position(0.25, 3, 4, true), 0)
  assert.equal(position(0.25, 305, 4, true), 0.5)
  const player = new Instrument(),
    s = starter()
  const a = player.get(s, 48, 'blend')
  assert.equal(a, player.get(s, 48, 'blend'))
  assert.equal(player.get({ ...s, steps: 64 }, 48, 'blend').seconds, 80)
  assert.notEqual(player.get(s, 180, 'blend'), a)
  assert.notEqual(player.get(s, 180, 'keys'), a)
  for (const bad of [0, 47, 99.1, 181, NaN, Infinity]) assert.throws(() => render(s, bad, 'keys'))
  assert.throws(() => render(s, 60, 'prototype'))
  assert.throws(() => render({ ...s, steps: 2048 }, 60, 'wave'))
})
