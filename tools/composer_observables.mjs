// Exercise the same compiler worker, editors and state engine as the application.
// This file emits observations, never expected answers or user records.
import { compiler, compilerSettings } from '../server/compiler.mjs'
import { beat, blank, counts, linked, repair, score, symbols, validScore } from '../src/composer/score.ts'
import {
  flipNoise,
  localAxis,
  probabilities,
  probabilityEntries,
  processOverlap,
  sampleFrequencies,
  simplify,
  state,
} from '../src/composer/wave.ts'
import {
  compileDirect,
  defaultPath,
  fromRaw,
  nativeCode,
  outputs,
  rankPrograms,
  verify,
} from '../src/composer/compiler.ts'
import { qasm, readText, textScore } from '../src/composer/text.ts'

let rng = 0xc06e0523
const next = (bound) => {
  rng = (Math.imul(1664525, rng) + 1013904223) >>> 0
  return Math.floor((rng / 2 ** 32) * bound)
}
const angleValues = [
  -720, -395.75, -360, -211, -90, -47.125, -0.125, 0, 31, 45, 73.25, 90, 180, 360, 416, 720,
]
const axesFor = (n) => Array.from({ length: n }, (_, i) => ['Y', 'X', 'Z'][i % 3])
const blanks = (n) => Array.from({ length: n }, (_, i) => i)
const example = (id, s) => ({ id: s.n + '/' + id, s })

function* examples() {
  for (let n = 1; n <= 6; n++) {
    yield example('idle', blank(n))
    const end = n - 1
    for (const op of symbols) {
      if (linked(op)) {
        if (n === 1) continue
        yield example(op, score(n, [beat(op, 0, 0, end, 37.5)]))
        yield example(op + '-back', score(n, [beat(op, end, 0, 0, -61.25)]))
      } else yield example(op, score(n, [beat(op, end, 0, -1, -103.375)]))
    }
    if (n > 1) {
      const ghz = [beat('H', 0, 0), ...blanks(end).map((i) => beat('CX', 0, i + 1, i + 1))]
      yield example('ghz', score(n, ghz))
      yield example(
        'routed',
        score(
          n,
          [
            beat('H', 0, 0),
            beat('SXDG', end, 0),
            beat('CP', end, 1, 0, 23.75),
            beat('SWAP', 0, 2, end),
            beat('CX', 0, 3, end),
            beat('RZ', 0, 4, -1, -42.125),
          ],
          axesFor(n),
        ),
      )
    }
    yield example(
      'inverse',
      score(n, [
        beat('H', end, 0),
        beat('T', end, 1),
        beat('TDG', end, 2),
        beat('H', end, 4),
        beat('X', 0, 6),
        beat('RX', 0, 7, -1, -180),
      ]),
    )
    yield example(
      'readout',
      score(
        n,
        blanks(n).map((q) => beat('RY', q, 0, -1, 33.5 * (q + 1))),
        axesFor(n),
      ),
    )
    for (let k = 0; k < 3; k++) {
      const gates = symbols.filter((g) => n > 1 || !linked(g))
      const notes = Array.from({ length: 5 + 6 * k }, (_, t) => {
        const op = gates[next(gates.length)],
          q = next(n)
        return beat(op, q, t, (q + 1 + next(n - 1)) % n, angleValues[next(angleValues.length)])
      })
      const basis = blanks(n).map(() => ['X', 'Y', 'Z'][next(3)])
      yield example('mixed' + k, score(n, notes, basis))
    }
  }
  yield example(
    'limit64',
    score(
      6,
      blanks(64).map((i) => beat(i % 2 ? 'CX' : 'CP', i % 3, i, 5 - (i % 3), 45)),
    ),
  )
}

function drafts() {
  const inputs = [
    score(1, [beat('CX', 0, 0)]),
    score(3, [beat('H', 0, 0), beat('CP', 1, 0, -1, -45), beat('X', 2, 0)], axesFor(3)),
    score(4, [beat('H', 3, 0), beat('CX', 2, 1), beat('SWAP', 0, 2, 3), beat('CZ', 2, 4)]),
    score(2, [beat('H', 0, 1), beat('CZ', 0, 63), beat('Z', 1, 63)]),
    score(
      1,
      blanks(64).map((i) => beat('CX', 0, i)),
    ),
  ]
  return inputs.map((s) => {
    const { fixed, changes } = repair(s)
    return {
      source: s,
      fixed,
      changes: changes.length,
      legal: validScore(fixed),
      parsed: readText(textScore(s)),
      preview: [...state(s, false, s.steps, 0, true)],
      repaired: [...state(fixed, false)],
    }
  })
}

