import assert from 'node:assert/strict'
import test from 'node:test'
import {
  fullLine,
  getBatch,
  noisy,
  pauliTerms,
  physicalProjection,
  sim,
  spectrum,
  tomography,
} from '../src/lab/evidence.ts'
import { angleSettings, chshSetup, conditionalOne, corrections } from '../src/lab/observables.ts'

function close(actual, expected, atol = 1e-11) {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= atol,
    `${actual} differs from ${expected} by more than ${atol}`,
  )
}
function vector(actual, expected, atol) {
  assert.equal(actual.length, expected.length)
  expected.forEach((v, i) => close(actual[i], v, atol))
}

const indices = [0, 1, 2, 3]
const sum = (a) => a.reduce((s, x) => s + x, 0)
const ascending = (values) => values.toSorted((a, b) => a - b)

// U = diagonal phases times a normalized 4-point DFT. Build U diag(w) U†
// directly so neither the eigenvalues nor the eigenvectors require a solver.
function rotated(w, phase) {
  return indices.map((i) =>
    indices.map((j) =>
      [Math.cos, Math.sin].map(
        (f) => sum(w.map((v, k) => v * f(((i - j) * k * Math.PI) / 2 + (i * i - j * j) * phase))) / 4,
      ),
    ),
  )
}

function checkDensity(input, result) {
  const { eigen, rho, distance, purity, overlap } = result
  assert.ok(eigen.every((x) => x >= 0))
  close(sum(eigen), 1)
  vector(spectrum(rho), eigen)
  close(sum(indices.map((i) => rho[i][i][0])), 1)
  for (const i of indices)
    for (const j of indices) {
      const [a, b] = rho[j][i]
      vector(rho[i][j], [a, -b])
    }
  const entries = rho.flat(2)
  const before = input.flat(2)
  close(distance, Math.hypot(...entries.map((x, k) => x - before[k])))
  close(purity, sum(entries.map((v) => v * v)))
  close(overlap, (rho[0][0][0] + rho[0][3][0] + rho[3][0][0] + rho[3][3][0]) / 2)
  const repeated = physicalProjection(rho)
  vector(repeated.rho.flat(2), entries)
  close(repeated.distance, 0)
}

test('Frobenius projection shifts active eigenvalues and preserves complex eigenspaces', () => {
  const cases = [
    [
      [0.9, -0.25, 0.3, 0.05],
      [0.8, 0, 0.2, 0],
    ], // discards a strictly positive eigenvalue
    [
      [-0.125, 0.25, 0.375, 0.5],
      [0, 5 / 24, 8 / 24, 11 / 24],
    ],
    [
      [-2, -2, -2, -2],
      [0.25, 0.25, 0.25, 0.25],
    ],
    [
      [0, 0, 0, 0],
      [0.25, 0.25, 0.25, 0.25],
    ],
    [
      [0, 0.5, 0.5, 0],
      [0, 0.5, 0.5, 0],
    ],
    [
      [0, 1, 0, 0],
      [0, 1, 0, 0],
    ],
  ]
  for (const d of [0, 1e-14, 1e-12, 1e-9, 1e-6]) {
    // Two levels straddle the simplex cutoff, including an exact tie.
    cases.push([
      [-0.25, 1 / 12 - d, 1 / 12 + d, 13 / 12],
      [0, 0, d / 2, 1 - d / 2],
    ])
  }
  for (const phase of [0, 0.371, 1.073])
    for (const [raw, projected] of cases) {
      const input = rotated(raw, phase)
      const copy = structuredClone(input)
      const result = physicalProjection(input)
      assert.deepEqual(input, copy)
      vector(spectrum(input), ascending(raw))
      vector(result.eigen, ascending(projected))
      vector(result.rho.flat(2), rotated(projected, phase).flat(2))
      checkDensity(input, result)
    }
})

// Act on the ket bits to get <i|P|j> without storing Pauli matrices.
// Y|0> = i|1>, Y|1> = -i|0>, the left letter acts on q1.
function factor(key, i, j) {
  let out = j,
    turns = 0
  for (const [pos, p] of [...key].entries()) {
    const mask = 2 >> pos
    const one = (j & mask) !== 0
    if (p === 'X' || p === 'Y') out ^= mask
    if (p === 'Z' && one) turns += 2
    if (p === 'Y') turns += one ? 3 : 1
  }
  return out === i
    ? [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ][turns % 4]
    : null
}

