import assert from 'node:assert/strict'
import test from 'node:test'
import {
  asKey,
  axisName,
  beat,
  blank,
  counts,
  findAt,
  linked,
  makeCompact,
  place,
  repair,
  resize,
  score,
  symbols,
  validScore,
  word,
} from '../src/composer/score.ts'
import {
  fidelity,
  flipNoise,
  localAxis,
  probabilities,
  processOverlap,
  sampleFrequencies,
  simplify,
  state,
  validBins,
} from '../src/composer/wave.ts'
import {
  bare,
  checkProgram,
  compileDirect,
  defaultPath,
  fromRaw,
  identity,
  maxNative,
  nativeCode,
  outputs,
  rankPrograms,
  validPath,
  verify,
} from '../src/composer/compiler.ts'
import { qasm, readText, textScore } from '../src/composer/text.ts'
import { asLogical, localRun, parseRun, runReport, validRun } from '../src/composer/records.ts'
import { compiler, compilerSettings, isCompileRequest } from '../server/compiler.mjs'

const near = (actual, expected, tol = 1e-10) =>
  assert.ok(Math.abs(actual - expected) < tol, `${actual} should be near ${expected}`)
function vector(actual, expected) {
  assert.equal(actual.length, expected.length)
  actual.forEach((x, i) => near(x, expected[i]))
}
const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
const ghz = (n) => score(n, [beat('H', 0, 0), ...series(n - 1, (i) => beat('CX', 0, i + 1, i + 1))])

test('one through six wires preserve all GHZ components, marginal purity and parity fringes', () => {
  for (let n = 1; n <= 6; n++) {
    const s = ghz(n)
    const v = state(s, false)
    const last = (1 << n) - 1
    vector(
      probabilities(v),
      series(1 << n, (i) => (i === 0 || i === last ? 0.5 : 0)),
    )
    for (let q = 0; q < n; q++) vector(localAxis(v, q), [n === 1 ? 1 : 0, 0, 0])
    for (const deg of [-720, -270, -45, 0, 143.75, 180, 360, 720]) {
      const d = score(n, [...s.notes, beat('RZ', n - 1, n, -1, deg)], Array(n).fill('X'))
      const parity = probabilities(state(d)).reduce(
        (a, p, k) => a + p * (-1) ** word(k, n).split('1').slice(1).length,
        0,
      )
      near(parity, Math.cos((deg * Math.PI) / 180))
      near(verify(d, compileDirect(d)).error, 0)
    }
  }
})

test('Q0 is the low bit, Y readout sees the sign of i and CP acts only on 11', () => {
  for (let n = 1; n <= 6; n++)
    for (let q = 0; q < n; q++) {
      const s = score(n, [beat('X', q, 0)])
      near(probabilities(state(s))[1 << q], 1)
      const axes = Array(n).fill('Z')
      axes[q] = 'Y'
      const plus = score(n, [beat('H', q, 0), beat('S', q, 1)], axes)
      near(probabilities(state(plus))[0], 1)
      const minus = score(n, [beat('H', q, 0), beat('SDG', q, 1)], axes)
      near(probabilities(state(minus))[1 << q], 1)
      vector(localAxis(state(plus, false), q), [0, 1, 0])
      assert.equal(axisName(plus)[n - 1 - q], 'Y')
    }
  const cp = score(2, [beat('CP', 1, 0, 0, 90)])
  for (let i = 0; i < 4; i++) {
    const v = state(cp, false, cp.steps, i)
    vector(v.slice(2 * i, 2 * i + 2), i === 3 ? [0, 1] : [1, 0])
  }
  near(processOverlap(cp, blank(2)), 0.625)
})

test('one phase across every input column rejects false CNOT and accepts global sign changes', () => {
  const a = score(2, [beat('CX', 0, 0, 1)])
  const b = score(2, [beat('RY', 1, 0, -1, 90), beat('CZ', 0, 1, 1), beat('RY', 1, 2, -1, -90)])
  for (let k = 0; k < 4; k++) {
    const u = state(a, false, a.steps, k),
      v = state(b, false, b.steps, k)
    vector(probabilities(u), probabilities(v))
    near(fidelity(u, v), 1)
  }
  near(processOverlap(a, b), 0)
  assert.throws(() => verify(a, compileDirect(b)))
  const sign = score(2, [beat('RZ', 0, 0, -1, 360)])
  near(processOverlap(sign, blank(2)), 1)
  near(verify(sign, compileDirect(blank(2))).error, 0)
  const z = score(6, [beat('Z', 5, 0)])
  vector(state(z, false), state(blank(6), false))
  assert.throws(() => verify(blank(6), compileDirect(z)))
})

