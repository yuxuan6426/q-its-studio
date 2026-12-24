import assert from 'node:assert/strict'
import test from 'node:test'
import { beat, blank, score } from '../src/composer/score.ts'
import { compileDirect, fromRaw, traceDirect, verify } from '../src/composer/compiler.ts'
import { buildTrace, decode, nativeAxes } from '../src/composer/trace.ts'

const indices = (n) => Array.from({ length: n }, (_, i) => i)
const bits = (x, n) => x.toString(2).padStart(n, '0')
const direct = (s) => verify(s, compileDirect(s))
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-11, `${x} differs from ${y}`)
function vector(a, b) {
  assert.equal(a.length, b.length)
  b.forEach((v, i) => near(a[i], v))
}

// Physical QCIS is numbered in source order. A later gate touching a disjoint
// wire can run in the first layer. All marginals refer to physical positions.
test('the pulse tape packs independent gates while a CZ phase becomes visible only after rotation', () => {
  const s = score(3, [
    beat('RY', 0, 0, -1, 90),
    beat('CZ', 0, 2, 1),
    beat('RY', 0, 3, -1, -90),
    beat('X', 2, 4),
  ])
  const path = [20, 26, 21],
    v = direct(s)
  for (let input = 0; input < 8; input++) {
    const { layers, all, lines, readings } = buildTrace(v, path, input)
    const [a, b, c] = indices(3).map((i) => (input >> i) & 1)
    assert.deepEqual(lines, [
      'Y2P Q20',
      'CZ Q20 Q26',
      'Y2M Q20',
      'X2P Q21',
      'X2P Q21',
      'M Q20',
      'M Q21',
      'M Q26',
    ])
    assert.deepEqual(
      all.map((p) => p.layer),
      [1, 2, 3, 1, 2],
    )
    assert.deepEqual(
      layers.map((l) => l.pulses.map((p) => p.index)),
      [[], [0, 3], [1, 4], [2]],
    )
    vector(layers[0].ones, [a, b, c])
    vector(layers[1].ones, [0.5, b, 0.5])
    vector(layers[2].ones, [0.5, b, 1 - c])
    vector(layers[3].ones, [a ^ b, b, 1 - c])
    const logical = (a ^ b) + 2 * b + 4 * (1 - c),
      raw = (a ^ b) + 2 * (1 - c) + 4 * b
    assert.equal(readings[logical].raw, raw)
    vector(
      readings.map((r) => r.p),
      indices(8).map((i) => Number(i === logical)),
    )
  }
})

test('virtual exchange, chain routing, controlled phase, basis rotation and idle padding have distinct origins', () => {
  const s = score(
    5,
    [beat('SWAP', 0, 0, 3), beat('CX', 3, 2, 0), beat('CP', 0, 3, 1, -45.5), beat('RZ', 2, 5, -1, 360)],
    ['X', 'Z', 'Y', 'Z', 'Z'],
  )
  const saved = structuredClone(s)
  const { program, origins } = traceDirect(s)
  assert.deepEqual(s, saved)
  assert.deepEqual(program, compileDirect(s))
  assert.deepEqual(
    origins.map((o) => [o.kind, o.operation?.op ?? null, o.start, o.stop, o.routing]),
    [
      ['logical', 'SWAP', 0, 0, 0],
      ['logical', 'CX', 0, 21, 18],
      ['logical', 'CP', 21, 48, 18],
      ['logical', 'RZ', 48, 48, 0],
      ['readout', 'RY', 48, 49, 0],
      ['readout', 'RX', 49, 50, 0],
      ['idle', null, 50, 52, 0],
    ],
  )
  assert.deepEqual(
    origins.slice(0, 4).map((o) => o.operation),
    s.notes,
  )
  assert.deepEqual(
    origins.slice(4).map((o) => o.operation),
    [beat('RY', 0, s.steps, -1, -90), beat('RX', 2, s.steps, -1, 90), null],
  )
  assert.deepEqual(origins[0].before, [0, 1, 2, 3, 4])
  assert.deepEqual(origins[0].after, [3, 1, 2, 0, 4])
  assert.deepEqual(origins[1].after, [3, 0, 1, 2, 4])
  assert.deepEqual(origins[2].after, [1, 0, 2, 3, 4])
  assert.deepEqual(program.layout, [1, 0, 2, 3, 4])
  origins.forEach((o, i) => {
    if (i) assert.deepEqual(o.before, origins[i - 1].after)
    if (i >= 3) assert.deepEqual(o.after, o.before)
  })
  assert.deepEqual(program.gates.slice(48), [
    ['Y2M', 1, 0],
    ['X2P', 2, 0],
    ['Y2P', 4, 0],
    ['Y2M', 4, 0],
  ])
  const phase = program.gates.slice(39, 48).filter((g) => g[0] === 'RZ')
  assert.deepEqual(
    phase.map((g) => g[1]),
    [1, 0, 0],
  )
  vector(
    phase.map((g) => g[2]),
    [-22.75, -22.75, 22.75].map((x) => (x * Math.PI) / 180),
  )
  near(verify(s, program).error, 0)
})

