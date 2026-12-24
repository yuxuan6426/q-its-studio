import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bell,
  bloch,
  compile,
  concurrence,
  confuse,
  corr,
  design,
  fromKey,
  gate,
  ideal,
  ket,
  maxGates,
  nativeLine,
  parsePrep,
  prep,
  probs,
  sample,
  total,
  validDesign,
  wilson,
  zz,
} from '../src/lab/engine.ts'
import {
  adjust,
  allRows,
  chsh,
  controls,
  countId,
  data,
  findBatch,
  fringe,
  fullLine,
  getBatch,
  groups,
  line,
  noisy,
  physical,
  screening,
  sim,
  status,
  tomography,
  volume,
  witness,
} from '../src/lab/evidence.ts'
import {
  axesFor,
  bases,
  batchInformation,
  cnot,
  decide,
  grade,
  information,
  mysteries,
  newGame,
  observe,
  play,
  validGame,
} from '../src/lab/challenges.ts'

function close(actual, expected, tolerance = 1e-11) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should be near ${expected}`)
}
function vector(actual, expected) {
  assert.equal(actual.length, expected.length)
  actual.forEach((p, i) => close(p, expected[i]))
}
const radians = (degrees) => (degrees * Math.PI) / 180

test('all returned circuits recompile on the declared physical pair and retain their shots', () => {
  assert.equal(groups.length, 30)
  assert.equal(allRows.length, 156)
  assert.equal(new Set(allRows.map(countId)).size, allRows.length)
  assert.equal(volume(allRows), 74240)
  assert.equal(physical.length, 95)
  assert.equal(volume(physical), 45568)
  for (const { batch, row } of allRows) {
    assert.equal(batch.calibration, 'disabled')
    assert.deepEqual(
      batch.readout,
      batch.backend === noisy
        ? [
            [4, 12],
            [6, 16],
          ]
        : null,
    )
    assert.equal(total(row.counts), batch.shots)
    assert.equal(row.qcis, compile(fromKey(row.key), batch.pair))
    assert.deepEqual(
      row.qcis.split('\n').slice(-2),
      batch.pair.map((q) => 'M Q' + q),
    )
  }
  assert.equal(data.failed.length, 1)
  assert.equal(data.failed[0].keys.length, 4)
  assert.equal(findBatch('21-26', 'pair'), undefined)
  assert.throws(() => getBatch('21-26', 'pair'))
})

test('q1 q0 labels, first active wire and idle wire padding are distinct', () => {
  vector(ideal(prep('01')), [0, 1, 0, 0])
  vector(ideal(prep('10')), [0, 0, 1, 0])
  const d = design([gate('Y2P', 1), gate('Y2P', 1)])
  assert.equal(compile(d, [20, 26]), 'Y2P Q26\nY2P Q26\nY2P Q20\nY2M Q20\nM Q20\nM Q26')
  vector(ideal(d), [0, 0, 1, 0])
  assert.equal(d.gates.length, 2)
  vector(ideal(design([])), [1, 0, 0, 0])
  vector(ideal(prep('0+', axesFor('ZX'))), [1, 0, 0, 0])
  vector(ideal(prep('0+', axesFor('XZ'))), [0.25, 0.25, 0.25, 0.25])
})

test('native RZ round-trips every signed degree and preserves both quadratures', () => {
  for (let angle = -360; angle <= 360; angle++) {
    const rz = gate('RZ', 1, angle)
    assert.deepEqual(parsePrep(nativeLine(rz)), [rz])
    const d = bell(angle, [90, 'Y'])
    close(corr(ideal(d)), Math.sin(radians(angle)))
    close(corr(ideal(bell(angle, ['Y', 'Y']))), -Math.cos(radians(angle)))
    const state = ket(d.gates)
    close(concurrence(state), 1)
    for (const q of [0, 1]) vector(bloch(state, q), [0, 0, 0])
  }
  for (let a = -180; a <= 180; a++) {
    const b = (((a + 180) * 37) % 361) - 180
    close(corr(ideal(bell(0, [a, b]))), Math.cos(radians(a - b)))
    close(corr(ideal(bell(180, [a, b]))), Math.cos(radians(a + b)))
  }
})

test('editor and compiler enforce wire, basis, angle, arity and depth limits', () => {
  assert.deepEqual(parsePrep('  y2p q0  # prep\r\ncz q1 q0'), [gate('Y2P'), gate('CZ')])
  for (const program of [
    'M Q1',
    'CZ Q0 Q0',
    'X2P Q2',
    'RZ Q1',
    'RZ Q0 0.5',
    'RZ Q1 6.3006385997',
    'CZ Q0 Q1# body\nM Q0',
    'Y2P Q1 0',
    'RESET Q0',
    '#'.repeat(2049),
    'X2P Q1\n'.repeat(maxGates + 1),
  ])
    assert.throws(() => parsePrep(program))
  assert.equal(parsePrep('Y2P Q0\n'.repeat(maxGates)).length, maxGates)
  for (const d of [
    design([['CZ', 1, 0]]),
    design([['Y2P', 0, 1]]),
    design([['RZ', 0, -361]]),
    design([['RZ', 1, NaN]]),
    design([['RZ', 1, 0.5]]),
    design([], ['X', 'Y']),
    design([], [-181, 0]),
    design([], ['Y']),
    design(Array(maxGates + 1).fill(gate('CZ'))),
    { ...design([]), other: true },
  ]) {
    assert.equal(validDesign(d), false)
    assert.throws(() => compile(d))
  }
  for (const wires of [[1, 1], [1, -1], [1, 2.5], [1000, 1], [0]])
    assert.throws(() => compile(design([]), wires))
})

test('independent asymmetric readout flips and the two uint32 seed boundaries', () => {
  // A shared 10% false-positive and 30% false-negative channel on input 01.
  vector(confuse([0, 1, 0, 0], [10, 30]), [0.27, 0.63, 0.03, 0.07])
  const p = [0.125, 0.375, 0.0625, 0.4375]
  assert.deepEqual(sample(p, 64, 0), [9, 30, 5, 20])
  assert.deepEqual(sample(p, 64, 0xffffffff), [5, 26, 5, 28])
  assert.deepEqual(sample([0, 0, 1, 0], 8192, 1), [0, 0, 8192, 0])
  for (const bad of [
    [0.5, 0.5],
    [1, 0, 0, 0, 0],
    [0, 0, 0, 0],
    [NaN, 0, 1, 0],
    [0.5, -0.01, 0.51, 0],
  ])
    assert.throws(() => sample(bad, 64, 0))
  for (const [n, seed] of [
    [0, 0],
    [8193, 0],
    [2.5, 0],
    [2, -1],
    [2, 2 ** 32],
    [2, 0.5],
  ])
    assert.throws(() => sample(p, n, seed))
})

test('of 820 words up to three quarter-turns or CZ, four match CNOT bits and only one preserves phase', () => {
  const alphabet = ['X2P', 'X2M', 'Y2P', 'Y2M'].flatMap((g) => [gate(g), gate(g, 1)]).concat([gate('CZ')])
  const matches = []
  let words = 0
  function visit(gates) {
    words++
    const result = grade(3, design(gates))
    if (result.tests.every((r) => r.probabilities)) matches.push({ gates, result })
    else assert.equal(result.correct, false)
    if (gates.length < 3) for (const g of alphabet) visit([...gates, g])
  }
  visit([])
  assert.equal(words, 820)
  assert.equal(matches.length, 4)
  assert.deepEqual(
    matches.filter((t) => t.result.correct).map((t) => t.gates),
    [cnot(0)],
  )
  vector(
    matches.map((t) => t.result.fidelity).sort((a, b) => a - b),
    [0, 0.25, 0.25, 1],
  )
  const reversed = grade(3, design([...cnot(0)].reverse()))
  assert.equal(reversed.correct, false)
  for (const row of reversed.tests) close(row.overlap, 1)
  close(reversed.fidelity, 0)
  const tooLong = grade(3, design([gate('RZ', 0, 360), ...cnot(0)]))
  close(tooLong.fidelity, 1)
  assert.equal(tooLong.within, false)
  assert.equal(tooLong.correct, false)
})

test('state goals use relative phase and channel goals apply to all inputs independent of the display basis', () => {
  const swap = [...cnot(0), ...cnot(1), ...cnot(0)]
  const decode = [...cnot(0), gate('Y2M')]
  const solutions = [[gate('Y2P')], bell(180).gates, bell(90).gates, cnot(0), swap, decode]
  for (const [task, gates] of solutions.entries()) {
    const result = grade(task, design(gates, ['Y', -81]))
    assert.equal(result.tests.length, task < 3 ? 1 : 4)
    assert.equal(result.correct, true)
    close(result.fidelity, 1)
  }
  close(grade(0, design([gate('Y2M')])).fidelity, 0)
  close(grade(1, bell(0, zz)).fidelity, 0)
  close(grade(2, bell(-90, zz)).fidelity, 0)
  for (let i = 0; i < 4; i++) {
    const j = 2 * (i % 2) + (i >> 1)
    vector(
      probs(ket(swap, i)),
      [0, 1, 2, 3].map((v) => Number(v === j)),
    )
  }
  assert.throws(() => grade(-1, design([])))
  assert.throws(() => grade(6, design([])))
})

test('blind hypotheses that coincide at ZZ separate at XX, XY or ZX', () => {
  const p = (level, option, basis) => mysteries[level].options[option].p(axesFor(basis))
  for (const i of [0, 1, 2]) vector(p(1, i, 'ZZ'), [0.5, 0, 0, 0.5])
  vector(
    [0, 1, 2].map((i) => corr(p(1, i, 'XX'))),
    [1, 0, -1],
  )
  vector(p(2, 1, 'XX'), p(2, 3, 'XX'))
  vector(
    [1, 3].map((i) => corr(p(2, i, 'XY'))),
    [1, -1],
  )
  for (const i of [0, 1, 2]) vector(p(3, i, 'ZZ'), [0.5, 0.5, 0, 0])
  vector(
    [0, 1, 2].map((i) => p(3, i, 'ZX')[0]),
    [1, 0.5, 0],
  )
})

test('blind budget, hidden target, repeated settings and posterior threshold survive replay', () => {
  const start = newGame(0, 0)
  assert.equal(decide(start, 1), start)
  assert.equal(observe(start, 'XXZ'), start)
  const once = observe(start, 'ZZ')
  assert.equal(play(once).target, null)
  const costly = observe(observe(once, 'ZZ'), 'ZZ')
  assert.equal(observe(costly, 'XX'), costly)
  const lucky = play(decide(costly, 1))
  assert.equal(lucky.correct, true)
  assert.equal(lucky.solved, false)
  close(lucky.weights[1], 0.5)
  const done = decide(observe(once, 'XX'), 1)
  assert.equal(play(done).solved, true)
  assert.equal(observe(done, 'YY'), done)
  assert.equal(decide(done, 0), done)
  assert.deepEqual(play(done), play(structuredClone(done)))
  for (const bad of [
    { pick: 1 },
    { level: 4 },
    { path: ['X'] },
    { path: Array(4).fill('XX') },
    { seed: -1 },
  ]) {
    const g = { ...start, ...bad }
    assert.equal(validGame(g), false)
    assert.throws(() => play(g))
  }
})

test('one round can add less than shots times the one-outcome information and an observation may raise entropy', () => {
  for (const model of mysteries) {
    const uniform = model.options.map(() => 1 / model.options.length)
    const resolved = model.options.map((_, i) => Number(i === 0))
    for (const b of bases) {
      const one = information(model, uniform, b)
      const round = batchInformation(model, uniform, b)
      close(batchInformation({ ...model, shots: 1 }, uniform, b), one)
      close(batchInformation(model, resolved, b), 0)
      assert.ok(
        round >= one - 1e-12 && round <= Math.min(Math.log2(uniform.length), model.shots * one) + 1e-12,
      )
    }
  }
  const m = mysteries[1],
    w = [1 / 3, 1 / 3, 1 / 3]
  close(batchInformation(m, w, 'ZZ'), 0)
  assert.ok(batchInformation(m, w, 'XX') < m.shots * information(m, w, 'XX') - 0.1)
  const q = play({ ...newGame(1, 1), path: ['XX', 'YY', 'XX', 'YY'] })
  assert.ok(q.history[1].change < -0.1)
})

test('the gate at Wilson 0.80 admits 218 out of 256 and rejects 217, with no substitution for failed pairs', () => {
  const fixture = structuredClone(getBatch('1-7', 'control'))
  assert.equal(fixture.shots, 256)
  for (const successes of [217, 218]) {
    fixture.entries[0].counts = [successes, 256 - successes, 0, 0]
    assert.equal(screening(fixture).pass, successes === 218)
    assert.equal(wilson(successes, 256)[0] > 0.8, successes === 218)
  }
  assert.deepEqual(
    controls
      .filter((b) => screening(b).pass)
      .map(line)
      .sort(),
    ['1-7', '20-26', '21-26'],
  )
  assert.equal(status(getBatch('21-26', 'control')), '关联运行失败')
  assert.throws(() => screening(getBatch(fullLine, 'pair')))
})

test('changing only the 360-degree repeat cannot move a fit or its residual', () => {
  for (const id of [sim, fullLine])
    for (const stage of ['fringe', 'ramsey']) {
      const batch = structuredClone(getBatch(id, stage))
      const before = fringe(batch)
      batch.entries.at(-1).counts = [0, batch.shots, 0, 0]
      const after = fringe(batch)
      assert.notEqual(after.repeat, before.repeat)
      for (const name of ['center', 'amplitude', 'peak', 'rms']) close(before[name], after[name])
      for (let angle = 0; angle <= 360; angle++) close(before.fit(angle), after.fit(angle))
      batch.entries.reverse()
      assert.throws(() => fringe(batch))
    }
})

test('two-setting witness and four-setting CHSH preserve signs and conservative bounds', () => {
  for (const positive of [false, true]) {
    const simulated = witness(getBatch(sim, 'pair'), positive)
    const actual = witness(getBatch(fullLine, 'pair'), positive)
    close(simulated.score, 2)
    close(simulated.lower, 1.759919302, 1e-9)
    assert.ok(actual.lower < 1)
  }
  const batch = structuredClone(getBatch(sim, 'angles'))
  const [a, b, c, d] = batch.entries.map((e) => corr(ideal(fromKey(e.key))))
  close(a + b + c - d, 2 * Math.SQRT2)
  const simulated = chsh(batch),
    actual = chsh(getBatch(fullLine, 'angles'))
  close(simulated.S, 2.83203125)
  assert.ok(simulated.S - simulated.margin > 2)
  close(actual.S, -0.53515625)
  assert.ok(Math.abs(actual.S) + actual.margin < 2)
  batch.entries.reverse()
  assert.throws(() => chsh(batch))
})

test('linear tomography retains nonphysical finite-sample eigenvalues even at unit Bell overlap', () => {
  const simulated = tomography(getBatch(sim, 'pauli'))
  const actual = tomography(getBatch(fullLine, 'pauli'))
  for (const result of [simulated, actual]) {
    assert.equal(result.physical, false)
    close(total(result.eigen), 1)
  }
  close(simulated.eigen[0], -0.02237311, 1e-9)
  close(actual.eigen[0], -0.013563646, 1e-9)
  assert.ok(simulated.purity > 1)
  close(simulated.overlap, 1)
  const fixture = structuredClone(getBatch(sim, 'pauli'))
  for (const e of fixture.entries) {
    const axes = e.key.split('.').at(-1)
    const sign = axes === 'YY' ? -1 : axes === 'XX' || axes === 'ZZ' ? 1 : 0
    e.counts = [1, -1, -1, 1].map((z) => (fixture.shots * (1 + z * sign)) / 4)
  }
  const exact = tomography(fixture)
  assert.equal(exact.physical, true)
  vector(exact.eigen, [0, 0, 0, 1])
  close(exact.purity, 1)
  close(exact.overlap, 1)
  fixture.entries.pop()
  assert.throws(() => tomography(fixture))
})

test('assignment correction uses earlier controls, stays on the simplex and can worsen a held case', () => {
  for (const id of [noisy, fullLine]) {
    const control = structuredClone(getBatch(id, 'control')),
      held = getBatch(id, 'held')
    assert.ok(Date.parse(control.received) < Date.parse(held.submitted))
    const results = held.entries.map((row) => adjust(control, row))
    for (const q of results) {
      assert.equal(q.converged, true)
      assert.ok(q.solution.every((p) => p >= 0 && p <= 1))
      close(total(q.solution), 1)
    }
    assert.equal(results.filter((q) => q.after < q.before).length, id === noisy ? 6 : 5)
    if (id === fullLine) {
      const i = held.entries.findIndex((r) => r.key === 'bell.0.XX')
      close(results[i].before, 0.513671875)
      close(results[i].after, 0.541616876, 1e-9)
      assert.ok(results[i].after > results[i].before)
    }
    control.entries.reverse()
    assert.throws(() => adjust(control, held.entries[0]))
  }
})