test('drag collisions are atomic and reservations include the interior of a connector', () => {
  const s = score(4, [beat('CX', 0, 0, 3), beat('X', 1, 1)])
  const snapshot = structuredClone(s)
  assert.equal(findAt(s, 2, 0), s.notes[0])
  const moved = place(s, beat('S', 2, 0))
  assert.deepEqual(s, snapshot)
  assert.deepEqual(
    moved.notes.map((x) => [x.op, x.at]),
    [
      ['S', 0],
      ['CX', 1],
      ['X', 2],
    ],
  )
  assert.throws(() => resize(s, 3))
  assert.deepEqual(resize(s, 5).axes, Array(5).fill('Z'))
  const edge = score(2, [beat('X', 0, 63)])
  assert.throws(() => place(edge, beat('H', 0, 63)))
  assert.equal(edge.notes.length, 1)
  assert.equal(validScore(score(4, [beat('CZ', 0, 1, 3), beat('X', 2, 1)])), false)
  assert.notEqual(asKey(s), asKey(moved))
})

test('incomplete links preview safely and repair preserves every note including the last beat', () => {
  const open = score(1, [beat('CX', 0, 0)])
  assert.equal(validScore(open, true), true)
  assert.equal(validScore(open), false)
  assert.throws(() => state(open))
  assert.throws(() => compileDirect(open))
  assert.throws(() => qasm(open))
  vector(state(open, false, open.steps, 0, true), [1, 0, 0, 0])
  const repaired = repair(open).fixed
  assert.equal(repaired.n, 2)
  assert.equal(repaired.notes[0].to, 1)
  assert.equal(validScore(repaired), true)
  const last = score(2, [beat('H', 0, 1), beat('CZ', 0, 63), beat('Z', 1, 63)])
  const fixed = repair(last).fixed
  assert.equal(validScore(fixed), true)
  assert.deepEqual(
    fixed.notes.map((t) => t.op),
    ['H', 'CZ', 'Z'],
  )
  assert.equal(fixed.notes[1].to, 1)
  assert.deepEqual(readText(textScore(last)), last)
  assert.equal(last.notes[1].to, -1)
})

test('simplification can cross independent gates, never a dependent gate or a reversed control', () => {
  const source = score(
    4,
    [
      beat('H', 0, 0),
      beat('T', 3, 1),
      beat('H', 0, 2),
      beat('T', 3, 3),
      beat('CP', 0, 4, 3, 90),
      beat('CP', 3, 5, 0, 90),
      beat('RX', 1, 6, -1, 720),
    ],
    ['Y', 'Z', 'X', 'Z'],
  )
  const result = simplify(source)
  assert.deepEqual(
    result.score.notes.map((x) => x.op),
    ['S', 'CZ'],
  )
  near(result.overlap, 1)
  assert.deepEqual(result.score.axes, source.axes)
  const noMatch = score(2, [beat('H', 1, 0), beat('CX', 0, 1, 1), beat('H', 1, 2), beat('CX', 1, 3, 0)])
  assert.equal(simplify(noMatch).score.notes.length, 4)
  const independent = score(3, [beat('CX', 0, 1, 2), beat('H', 1, 5)])
  assert.equal(counts(independent).depth, 1)
  assert.equal(counts(makeCompact(independent)).beats, 2)
  near(processOverlap(independent, makeCompact(independent)), 1)
})