test('all 16 Pauli cells retain four contributing operators, including zero-valued expectations', () => {
  const axes = [...'IXYZ']
  const keys = axes.flatMap((a) => axes.map((b) => a + b))
  const ev = Object.fromEntries(keys.map((k, i) => [k, i === 0 ? 1 : (i - 7) / 8]))
  for (const i of indices)
    for (const j of indices) {
      const terms = pauliTerms(ev, i, j)
      const expected = keys.filter((k) => factor(k, i, j))
      assert.equal(terms.length, 4)
      assert.deepEqual(terms.map((t) => t.key).sort(), expected)
      for (const term of terms) {
        const f = factor(term.key, i, j)
        vector(term.factor, f, 0)
        close(term.value, ev[term.key], 0)
        vector(
          term.contribution,
          f.map((x) => (x * ev[term.key]) / 4),
          0,
        )
      }
    }
})

// Numeric anchors below are independently reproducible by running
// python tests/research_reference.py. The ordinary Node suite needs no NumPy.
test('nine-basis hardware and simulator fits project to different ranks without changing raw data', () => {
  for (const [id, levels, distance, purity, overlap] of [
    [
      fullLine,
      [0, 0.009718131805949, 0.048189277757071, 0.942092590436981],
      0.015661949538597,
      0.889955097532807,
      0.274302992853942,
    ],
    [
      sim,
      [0, 0, 0.009786870013253, 0.990213129986747],
      0.027064202679278,
      0.980617825622806,
      0.989263186562013,
    ],
  ]) {
    const batch = structuredClone(getBatch(id, 'pauli'))
    const linear = tomography(batch)
    const raw = structuredClone(linear.rho)
    const result = physicalProjection(linear.rho)
    assert.equal(linear.physical, false)
    assert.ok(spectrum(raw)[0] < -0.01)
    // The simulation has no 01 counts in ZZ, yet the three-context
    // marginals give a negative 01 diagonal. XY and YX set the phase.
    vector(raw[1][1], [id === sim ? -1 / 96 : 109 / 1024, 0])
    vector(raw[0][3], id === sim ? [1 / 2, 7 / 512] : [67 / 2048, -53 / 1024])
    vector(result.eigen, levels)
    vector([result.distance, result.purity, result.overlap], [distance, purity, overlap])
    checkDensity(raw, result)
    assert.deepEqual(linear.rho, raw)
    assert.deepEqual(batch, getBatch(id, 'pauli'))
  }
})

test('signed CHSH uses cos(a−b) at every integer degree and subtracts the fourth signed correlation', () => {
  const limit = 2 * Math.SQRT2
  assert.deepEqual(chshSetup, [45, -45, 0, 90])
  close(angleSettings(chshSetup).sum, limit)
  close(angleSettings([-135, 135, 0, 90]).sum, -limit)
  close(angleSettings([0, 0, 0, 0]).sum, 2)
  for (let x = -180; x <= 180; x++) {
    const settings = [x, -x, ((121 * (x + 180)) % 361) - 180, ((7 * (x + 180)) % 361) - 180]
    const [a, b, c, d] = settings
    const pairs = [
      [a, c],
      [a, d],
      [b, c],
      [b, d],
    ]
    const es = pairs.map(([l, r]) => Math.cos(((l - r) * Math.PI) / 180))
    const result = angleSettings(settings)
    assert.deepEqual(result.pairs, pairs)
    vector(result.es, es)
    close(result.sum, es[0] + es[1] + es[2] - es[3])
    assert.ok(Math.abs(result.sum) <= limit + 1e-12)
  }
  for (const bad of [
    [1, 2, 3],
    [1, 2, 3, 4, 5],
    Array(4),
    [45, , 0, 90],
    ...[-181, 181, 0.5, NaN, Infinity, '90', null].map((v) => [0, v, 0, 0]),
  ]) {
    assert.throws(() => angleSettings(bad))
  }
})

const keys = ['ctrl00.ZZ', 'ctrl01.ZZ', 'ctrl10.ZZ', 'ctrl11.ZZ', 'bell.180.ZZ', 'bell.0.XX']
const positiveMass = (a, b) => sum(a.map((x, k) => Math.max(0, x - b[k])))
test('all six held-out estimates mix probabilities and preserve the hardware XX regression', () => {
  for (const [id, tv] of [
    [fullLine, [0, 0, 0.160398682922488, 0.16146157655188, 0.517646616315817, 0.541616875695824]],
    [noisy, [0.013780048076814, 0, 0, 0.015795879041936, 0.028853097427391, 0.043178530497225]],
  ]) {
    const control = structuredClone(getBatch(id, 'control'))
    const held = structuredClone(getBatch(id, 'held'))
    const fits = corrections(control, held)
    assert.deepEqual(
      fits.map((r) => r.row.key),
      keys,
    )
    vector(
      fits.map((r) => r.error),
      tv,
      2e-9,
    )
    assert.equal(fits.filter((r) => r.after < r.before).length, id === fullLine ? 5 : 6)
    if (id === fullLine) {
      close(fits[5].before, 263 / 512)
      assert.ok(fits[5].after > fits[5].before)
    }
    for (const w of [0, 0.01, 0.23, 0.5, 0.99, 1]) {
      const results = corrections(control, held, w)
      assert.equal(results.length, 6)
      results.forEach((r, i) => {
        const p = held.entries[i].counts.map((v) => v / held.shots)
        const target = i < 4 ? indices.map((j) => Number(i === j)) : [0.5, 0, 0, 0.5]
        const mixed = p.map((x, j) => x + w * (fits[i].solution[j] - x))
        assert.equal(r.converged, true)
        vector(r.target, target)
        vector(r.raw, p)
        vector(r.estimate, mixed)
        assert.ok(r.estimate.every((x) => x >= 0))
        close(sum(r.estimate), 1)
        close(r.before, positiveMass(p, target))
        close(r.error, positiveMass(mixed, target))
        close(r.after, tv[i], 2e-9)
      })
    }
    assert.deepEqual(control, getBatch(id, 'control'))
    assert.deepEqual(held, getBatch(id, 'held'))
  }
})