test('signed RZ changes phase before a final Y-basis measurement turns it into a population', () => {
  for (const deg of [-720, -225, -90, 0, 45, 90, 360, 719.25]) {
    const s = score(1, [beat('H', 0, 0), beat('RZ', 0, 1, -1, deg)], ['Y'])
    const v = direct(s)
    for (const input of [0, 1]) {
      const t = buildTrace(v, [19], input)
      near(t.layers.at(-2).ones[0], 0.5)
      const expected = (1 - (1 - 2 * input) * Math.sin((deg * Math.PI) / 180)) / 2
      near(t.layers.at(-1).ones[0], expected)
      vector(
        t.readings.map((r) => r.p),
        [1 - expected, expected],
      )
    }
  }
})

const paths = [
  [19],
  [37, 31],
  [20, 26, 21],
  [30, 36, 31, 37],
  [21, 26, 32, 37, 31],
  [20, 14, 21, 26, 32, 37],
]
function* permutations(items) {
  if (!items.length) {
    yield []
    return
  }
  for (const q of items) for (const tail of permutations(items.filter((i) => i !== q))) yield [q, ...tail]
}

// Read a physical string from highest address to lowest. Lookup by physical label
// instead of using a bit permutation, so inverses and 3-cycles are distinguishable.
test('decode is a bijection for every final layout of one to six wires on nonmonotone paths', () => {
  for (const path of paths) {
    const n = path.length
    const addresses = path.toSorted((a, b) => b - a)
    const rawWords = indices(1 << n).map((i) => bits(i, n))
    const base = compileDirect(blank(n))
    assert.deepEqual(
      nativeAxes(path),
      path.map((q) => n - 1 - addresses.indexOf(q)),
    )
    for (const layout of permutations(indices(n))) {
      const program = { ...base, layout }
      const columns = layout.toReversed().map((q) => addresses.indexOf(path[q]))
      const logical = rawWords.map((raw, i) => {
        const expected = parseInt(columns.map((j) => raw[j]).join(''), 2)
        assert.equal(decode(i, program, path), expected)
        return expected
      })
      assert.equal(new Set(logical).size, 1 << n)
      assert.deepEqual(fromRaw(logical, program, path), indices(1 << n))
    }
  }
})

test('virtual swaps relabel outputs only. Idle pulses still act on the initial physical positions', () => {
  for (const path of paths) {
    const n = path.length
    const s = score(
      n,
      indices(n - 1).map((j) => beat('SWAP', j, j, j + 1)),
    )
    const v = direct(s)
    const saved = structuredClone(v)
    assert.equal(v.size, 2 * n)
    assert.equal(v.cz, 0)
    assert.equal(v.depth, 2)
    const addresses = path.toSorted((a, b) => b - a)
    for (const input of indices(1 << n)) {
      const x = bits(input, n)
      const target = x.at(-1) + x.slice(0, -1)
      const source = addresses.map((q) => x[n - 1 - path.indexOf(q)]).join('')
      const { layers, readings } = buildTrace(v, path, input)
      const initial = [...x].reverse().map(Number)
      vector(layers[0].ones, initial)
      vector(layers[1].ones, Array(n).fill(0.5))
      vector(layers[2].ones, initial)
      assert.deepEqual(
        readings.map((r) => r.logical),
        indices(1 << n),
      )
      assert.equal(readings.filter((r) => r.p > 1e-11).length, 1)
      const item = readings[parseInt(target, 2)]
      assert.equal(item.target, target)
      assert.equal(item.source, source)
      assert.equal(item.raw, parseInt(source, 2))
      near(item.p, 1)
    }
    assert.deepEqual(v, saved)
  }
})