test('all 17 symbols round-trip through the editor and executable QASM with X and Y readout', () => {
  const s = score(
    3,
    symbols.map((op, t) => beat(op, 0, t, 2, -33.25)),
    ['Y', 'Z', 'X'],
  )
  assert.equal(symbols.length, 17)
  assert.deepEqual(readText(textScore(s)), s)
  const source = qasm(s)
  assert.ok(source.includes('cu1('))
  assert.ok(source.includes('rx(pi/2)') && source.includes('rx(-pi/2)'))
  assert.ok(source.includes('measure q -> c;'))
  assert.ok(!qasm(s, false).includes('measure'))
  const back = readText(source)
  for (let k = 0; k < 8; k++)
    near(fidelity(state(s, true, s.steps, k), state(back, true, back.steps, k)), 1)
  near(verify(back, compileDirect(s)).error, 0)
  const p = readText('WIRES 3\n@1 H Q2\n@1 RX Q0 -45°\n@2 CNOT Q2 → Q1\nREAD Q1 Y')
  assert.deepEqual(
    p.notes.map((t) => t.op),
    ['RX', 'H', 'CX'],
  )
  assert.equal(axisName(p), 'ZYZ')
  near(readText('RZ Q0 1.570796326795rad').notes[0].deg, 90)
  assert.equal(readText('RY Q0 -π/4').notes[0].deg, -45)
  assert.equal(readText('OPENQASM 2.0; qreg q[2]; cu1(3*pi/2) q[1],q[0];').notes[0].deg, 270)
})

test('editor limits and the static one-register QASM subset reject malformed instructions', () => {
  for (const bad of [
    '',
    'WIRES 7',
    '@65 H Q0',
    '@0 H Q0',
    'RZ Q0 pi/0',
    'RX Q1 -721°',
    'Z Q0 2',
    'CX Q1 Q1',
    'X Q1\nREAD Q0 Y\nH Q1',
    '@1 CX Q0 Q2\n@1 T Q1',
    'H Q0\n'.repeat(65),
    'WIRES 1\nRY Q1 0',
    'RZ Q0 NaN',
    'CZ Q6 Q2',
    '#'.repeat(12001),
  ])
    assert.throws(() => readText(bad))
  const prefix = 'OPENQASM 2.0; include "qelib1.inc"; qreg q[2]; '
  for (const bad of [
    'qreg q[2];',
    'creg c[1];',
    'creg c[2]; measure q[1] -> c[1];',
    'measure q -> c;',
    'creg c[2];measure q -> c; x q[0];',
    'reset q[1];',
    'crz(pi/2) q[1],q[0];',
    'cx q[0];',
    'x q[0],q[1];',
    'cu1 q[1],q[0];',
    'rz(sin(pi/2)) q[1];',
    'x q[2];',
  ])
    assert.throws(() => readText(prefix + bad))
  assert.equal(readText('X Q0\n'.repeat(64)).notes.length, 64)
  assert.equal(validScore({ ...blank(2), axes: ['Z', 'A'] }), false)
  assert.equal(validScore({ ...blank(2), metadata: 0 }), false)
})

test('six-wire routing produces physical swaps, final layout and sorted measurement lines', () => {
  const s = score(6, [beat('X', 0, 0), beat('CX', 0, 1, 5)])
  const p = compileDirect(s)
  assert.deepEqual(p.layout, [4, 0, 1, 2, 3, 5])
  assert.equal(verify(s, p).cz, 13)
  for (const [op, q, x] of p.gates) if (op === 'CZ') assert.equal(Math.abs(q - x), 1)
  const path = [...defaultPath(6)].reverse()
  assert.equal(validPath(path, 6, true), true)
  const text = nativeCode(p, path)
  assert.deepEqual(
    text.split('\n').slice(-6),
    [...path].sort((a, b) => a - b).map((x) => 'M Q' + x),
  )
  assert.deepEqual(
    outputs(p, path),
    p.layout.map((q) => path[q]),
  )
  assert.throws(() => verify(s, { ...p, layout: identity(6) }))
  const virtual = compileDirect(score(2, [beat('SWAP', 0, 0, 1)]))
  assert.deepEqual(virtual.layout, [1, 0])
  assert.deepEqual(
    virtual.gates.map((g) => g[0]),
    ['Y2P', 'Y2M', 'Y2P', 'Y2M'],
  )
  assert.throws(() => nativeCode(virtual, [7, 7]))
  assert.throws(() => nativeCode(virtual, [0, 65]))
})

