// Local synthetic observations for interference_reference.py. Each JSON line
// holds a complete score and its results, with no browser state or service.
import { beat, blank, linked, score, symbols, validScore } from '../src/composer/score.ts'
import { state } from '../src/composer/wave.ts'
import {
  contributions,
  exportTerms,
  insertPhase,
  phaseResponse,
  timeline,
  vectors,
} from '../src/composer/interference.ts'

const seed = 0x1ce517
let value = seed
function random() {
  value = (Math.imul(1664525, value) + 1013904223) >>> 0
  return value / 2 ** 32
}
const pick = (list) => list[Math.floor(random() * list.length)]
const range = (n) => Array.from({ length: n }, (_, i) => i)
const directions = ['X', 'Z', 'Y']
const turns = [-359.5, 102.375, -132.46875, 0, 178.875, -90, 90]
const sampleAngles = [-360, -180, -129.125, -90, 0, 47.25, 90, 180, 360]

function randomScore(n, count) {
  const gates = symbols.filter((g) => n > 1 || !linked(g))
  const notes = range(count).map((i) => {
    const op = pick(gates),
      q = pick(range(n))
    const to = linked(op) ? pick(range(n).filter((x) => x !== q)) : -1
    const deg = i % 5 === 0 ? pick([-720, -360, 0, 360, 720]) : random() * 1440 - 720
    return beat(op, q, i, to, deg)
  })
  return score(
    n,
    notes,
    range(n).map(() => pick(directions)),
  )
}

function* examples() {
  for (let n = 1; n <= 6; n++) {
    const qs = range(n)
    const axes = qs.map((q) => directions[q % 3])
    yield { id: 'idle', s: blank(n) }
    yield {
      id: 'echo',
      s: score(
        n,
        qs.flatMap((q) => [beat('H', q, 0), beat('H', q, 3)]),
        undefined,
        4,
      ),
    }
    yield {
      id: 'unbalanced',
      s: score(
        n,
        qs.flatMap((q) => [
          beat('RY', q, 0, -1, 163.125 - 23 * q),
          beat('RZ', q, 2, -1, 71 * q - 115.875),
        ]),
        axes,
        4,
      ),
    }
    if (n > 1)
      yield {
        id: 'cat',
        s: score(
          n,
          [
            beat('H', 0, 0),
            ...range(n - 1).map((i) => beat('CX', i, i + 1, i + 1)),
            beat('CP', 0, n, n - 1, 43.125),
          ],
          qs.map(() => 'X'),
        ),
      }
    for (const length of [5, 13, 22, 37, 57, 64])
      yield { id: 'mixed-' + length, s: randomScore(n, length) }
  }
  yield { id: 'tiny-path', s: score(1, [beat('RY', 0, 0, -1, 0.000012)], ['Y']) }
  yield {
    id: 'almost-dark',
    s: score(1, [beat('H', 0, 0), beat('RZ', 0, 1, -1, 179.99999), beat('H', 0, 2)]),
  }
  yield { id: 'end-collision', s: score(3, [beat('H', 0, 0), beat('CX', 0, 1, 2), beat('X', 2, 63)]) }
  // A shared process starting at beat 1. The four X prefixes let the
  // reference compare the convex mixture to an explicit mixed density matrix.
  for (const input of [0, 3, 5, 6]) {
    const prefix = range(3)
      .filter((q) => (input >> q) & 1)
      .map((q) => beat('X', q, 0))
    yield {
      id: 'ensemble-' + input,
      s: score(
        3,
        [
          ...prefix,
          beat('H', 0, 1),
          beat('SX', 1, 1),
          beat('RY', 2, 1, -1, 58.25),
          beat('CX', 1, 2, 0),
          beat('RZ', 0, 3, -1, -93.125),
          beat('CP', 2, 4, 0, 115),
          beat('SWAP', 0, 5, 2),
          beat('SXDG', 1, 6),
        ],
        ['Y', 'X', 'Z'],
      ),
    }
  }
}

function probe(t, cut, k, q, deg) {
  const terms = contributions(t, cut, k)
  const { min, max, minAngle, maxAngle, groups, probability, measured } = phaseResponse(terms, q)
  const angles = [...sampleAngles, deg, minAngle, maxAngle]
  const { x, y, power, parts } = vectors(terms, q, deg)
  const exported = exportTerms(t, cut, k, q, deg)
  if (exported.score !== t.score && JSON.stringify(exported.score) !== JSON.stringify(t.score))
    throw Error('Score mismatch')
  const { score: source, ...report } = exported
  let updated = null
  try {
    updated = insertPhase(t, cut, q, deg)
  } catch {
    // The reference checks exactly which insertions exceed the editor limits.
  }
  if (updated && !validScore(updated)) throw Error('Invalid inserted score')
  return {
    cut,
    k,
    q,
    deg,
    terms,
    report,
    groups,
    min,
    max,
    minAngle,
    maxAngle,
    measured,
    angles,
    values: angles.map(probability),
    endpoint: [x, y, power],
    directions: parts.map((p) => p.angle),
    updated,
    output: updated ? [...state(updated)] : null,
  }
}

function observeCut(t, c) {
  const bounds = t.final.map((_, k) => {
    const terms = contributions(t, c.index, k)
    return range(t.score.n).map((q) => {
      const r = phaseResponse(terms, q)
      return [r.min, r.max, r.probability(r.minAngle), r.probability(r.maxAngle)]
    })
  })
  return { ...c, forward: [...c.forward], bounds }
}

function observe({ id, s }, index) {
  const original = JSON.stringify(s)
  const t = timeline(s)
  const sampled = new Set([0, 1, Math.floor(s.steps / 2), s.steps, t.best])
  const probes = [...sampled].map((cut, j) => {
    const best = t.cuts[cut].best
    const usePeak = cut === t.best
    const k = usePeak ? best.outcome : (7 * j + index) % (1 << s.n)
    const q = usePeak ? best.wire : (3 * j + index) % s.n
    return probe(t, cut, k, q, turns[(j + index) % turns.length])
  })
  if (id === 'echo') {
    probes.push(probe(t, 1, 0, 0, 180), probe(t, 1, 1, 0, -180))
  }
  if (id === 'end-collision') probes.push(probe(t, 1, 0, 1, 45), probe(t, 63, 0, 1, 45))
  if (id.startsWith('ensemble-')) probes.push(probe(t, 4, 3, 1, 82.375))
  if (JSON.stringify(s) !== original) throw Error('The input changed during analysis')
  return {
    id: s.n + '/' + id,
    score: s,
    best: t.best,
    change: t.change,
    peak: t.peak,
    final: t.final,
    cuts: t.cuts.map((c) => observeCut(t, c)),
    probes,
  }
}
console.log(JSON.stringify({ seed, node: process.version }))
let index = 0
for (const example of examples()) console.log(JSON.stringify(observe(example, index++)))
