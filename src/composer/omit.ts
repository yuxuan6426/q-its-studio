import { axisName, label, makeCompact, ordered, validScore, type Score } from './score.ts'
import { adjoint, apply, distance, initial, probabilities, simplify, state, type State } from './wave.ts'
import { separation } from './distinguish.ts'

// Normalized Frobenius distance after aligning one shared phase. Taking
// the norm of the residual directly avoids rounding tiny rotations to zero.
export const pairTolerance = 1e-11
const compareTolerance = 1e-8
type Columns = State[]
function align(a: Columns, b: Columns, dagger = false) {
  const n = a.length
  let re = 0,
    im = 0
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const p = a[j][2 * i],
        q = a[j][2 * i + 1]
      const x = dagger ? b[i][2 * j] : b[j][2 * i],
        y = dagger ? -b[i][2 * j + 1] : b[j][2 * i + 1]
      re += p * x + q * y
      im += p * y - q * x
    }
  const amp = Math.hypot(re, im),
    c = amp ? re / amp : 1,
    s = amp ? im / amp : 0
  const overlap = Math.min(1, (amp / n) ** 2)
  if (dagger && overlap < 0.999999) return { overlap, residual: Math.sqrt(2 - (2 * amp) / n) }
  let error = 0
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const p = a[j][2 * i],
        q = a[j][2 * i + 1]
      const x = dagger ? b[i][2 * j] : b[j][2 * i],
        y = dagger ? -b[i][2 * j + 1] : b[j][2 * i + 1]
      error += (c * p - s * q - x) ** 2 + (s * p + c * q - y) ** 2
    }
  return { overlap, residual: Math.sqrt(error / n) }
}
function matrix(s: Score) {
  return Array.from({ length: 1 << s.n }, (_, k) => state(s, false, s.steps, k))
}
function indices(s: Score, skip: number[]) {
  if (
    !validScore(s) ||
    !Array.isArray(skip) ||
    skip.length > s.notes.length ||
    [...skip].some((i) => !Number.isInteger(i) || i < 0 || i >= s.notes.length) ||
    new Set(skip).size !== skip.length
  )
    throw Error('需要完整谱面和不重复的有效门序号。')
  return [...skip].sort((a, b) => a - b)
}
export function without(s: Score, skip: number[]) {
  const gone = new Set(indices(s, skip))
  return { ...s, notes: ordered(s.notes).filter((_, i) => !gone.has(i)) }
}

// Pull each gate back through its untouched prefix P. Omitting gates i < j
// preserves the whole circuit iff P_i† G_i P_i and P_j† G_j P_j are adjoints
// up to one phase. The prefix includes earlier gates, even the other omission.
// This costs O((m² + m) 4^n) instead of simulating m² complete unitaries.
export function cancelPairs(s: Score) {
  if (!validScore(s)) throw Error('请先补齐联动门。')
  const notes = ordered(s.notes),
    rev = notes.map(adjoint)
  const id = Array.from({ length: 1 << s.n }, (_, i) => initial(s.n, i))
  const prefix = id.map((v) => v.slice())
  const ops: (Columns | null)[] = [],
    pairs: [number, number][] = []
  let original: Columns | undefined
  // At the cutoff the two multiplication orders can round differently.
  // Resolve those cases with the same direct product as the exported proof.
  function equivalent(error: number, removed: number[]) {
    if (Math.abs(error - pairTolerance) > 1e-13) return error <= pairTolerance
    original ??= matrix(s)
    return align(original, matrix(without(s, removed))).residual <= pairTolerance
  }
  for (const [j, g] of notes.entries()) {
    for (const v of prefix) apply(v, g)
    const back = prefix.map((v) => v.slice())
    for (let k = j - 1; k >= 0; k--) for (const v of back) apply(v, rev[k])
    // Two identity operations have no individual effect to demonstrate.
    if (equivalent(align(back, id).residual, [j])) {
      ops.push(null)
      continue
    }
    for (let i = j - 1; i >= 0; i--) {
      const first = ops[i]
      if (first && equivalent(align(first, back, true).residual, [i, j])) pairs.push([i, j])
    }
    ops.push(back)
  }
  return pairs
}
export function optimizePairs(s: Score) {
  let best = simplify(s)
  const original = matrix(s)
  // Pairs with crossing intervals may interfere. Use only disjoint time
  // intervals per pass and check the actual product, including compaction.
  for (let pass = 0; pass < 3 && best.score.notes.length >= 2; pass++) {
    const gone: number[] = [],
      messages: string[] = []
    const notes = ordered(best.score.notes)
    for (const [i, j] of cancelPairs(best.score)) {
      if (i <= (gone.at(-1) ?? -1)) continue
      gone.push(i, j)
      messages.push(
        '在保留中间操作的情况下，同时移去 ' + label(notes[i]) + ' 和 ' + label(notes[j]) + '。',
      )
    }
    if (!gone.length) break
    const reduced = simplify(makeCompact(without(best.score, gone)))
    const check = align(original, matrix(reduced.score))
    if (check.residual > pairTolerance) break
    best = {
      score: reduced.score,
      changes: [...best.changes, ...messages, ...reduced.changes],
      overlap: check.overlap,
    }
  }
  if (align(original, matrix(best.score)).residual > pairTolerance)
    return { score: s, changes: ['简化后的整组变换未达到误差要求，保留原门序。'], overlap: 1 }
  return best
}

export function omissionReport(s: Score, skip: number[]) {
  const removed = indices(s, skip),
    modified = without(s, removed)
  const a = matrix(s),
    b = matrix(modified)
  const { overlap, residual } = align(a, b)
  const separated = separation(a[0], b[0])
  const output = [s, modified].map((q) => probabilities(state(q)))
  const tv = distance(output[0], output[1])
  const verdict =
    removed.length === 0
      ? 'original'
      : residual <= pairTolerance
        ? 'equivalent'
        : tv >= compareTolerance
          ? 'readout'
          : separated >= compareTolerance
            ? 'state'
            : residual >= compareTolerance
              ? 'process'
              : 'small'
  return {
    format: 'qits.omission.1',
    original: s,
    modified,
    order: 'zero-based, sorted by beat then control wire',
    removed,
    axes: axisName(s),
    input: '0'.repeat(s.n),
    output,
    tv,
    traceDistance: separated,
    processOverlap: overlap,
    normalizedResidual: residual,
    pairTolerance,
    compareTolerance,
    verdict,
  }
}
export type Omission = ReturnType<typeof omissionReport>