test('parallel layers respect wire dependencies even for long chains with repeated routing', () => {
  const s = score(
    6,
    indices(64).map((i) => beat('CP', i % 6, i, (i + 3) % 6, 37.75)),
  )
  const v = direct(s)
  const t = buildTrace(v, paths.at(-1), 0b100001)
  assert.ok(v.size > 320)
  assert.equal(t.all.length, v.size)
  assert.equal(t.layers.length, v.depth + 1)
  const seen = new Set()
  const lastIndex = Array(6).fill(-1)
  t.layers.forEach(({ pulses, ones }, layer) => {
    const occupied = new Set()
    if (layer > 0) assert.ok(pulses.length > 0)
    for (const pulse of pulses) {
      const { gate, index } = pulse
      assert.equal(pulse.layer, layer)
      assert.equal(seen.has(index), false)
      seen.add(index)
      assert.deepEqual(gate, v.gates[index])
      assert.deepEqual(pulse, t.all[index])
      const wires = gate[0] === 'CZ' ? gate.slice(1) : [gate[1]]
      for (const q of wires) {
        assert.ok(index > lastIndex[q])
        assert.equal(occupied.has(q), false)
        occupied.add(q)
        lastIndex[q] = index
      }
    }
    assert.ok(ones.every((p) => p >= -1e-12 && p <= 1 + 1e-12))
  })
  assert.equal(seen.size, v.size)
  near(t.readings[0b100001].p, 1)
})

test('invalid read words, paths, layouts, incomplete operations and stale depth are rejected', () => {
  const v = direct(blank(2))
  const valid = [0, 1]
  const sparse = [0, ,]
  for (const input of [-1, 4, 0.1, Infinity, NaN, '1', null]) {
    assert.throws(() => buildTrace(v, valid, input))
    assert.throws(() => decode(input, v, valid))
  }
  for (const path of [[], [0], [0, 0], [3, 65], [0, 66], [1, 2, 3], sparse]) {
    assert.throws(() => buildTrace(v, path))
    assert.throws(() => decode(0, v, path))
  }
  for (const layout of [[], [1], [1, 1], [0, 2], [1, 0, 2], sparse]) {
    assert.throws(() => buildTrace({ ...v, layout }, valid))
    assert.throws(() => decode(0, { ...v, layout }, valid))
  }
  for (const n of [0, 7]) {
    const bad = {
      ...v,
      layout: indices(n),
      gates: indices(n).map((i) => ['X2P', i, 0]),
      depth: n ? 1 : 0,
    }
    assert.throws(() => buildTrace(bad, indices(n)))
    assert.throws(() => decode(0, bad, indices(n)))
  }
  assert.throws(() => buildTrace({ ...v, depth: v.depth + 1 }, valid))
  assert.throws(() => buildTrace({ ...v, gates: [['CZ', 0, 0]] }, valid))
  assert.throws(() => traceDirect(score(2, [beat('CX', 1, 0)])))
  assert.throws(() => traceDirect({ ...blank(2), axes: ['Z', ,] }))
})

// Fixed result of tools/compile_score.py:qiskit_program (2.6.3, seed 23).
// No Python dependency in the normal test suite. The two virtual SWAPs make
// a three-cycle, and the physical address chain is itself out of order.
test('an optimized Qiskit replay retains unequal branch weights under both output permutations', () => {
  const s = score(3, [
    beat('RY', 1, 0, -1, 45),
    beat('CX', 1, 1, 2),
    beat('SWAP', 2, 2, 0),
    beat('SWAP', 0, 3, 1),
  ])
  const v = verify(s, {
    engine: 'qiskit',
    layout: [1, 2, 0],
    gates: [
      ['X2P', 1, 0],
      ['RZ', 1, (-3 * Math.PI) / 4],
      ['X2P', 1, 0],
      ['RZ', 1, -Math.PI],
      ['RZ', 2, Math.PI / 2],
      ['X2P', 2, 0],
      ['RZ', 2, Math.PI],
      ['CZ', 1, 2],
      ['X2P', 2, 0],
      ['RZ', 2, Math.PI / 2],
      ['Y2P', 0, 0],
      ['Y2M', 0, 0],
    ],
  })
  for (const input of indices(8)) {
    const [a, b, c] = indices(3).map((i) => (input >> i) & 1)
    const { readings, layers } = buildTrace(v, [20, 26, 21], input)
    const high = (2 + Math.SQRT2) / 4
    const p1 = b ? high : 1 - high
    vector(layers.at(-1).ones, [a, p1, c ? 1 - p1 : p1])
    assert.equal(readings.filter((r) => r.p > 1e-12).length, 2)
    for (const branch of [0, 1]) {
      const logical = 4 * a + 2 * (c ^ branch) + branch
      const raw = 4 * branch + 2 * (c ^ branch) + a
      assert.equal(readings[logical].raw, raw)
      near(readings[logical].p, branch === b ? high : 1 - high)
    }
  }
})