// The XX endpoints lie on opposite sides of the target. Mixing endpoint
// distances would give a positive value even at the exact crossing.
test('interior correction weights can be better than both endpoints', () => {
  const control = structuredClone(getBatch(fullLine, 'control'))
  const held = structuredClone(getBatch(fullLine, 'held'))
  control.shots = held.shots = 100
  control.entries.forEach((e, i) => {
    e.counts = indices.map((j) => (i === j ? 100 : 0))
  })
  control.entries[3].counts = [40, 0, 0, 60]
  held.entries.forEach((e, i) => {
    e.counts = i < 4 ? [...control.entries[i].counts] : [60, 0, 0, 40]
  })
  const row = corrections(control, held, 3 / 8)[5]
  vector(row.solution, [1 / 3, 0, 0, 2 / 3], 2e-9)
  close(row.before, 0.1)
  close(row.after, 1 / 6, 2e-9)
  vector(row.estimate, [0.5, 0, 0, 0.5], 2e-9)
  close(row.error, 0, 2e-9)
})

test('conditional frequencies use the designated wire, two preparations and each batch shot count', () => {
  for (const [id, stage, total, q1, q0] of [
    [fullLine, 'control', 512, 28, 29],
    [fullLine, 'held', 1024, 212, 62],
    [noisy, 'control', 1024, 180, 134],
    [noisy, 'held', 1024, 167, 101],
  ]) {
    const b = structuredClone(getBatch(id, stage))
    for (const [left, n] of [
      [true, q1],
      [false, q0],
    ]) {
      const expected = { n, total, probability: n / total }
      assert.deepEqual(conditionalOne(b, left), expected)
      // Permute rows and make the two Bell probes maximally misleading.
      const shuffled = structuredClone(b)
      shuffled.entries.reverse()
      for (const e of shuffled.entries) if (e.key.startsWith('bell.')) e.counts = [b.shots, 0, 0, 0]
      assert.deepEqual(conditionalOne(shuffled, left), expected)
    }
  }
})

test('reject mismatched calibration sources, out-of-range weights and missing preparations', () => {
  const control = getBatch(fullLine, 'control')
  const held = getBatch(fullLine, 'held')
  for (const w of [-0.01, 1.01, NaN, Infinity, '0.5', null])
    assert.throws(() => corrections(control, held, w))
  assert.throws(() => corrections(control, getBatch(noisy, 'held')))
  assert.throws(() => corrections(control, { ...held, pair: [...held.pair].reverse() }))
  assert.throws(() => corrections(control, control))
  assert.throws(() => corrections(held, held))
  assert.throws(() => conditionalOne(getBatch(sim, 'pauli'), true))
  for (const left of [true, false])
    assert.throws(() => conditionalOne({ ...control, entries: control.entries.slice(0, 3) }, left))
})

test('the six fixed labels require all held rows in order and distinct conditional inputs', () => {
  const control = getBatch(fullLine, 'control')
  const held = getBatch(fullLine, 'held')
  const rows = held.entries
  for (const entries of [
    [],
    rows.slice(0, 5),
    [...rows, rows[0]],
    [...rows.slice(0, 5), rows[4]],
    [...rows].reverse(),
    [...rows.slice(0, 4), rows[5], rows[4]],
  ])
    assert.throws(() => corrections(control, { ...held, entries }))

  for (const left of [true, false]) {
    const input = left ? 2 : 1
    for (const [removed, duplicate] of [
      [input, 3],
      [3, input],
    ]) {
      const entries = rows.with(removed, rows[duplicate])
      assert.throws(() => conditionalOne({ ...held, entries }, left))
    }
  }
})