function* permutations(a) {
  if (!a.length) yield []
  for (const k of a) for (const tail of permutations(a.filter((x) => x !== k))) yield [k, ...tail]
}
test('raw counts recover logical labels for all 873 layouts from one through six wires', () => {
  let count = 0
  for (let n = 1; n <= 6; n++) {
    const path = [...defaultPath(n)].reverse()
    const physical = [...path].sort((a, b) => a - b)
    const raw = series(1 << n, (i) => 3 * i + 1)
    for (const layout of permutations(identity(n))) {
      const actual = fromRaw(raw, { layout }, path)
      for (let i = 0; i < actual.length; i++) {
        let index = 0
        for (let j = 0; j < n; j++)
          if (word(i, n)[n - 1 - j] === '1') index += 2 ** physical.indexOf(path[layout[j]])
        assert.equal(actual[i], raw[index])
      }
      count++
    }
  }
  assert.equal(count, 873)
})

test('native validation rejects a missing wire, invalid layout, non-neighbor CZ and illegal parameters', () => {
  const p = compileDirect(blank(3))
  assert.equal(checkProgram(p, 3), true)
  assert.equal(checkProgram({ ...p, gates: p.gates.slice(2) }, 3), false)
  for (const layout of [
    [0, 0, 2],
    [0, 1, 3],
    [0, 1],
    [-1, 0, 1],
  ])
    assert.equal(checkProgram({ ...p, layout }, 3), false)
  for (const g of [
    ['CZ', 0, 2],
    ['RZ', 1, NaN],
    ['RZ', 0, 7],
    ['H', 0, 0],
    ['X2P', 0, 1],
    ['X2P', 3, 0],
  ])
    assert.equal(checkProgram({ ...p, gates: [...p.gates, g] }, 3), false)
  assert.equal(checkProgram({ ...p, engine: 'other' }, 3), false)
  const perturbed = (theta) => ({ engine: 'direct', gates: [['RZ', 0, theta]], layout: [0] })
  near(verify(blank(1), perturbed(1e-8)).error, 1e-8)
  assert.throws(() => verify(blank(1), perturbed(4e-8)))
  assert.equal(checkProgram(perturbed(2 * Math.PI), 1), true)
  assert.equal(checkProgram(perturbed(2 * Math.PI + 1e-8), 1), false)
  assert.equal(validPath([0, 2], 2, false), false)
  assert.equal(validPath([0, 1], 2, false), true)
})

test('a local report distinguishes logical sampling from a physical permutation and rejects altered results', () => {
  const s = score(3, [beat('X', 0, 0), beat('SWAP', 0, 1, 2)])
  const program = compileDirect(s)
  const run = localRun(s, program, 256, [0, 0], 0)
  assert.deepEqual(asLogical(run), [0, 0, 0, 0, 256, 0, 0, 0])
  const report = runReport(run)
  assert.equal(report.order, 'logical')
  assert.deepEqual(runReport(parseRun(report)), report)
  const changed = structuredClone(report)
  changed.entry.raw[4]--
  changed.entry.raw[0]++
  assert.throws(() => parseRun(changed))
  assert.throws(() => parseRun({ ...report, qcis: report.qcis.replace('Q0', 'Q1') }))
  assert.throws(() => parseRun({ ...report, mapping: [0, 1, 2] }))
})

test('asymmetric readout and deterministic sampling have the right mass at both seed limits', () => {
  const p = flipNoise([0, 1, 0, 0], 2, [10, 30])
  vector(p, [0.27, 0.63, 0.03, 0.07])
  assert.deepEqual(sampleFrequencies([0.125, 0.375, 0.0625, 0.4375], 64, 0), [9, 30, 5, 20])
  assert.deepEqual(sampleFrequencies([0.125, 0.375, 0.0625, 0.4375], 64, 0xffffffff), [5, 26, 5, 28])
  assert.equal(validBins(sampleFrequencies(p, 1024, 13), 2, 1024), true)
  assert.equal(validBins([0, 0, 512], 2, 512), false)
  assert.equal(validBins([0, 0, 511.5, 0.5], 2, 512), false)
})

test('size limits take precedence over every optimization objective and guard remote requests', () => {
  const eligible = { engine: 'enhanced', size: maxNative, cz: 80, depth: 145 }
  const excessive = { engine: 'direct', size: maxNative + 1, cz: 1, depth: 10 }
  const shallow = { engine: 'cqlib', size: 200, cz: 85, depth: 100 }
  const short = { engine: 'qiskit', size: 175, cz: 90, depth: 120 }
  const list = [excessive, eligible, shallow, short]
  for (const [name, winner] of [
    ['cz', eligible],
    ['depth', shallow],
    ['gates', short],
  ]) {
    const ranked = rankPrograms(list, name)
    assert.equal(ranked[0], winner)
    assert.equal(ranked.at(-1), excessive)
  }
  const s = score(
    6,
    series(64, (i) => beat(i % 2 ? 'CX' : 'CP', i % 3, i, 5 - (i % 3), 45)),
  )
  const p = compileDirect(s)
  assert.ok(verify(s, p).size > maxNative)
  const mock = {
    id: 'a'.repeat(32),
    backend: 'tianyan_sw',
    shots: 512,
    score: s,
    program: p,
    path: identity(6),
    noise: [0, 0],
  }
  assert.equal(validRun(mock), false)
  assert.equal(validRun({ ...mock, backend: 'local' }, true), true)
})