function counterexamples() {
  const identity = blank(2)
  const flipped = score(2, [beat('Z', 0, 0)])
  const cx = score(2, [beat('CX', 0, 0, 1)])
  const wrong = score(2, [beat('RY', 1, 0, -1, 90), beat('CZ', 0, 1, 1), beat('RY', 1, 2, -1, -90)])
  const swap = score(2, [beat('SWAP', 0, 0, 1)])
  const examples = [
    [identity, flipped],
    [cx, wrong],
    [identity, swap],
    [identity, score(2, [beat('RZ', 1, 0, -1, 360)])],
    [identity, score(2, [beat('CP', 0, 0, 1, 90)])],
  ]
  return examples.map(([a, b]) => {
    let accepted = false
    try {
      verify(a, compileDirect(b))
      accepted = true
    } catch {
      /* expected invalid candidate */
    }
    return { a, b, accepted, overlap: processOverlap(a, b) }
  })
}

function programData(program, path, raw) {
  return {
    ...program,
    qcis: nativeCode(program, path),
    outputs: outputs(program, path),
    logical: fromRaw(raw, program, path),
  }
}

async function observe(pool, { id, s }, index) {
  if (!validScore(s)) throw Error('Fixture is invalid ' + id)
  const path = [...defaultPath(s.n)].reverse()
  const width = 1 << s.n
  const raw = blanks(width).map((i) => 3 * i + 1)
  const range = blanks(width)
  const simplification = simplify(s)
  const text = textScore(s)
  const plain = qasm(s, false)
  const measured = qasm(s, true)
  const prepared = state(s, false),
    read = state(s)
  const noise = [index % 31, (index * 11) % 31]
  const p = flipNoise(probabilities(read), s.n, noise)
  const seed = index === 0 ? 0 : index === 1 ? 0xffffffff : next(2 ** 32)
  const programs = await pool.run(s)
  const order = Object.fromEntries(
    ['cz', 'gates', 'depth'].map((key) => [key, rankPrograms(programs, key).map((p) => p.engine)]),
  )
  return {
    id,
    s,
    path,
    text,
    plain,
    measured,
    textBack: readText(text),
    qasmBack: readText(measured),
    simplified: simplification.score,
    simplifyOverlap: simplification.overlap,
    originalCounts: counts(s),
    simplifiedCounts: counts(simplification.score),
    states: range.map((i) => [...state(s, false, s.steps, i)]),
    readings: range.map((i) => [...state(s, true, s.steps, i)]),
    mid: [...state(s, false, Math.floor(s.steps / 2))],
    bloch: blanks(s.n).map((i) => localAxis(prepared, i)),
    entries: probabilityEntries(read),
    noise,
    noisy: p,
    seed,
    shots: 512,
    bins: sampleFrequencies(p, 512, seed),
    order,
    programs: programs.map((prog) => programData(prog, path, raw)),
  }
}

function expandedExports() {
  const wide = [
    score(
      2,
      blanks(22).map((i) => beat('SWAP', 1, i, 0)),
    ),
    score(
      1,
      blanks(64).map((i) => beat('X', 0, i)),
      ['X'],
    ),
    score(
      6,
      blanks(64).map((i) => beat('SWAP', 0, i, 5)),
      ['Y', 'Y', 'Y', 'X', 'X', 'X'],
    ),
  ]
  return wide.map((s) => {
    const plain = qasm(s, false)
    const measured = qasm(s)
    return { s, plain, measured, textBack: readText(textScore(s)), back: readText(measured) }
  })
}

const pool = compiler(compilerSettings())
try {
  if (!pool.available || !pool.second) throw Error('Both offline compiler libraries are required')
  const items = []
  for (const record of examples()) items.push(await observe(pool, record, items.length))
  process.stdout.write(
    JSON.stringify({
      node: process.versions.node,
      items,
      drafts: drafts(),
      negative: counterexamples(),
      expanded: expandedExports(),
    }),
  )
} finally {
  pool.close()
}
