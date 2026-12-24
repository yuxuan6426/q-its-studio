// Emit the product's actual values. Expectations live in bench_reference.py.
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
  labels,
  matches,
  normalize,
  prep,
  sample,
  tv,
  wilson,
  zz,
} from '../src/lab/engine.ts'
import {
  adjust,
  chsh,
  fringe,
  getBatch,
  groups,
  line,
  screening,
  spectrum,
  tomography,
  witness,
} from '../src/lab/evidence.ts'
import {
  axesFor,
  bases,
  batchInformation,
  cnot,
  decide,
  distributionFor,
  grade,
  information,
  mysteries,
  newGame,
  play,
} from '../src/lab/challenges.ts'

function measures(d) {
  const state = ket(d.gates)
  return {
    state,
    axes: d.axes,
    bloch: [bloch(state, 0), bloch(state, 1)],
    concurrence: concurrence(state),
    p: ideal(d),
  }
}

function batchValues(b) {
  const rows = b.entries.map(({ key, counts }) => {
    const d = fromKey(key)
    const freq = normalize(counts)
    return {
      key,
      ...measures(d),
      source: compile(d, b.pair),
      freq,
      corr: corr(counts),
      same: matches(counts),
      delta: tv(freq, ideal(d)),
      wilson: counts.map((k) => wilson(k, b.shots)),
    }
  })
  const base = { source: line(b), stage: b.stage, rows }
  switch (b.stage) {
    case 'basis':
    case 'control':
      return { ...base, screen: screening(b) }
    case 'pair':
      return { ...base, witness: [witness(b, false), witness(b, true)] }
    case 'angles':
      return { ...base, angles: chsh(b) }
    case 'fringe':
    case 'ramsey': {
      const fit = fringe(b)
      return { ...base, sweep: fit, samples: Array.from({ length: 361 }, (_, i) => fit.fit(i)) }
    }
    case 'pauli':
      return { ...base, tomography: tomography(b) }
    case 'held':
      return { ...base, adjusted: b.entries.map((e) => adjust(getBatch(line(b), 'control'), e)) }
    default:
      return base
  }
}

// Deliberately independent of the simulator's PRNG.
let stream = 0x42104210
function next(mod) {
  stream = (Math.imul(1664525, stream) + 1013904223) >>> 0
  return Math.floor((stream / 2 ** 32) * mod)
}

function randomGate() {
  const g = ['Y2P', 'Y2M', 'X2P', 'X2M', 'RZ', 'CZ'][next(6)]
  return gate(g, next(2), next(721) - 360)
}

const generated = Array.from({ length: 125 }, (_, i) => {
  const gates = Array.from({ length: i % 25 }, randomGate)
  const d = design(gates, [i % 5 ? 'Y' : next(361) - 180, next(361) - 180])
  const noise = [next(31), next(31)],
    seed = next(2 ** 32),
    shots = 64 * (1 + next(15))
  const noisy = confuse(ideal(d), noise)
  return {
    ...measures(d),
    gates,
    source: compile(d, [31, 37]),
    noise,
    noisy,
    seed,
    shots,
    counts: sample(noisy, shots, seed),
    basisStates: labels.map((_, index) => ket(gates, index)),
    grades: Array.from({ length: 6 }, (_, task) => {
      const g = grade(task, d)
      return { fidelity: g.fidelity, correct: g.correct, within: g.within }
    }),
  }
})

// Degenerate spectra, pure projectors and general Hermitian matrices.
const randomSpectra = Array.from({ length: 48 }, (_, i) => {
  const m = labels.map(() => labels.map(() => [next(201) - 100, next(201) - 100]))
  const state = ket(generated[i].gates)
  const z = state.map(([a, b], r) =>
    state.map(([c, d], s) => {
      if (i % 3 === 0) return [a * c + b * d, b * c - a * d]
      if (i % 3 === 1) return r === s ? [0.25, 0] : [0, 0]
      return [(m[r][s][0] + m[s][r][0]) / 200, (m[r][s][1] - m[s][r][1]) / 200]
    }),
  )
  return { rho: z, eigen: spectrum(z) }
})

const sweep = Array.from({ length: 721 }, (_, i) => {
  const angle = i - 360
  const axes = [(i % 361) - 180, ((i * 37) % 361) - 180]
  const d = design([gate('Y2P'), gate('RZ', 0, angle), gate('X2M', 1)], axes)
  return { angle, axes, p: ideal(d), state: ket(d.gates), bell: ideal(bell(angle, ['Y', 90])) }
})

const tasks = [
  design([gate('Y2P')]),
  bell(180, zz),
  bell(90, zz),
  design(cnot(0)),
  design([...cnot(0), ...cnot(1), ...cnot(0)]),
  design([...cnot(0), gate('Y2M')]),
  design([gate('Y2P', 1), gate('CZ'), gate('Y2M', 1)]),
  design([gate('RZ', 0, 360), ...cnot(0)]),
].map((d, i) => {
  const task = i < 6 ? i : 3
  return { task, gates: d.gates, ...grade(task, d) }
})

const challenges = mysteries.map((m, level) => {
  const prior = m.options.map(() => 1 / m.options.length)
  const table = bases.map((b) => ({
    basis: b,
    ideal: m.options.map((o) => o.p(axesFor(b))),
    measured: m.options.map((o) => distributionFor(m, o, b)),
    information: information(m, prior, b),
    batchInformation: batchInformation(m, prior, b),
  }))
  const trials = Array.from({ length: 64 }, (_, i) => {
    const seed = i === 0 ? 0 : i === 1 ? 0xffffffff : next(2 ** 32)
    const path = Array.from({ length: m.budget }, () => bases[next(bases.length)])
    const input = { ...newGame(level, seed), path }
    const { history, weights } = play(input)
    const pick = weights.indexOf(Math.max(...weights))
    const { solved, target, correct } = play(decide(input, pick))
    const gain = bases.map((b) => information(m, weights, b))
    const batchGain = bases.map((b) => batchInformation(m, weights, b))
    return { seed, path, history, weights, gain, batchGain, pick, solved, target, correct }
  })
  return { level, bias: m.bias, shots: m.shots, table, trials }
})

process.stdout.write(
  JSON.stringify({
    batches: groups.map(batchValues),
    bases,
    generated,
    randomSpectra,
    sweep,
    tasks,
    challenges,
    reference01: ideal(prep('01')),
  }),
)