test('without optional SDKs the compiler validates input, ranks local decompositions and shuts down', async () => {
  assert.equal(compilerSettings({}), null)
  const pool = compiler(null)
  try {
    const s = ghz(5)
    assert.equal(isCompileRequest({ score: s, priority: 'depth' }), true)
    assert.equal(isCompileRequest({ score: s, priority: 'speed' }), false)
    assert.equal(isCompileRequest({ score: s, priority: 'cz', text: 'extra' }), false)
    assert.equal(pool.available, false)
    const candidates = await pool.run(s)
    assert.deepEqual(
      candidates.map((x) => x.engine),
      ['direct'],
    )
    assert.deepEqual(bare(candidates[0]), compileDirect(s))
    await assert.rejects(pool.run(score(2, [beat('CX', 0, 0)])))
  } finally {
    pool.close()
  }
})

test('QASM annotations recover long scores only when the executable instructions agree', () => {
  const s = score(
    6,
    series(64, (i) => beat('SWAP', 0, i, 5)),
    ['Y', 'Y', 'Y', 'X', 'X', 'X'],
  )
  const exported = qasm(s)
  assert.ok(exported.length < 12000)
  assert.equal(exported.match(/^cx /gm).length, 192)
  assert.deepEqual(readText(exported), s)
  assert.deepEqual(readText(exported.replaceAll('\n', '\r\n')), s)
  // Third-party files still have to fit the editing limits.
  const plain = exported.replace(/\/\/[^\n]*/g, '')
  assert.throws(() => readText(plain))
  assert.throws(() => readText(exported.replace('cx q[0],q[5];', 'cz q[0],q[5];')))
  const small = score(2, [beat('X', 1, 3)])
  const changed = qasm(small).replace('x q[1];', 'z q[1];')
  const reopened = readText(changed)
  assert.equal(reopened.notes[0].op, 'Z')
  assert.equal(reopened.notes[0].q, 1)
  const fake = qasm(small).replace('// | @4 X Q1', '// | @4 Z Q1')
  assert.equal(readText(fake).notes[0].op, 'X')
  const tiny = score(1, [beat('RZ', 0, 0, -1, 3.14e-9)])
  near(readText(textScore(tiny)).notes[0].deg, tiny.notes[0].deg, 1e-20)
})

test('600 fixed mixed scores survive draft repair, LF and CRLF QASM exports without losing timing', () => {
  let seed = 21
  const next = (size) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * size)
  }
  let large = 0
  for (let j = 0; j < 600; j++) {
    const n = 1 + (j % 6)
    const available = symbols.filter((op) => n > 1 || !linked(op))
    const notes = series(1 + next(64), (i) => {
      const op = available[next(available.length)]
      const q = next(n),
        to = (q + 1 + next(n - 1)) % n
      return beat(op, q, i, to, (next(1440001) - 720000) / 1000)
    })
    const axes = series(n, () => ['X', 'Y', 'Z'][next(3)])
    const s = score(n, notes, axes)
    const draft = score(
      n,
      notes.map((t) => (linked(t.op) && next(4) === 0 ? { ...t, to: -1 } : t)),
      axes,
    )
    const fixed = repair(draft).fixed
    assert.equal(validScore(fixed), true)
    assert.equal(fixed.notes.length, s.notes.length)
    const exported = qasm(s)
    assert.deepEqual(readText(exported), s)
    assert.deepEqual(readText(exported.replaceAll('\n', '\r\n')), s)
    const width =
      notes.length +
      2 * notes.filter((t) => t.op === 'SWAP').length +
      axes.filter((b) => b !== 'Z').length
    if (width > 64) large++
  }
  assert.equal(large, 77)
})
