import assert from 'node:assert/strict'
import test from 'node:test'
import {
  aim,
  answerFor,
  badge,
  blankTrail,
  changeLevel,
  puzzles,
  solve,
  validTrail,
} from '../src/composer/puzzles.ts'
import { beat, blank, place, score, validScore } from '../src/composer/score.ts'
import { state } from '../src/composer/wave.ts'
import { targetState } from '../src/composer/targets.ts'
import {
  bases,
  batchInformation,
  decide,
  distributionFor,
  goals,
  grade,
  information,
  mysteries,
  newGame,
  observe,
  play,
} from '../src/lab/challenges.ts'
import { design, gate } from '../src/lab/engine.ts'
import { isWorkspace } from '../src/lab/workspace.ts'

function close(x, y, tol = 1e-11) {
  assert.ok(Math.abs(x - y) <= tol, `${x} should match ${y} within ${tol}`)
}
function vector(actual, expected) {
  assert.equal(actual.length, expected.length)
  actual.forEach((v, i) => close(v, expected[i]))
}
const range = (n) => Array.from({ length: n }, (_, k) => k)
const total = (a) => a.reduce((s, x) => s + x, 0)
const degrees = (theta) => (theta * 180) / Math.PI

// Fixed, independently specified real and imaginary components in q(n-1)...q0 order.
function ket(n, entries) {
  const data = new Float64Array(2 << n)
  for (const [k, re, im = 0] of entries) {
    data[2 * k] = re
    data[2 * k + 1] = im
  }
  return data
}
const cat = (n, sign = 1) =>
  ket(n, [
    [0, Math.SQRT1_2],
    [(1 << n) - 1, sign * Math.SQRT1_2],
  ])
const signs = [1, 1, 1, -1, 1, 1, -1, 1, 1, 1, 1, -1, -1, -1, 1, -1]
const ideals = [
  ket(2, [[3, 1]]),
  cat(2),
  ket(1, [[1, 1]]),
  cat(3),
  cat(2, -1),
  cat(2, -1),
  ket(1, [
    [0, 0.5],
    [1, Math.sqrt(0.75)],
  ]),
  ket(3, [
    [1, Math.SQRT1_2],
    [4, Math.SQRT1_2],
  ]),
  ket(
    4,
    signs.map((s, i) => [i, s / 4]),
  ),
  ket(3, [
    [1, Math.sqrt(0.7)],
    [6, 0, Math.sqrt(0.3)],
  ]),
  ket(
    3,
    [1, 2, 4].map((i) => [i, 1 / Math.sqrt(3)]),
  ),
  cat(6),
]
function sameRay(v, expected) {
  assert.equal(v.length, expected.length)
  const k = range(v.length / 2).find((i) => Math.hypot(expected[2 * i], expected[2 * i + 1]) > 0)
  const delta = Math.atan2(v[2 * k + 1], v[2 * k]) - Math.atan2(expected[2 * k + 1], expected[2 * k])
  const c = Math.cos(delta),
    s = Math.sin(delta)
  for (let i = 0; i < v.length; i += 2) {
    close(v[i], expected[i] * c - expected[i + 1] * s)
    close(v[i + 1], expected[i] * s + expected[i + 1] * c)
  }
}

// Follow each second hint by editing its starter, without generating the reference answer.
function walkthrough(index) {
  const s = structuredClone(puzzles[index].start)
  switch (index) {
    case 0:
      return place(s, beat('X', 1, 1))
    case 1:
      return place(s, { ...s.notes[1], to: 1 }, s.notes[1])
    case 2:
      return place(s, beat('Z', 0, 3))
    case 3:
      return place(s, beat('CX', 1, 4, 2))
    case 4:
      return place(s, beat('Z', 0, 5))
    case 5:
      return { ...s, axes: ['X', 'X'] }
    case 6:
      return place(s, { ...s.notes[0], deg: 120 }, s.notes[0])
    case 7:
      return place(s, beat('CX', 0, 3, 2))
    case 8:
      return place(s, beat('CZ', 1, 2, 2))
    case 9:
      return place(s, beat('RZ', 2, 7, -1, 90))
    case 10:
      return place(s, beat('CX', 2, 11, 1))
    case 11:
      return [
        [2, 3, 1],
        [2, 1, 2],
        [3, 4, 2],
        [1, 0, 3],
        [4, 5, 3],
      ].reduce((draft, [from, to, at]) => place(draft, beat('CX', from, at, to)), s)
    default:
      throw Error('missing puzzle')
  }
}

test('switching levels preserves each unfinished attempt and isolates the creator settings', () => {
  const original = puzzles[5].start
  const home = { bpm: 51, mix: 'keys', objective: null }
  let v = changeLevel(blankTrail(), original, home, 1)
  const saved = { ...v.trail, help: 1, hints: 1 }
  const after = { ...v.score, steps: 12 }
  v = changeLevel(saved, after, { ...home, bpm: 99 }, 0)
  assert.ok(validTrail(v.trail))
  assert.equal(v.bpm, 51)
  v = changeLevel(v.trail, v.score, home, null)
  assert.deepEqual(v.score, original)
  assert.deepEqual(
    v.trail.paused.map((x) => x.level),
    [0, 1],
  )
  const bad = structuredClone(v.trail)
  bad.paused[1].level = 0
  assert.ok(!validTrail(bad))
  const resumed = changeLevel(v.trail, original, home, 1)
  assert.deepEqual(resumed.score, after)
  assert.equal(resumed.bpm, 99)
  assert.equal(resumed.trail.help, 1)
  assert.equal(resumed.trail.hints, 1)
  assert.ok(validTrail(resumed.trail))
  const reset = changeLevel(resumed.trail, resumed.score, home, 1)
  assert.deepEqual(reset.score, puzzles[1].start)
  assert.equal(reset.trail.help, 0)
  assert.equal(reset.trail.hints, 0)
  const done = changeLevel(reset.trail, answerFor(puzzles[1]), home, null, true)
  assert.deepEqual(
    done.trail.paused.map((x) => x.level),
    [0],
  )
  assert.ok(validTrail(done.trail))
})

test('12 starters need work, all 12 hint paths and reference circuits reach the stated kets and readout', () => {
  assert.equal(puzzles.length, ideals.length)
  const snapshot = structuredClone(puzzles)
  for (const [i, p] of puzzles.entries()) {
    assert.equal(validScore(p.start, true), true)
    assert.equal(solve(p, p.start).passed, false, p.title)
    const v = ideals[i]
    vector(targetState(p.target), v)
    const expected =
      i === 5 ? [0, 0.5, 0.5, 0] : range(v.length / 2).map((k) => v[2 * k] ** 2 + v[2 * k + 1] ** 2)
    vector(aim(p), expected)
    for (const s of [walkthrough(i), answerFor(p)]) {
      const graded = solve(p, s)
      assert.ok(graded.passed, p.title + ' ' + graded.blockers.join(' '))
      assert.ok(graded.c.total <= p.gates)
      close(graded.tv, 0)
      close(graded.overlap, 1)
      sameRay(state(s, false), v)
      const measured = state(s)
      vector(
        range(v.length / 2).map((k) => measured[2 * k] ** 2 + measured[2 * k + 1] ** 2),
        expected,
      )
    }
  }
  assert.deepEqual(puzzles, snapshot)
})

test('matching probability bars alone cannot solve phase, cluster, or unequal-weight puzzles', () => {
  const negativeHalf = score(1, [beat('RY', 0, 0, -1, 240)])
  for (const [i, s, expected] of [
    [4, puzzles[4].start, 0],
    [6, negativeHalf, 0.25],
    [8, puzzles[8].start, 0.25],
    [9, puzzles[9].start, 0.58],
  ]) {
    const r = solve(puzzles[i], s)
    close(r.tv, 0)
    close(r.overlap, expected)
    assert.equal(r.passed, false)
    assert.equal(r.blockers.length, 1)
  }
  // A common sign cancels even when the physical rotations differ by a full turn.
  assert.equal(solve(puzzles[6], score(1, [beat('RY', 0, 0, -1, -240)])).passed, true)
})

test('probability and overlap have distinct cutoffs at TV 1e-7 and infidelity 1e-9', () => {
  for (const scale of [0.98, 1.02]) {
    const delta = scale * 1e-7
    const r = solve(
      puzzles[6],
      score(1, [beat('RY', 0, 0, -1, degrees(2 * Math.asin(Math.sqrt(0.75 + delta))))]),
    )
    close(r.tv, delta, 2e-15)
    assert.equal(r.passed, scale < 1)
    const miss = scale * 1e-9
    const offset = degrees(2 * Math.asin(Math.sqrt(miss)))
    const phase = place(puzzles[4].start, beat('RZ', 1, 5, -1, 180 + offset))
    const result = solve(puzzles[4], phase)
    close(result.tv, 0)
    close(1 - result.overlap, miss, 2e-15)
    assert.equal(result.passed, scale < 1)
  }
})

test('exact output and overlap do not waive edit, gate, readout, locality or depth rules', () => {
  const cases = [
    [0, place(walkthrough(0), beat('Z', 0, 7))],
    [2, score(1, [beat('X', 0, 0)])],
    [5, score(2, [beat('H', 0, 0), beat('CX', 0, 3, 1), beat('Z', 0, 5)], ['X', 'X'])],
    [8, { ...walkthrough(8), axes: ['Y', 'Z', 'Z', 'Z'] }],
    [11, score(6, [beat('H', 0, 0), ...range(5).map((i) => beat('CX', i, i + 1, i + 1))])],
    [
      11,
      score(6, [
        beat('H', 0, 0),
        beat('CX', 0, 1, 3),
        beat('CX', 0, 2, 1),
        beat('CX', 3, 2, 4),
        beat('CX', 1, 3, 2),
        beat('CX', 4, 3, 5),
      ]),
    ],
  ]
  for (const [i, s] of cases) {
    const r = solve(puzzles[i], s)
    close(r.tv, 0)
    close(r.overlap, 1)
    assert.equal(r.passed, false, puzzles[i].title)
    assert.equal(r.blockers.length, 1)
  }
  assert.equal(solve(puzzles[0], blank(1)).passed, false)
  assert.equal(solve(puzzles[1], puzzles[1].start).passed, false)
  const final = walkthrough(11)
  const shifted = score(
    6,
    final.notes.map((t, i) => ({ ...t, at: i * 10 })),
  )
  const r = solve(puzzles[11], shifted)
  assert.equal(r.passed, true)
  assert.equal(r.c.depth, 4)
  assert.equal(r.c.beats, 51)
})

test('trail replay validates every earned puzzle and rejects inconsistent assistance or a forged badge', () => {
  let t = blankTrail()
  assert.ok(validTrail(t))
  assert.equal(badge(t, walkthrough(0)), t)
  const home = score(2, [beat('CZ', 0, 0)]) // It must also be safe to return to an unfinished draft.
  for (const level of range(puzzles.length)) {
    t = { ...t, level, home }
    assert.equal(validTrail(t), true)
    assert.equal(badge(t, puzzles[level].start), t)
    const next = badge(t, walkthrough(level))
    assert.equal(t.wins[level], null)
    assert.equal(next.wins.filter(Boolean).length, level + 1)
    t = JSON.parse(JSON.stringify(next))
    assert.equal(validTrail(t), true)
  }
  const forged = structuredClone(t)
  forged.wins[4].score = puzzles[4].start
  assert.equal(validTrail(forged), false)
  assert.equal(validTrail({ ...t, hints: 1, help: 0 }), false)
  assert.equal(validTrail({ ...t, level: null, home: null, hints: 0, help: 2 }), false)
  assert.equal(validTrail({ ...t, wins: t.wins.slice(1) }), false)
  assert.equal(validTrail({ ...t, level: 12 }), false)
  assert.equal(validTrail({ ...t, level: null, home: null }), true)
})

test('a replay prefers less assistance, then fewer gates at equal assistance, without erasing the best', () => {
  const home = blank(2),
    level = 4
  const short = score(2, [beat('RY', 0, 0, -1, -90), beat('CX', 0, 1, 1)])
  const long = walkthrough(level)
  let t = badge({ ...blankTrail(), home, level, help: 2 }, short)
  assert.deepEqual(t.wins[level], { help: 2, score: short })
  t = badge({ ...t, help: 0 }, long)
  assert.deepEqual(t.wins[level], { help: 0, score: long })
  t = badge({ ...t, help: 1, hints: 2 }, short)
  assert.deepEqual(t.wins[level], { help: 0, score: long })
  t = badge({ ...t, help: 0, hints: 0 }, short)
  assert.deepEqual(t.wins[level], { help: 0, score: short })
  assert.deepEqual(badge(t, long).wins, t.wins)
  assert.ok(validTrail(t))
})

// Analytic Pauli moments, independent of the simulator's preparation gates.
// The last model includes three product states with nonzero local means.
const moments = [
  [
    { ZZ: 1, XX: 1, YY: -1 },
    { ZZ: 1, XX: -1, YY: 1 },
    { ZZ: -1, XX: 1, YY: 1 },
    { ZZ: -1, XX: -1, YY: -1 },
  ],
  [{ ZZ: 1, XX: 1, YY: -1 }, { ZZ: 1 }, { ZZ: 1, XX: -1, YY: 1 }],
  [
    { ZZ: 1, XX: 1, YY: -1 },
    { ZZ: 1, XY: 1, YX: 1 },
    { ZZ: 1, XX: -1, YY: 1 },
    { ZZ: 1, XY: -1, YX: -1 },
  ],
  [{ ZI: 1, IX: 1, ZX: 1 }, { ZI: 1 }, { ZI: 1, IX: -1, ZX: -1 }, { ZZ: 1, XX: -1, YY: 1 }],
]
const protocols = [
  { shots: 6, bias: 2, path: ['ZZ', 'XX', 'YY'] },
  { shots: 5, bias: 4, path: ['XX', 'YY', 'XX', 'YY'] },
  { shots: 10, bias: 3, path: ['XX', 'XY', 'XX', 'XY'] },
  { shots: 9, bias: 5, path: ['ZX', 'XX', 'ZX'] },
]
function tables(level, b) {
  const attenuation = 1 - (2 * protocols[level].bias) / 100
  return moments[level].map((m) => {
    const l = attenuation * (m[b[0] + 'I'] ?? 0)
    const r = attenuation * (m['I' + b[1]] ?? 0)
    const both = attenuation ** 2 * (m[b] ?? 0)
    return [
      (1 + l + r + both) / 4,
      (1 + l - r - both) / 4,
      (1 - l + r - both) / 4,
      (1 - l - r + both) / 4,
    ]
  })
}
const uniform = (n) => Array(n).fill(1 / n)
function normalize(w) {
  const mass = total(w)
  return w.map((v) => v / mass)
}
function bits(w) {
  return -total(w.map((x) => (x ? x * Math.log2(x) : 0)))
}
function posterior(weights, table, counts) {
  return normalize(
    weights.map((weight, i) => counts.reduce((mass, count, k) => mass * table[i][k] ** count, weight)),
  )
}

// For Bell and classical-mixture candidates the only informative statistic
// in a batch is the number of even-parity results. Sum just n+1 binomial terms.
function parityGain(w, table, n) {
  const even = table.map((p) => p[0] + p[3])
  let mean = 0,
    choose = 1
  for (let successes = 0; successes <= n; successes++) {
    const joint = w.map((x, i) => x * choose * even[i] ** successes * (1 - even[i]) ** (n - successes))
    mean += total(joint) * bits(normalize(joint))
    choose *= (n - successes) / (successes + 1)
  }
  return bits(w) - mean
}

// For local faults, enumerate ordered sequences instead of the game's count triples.
function orderedGain(w, table, n) {
  let mean = 0
  function walk(left, mass) {
    if (!left) {
      const p = total(mass)
      for (const x of mass) if (x > 0) mean -= x * Math.log2(x / p)
      return
    }
    for (let y = 0; y < 4; y++)
      walk(
        left - 1,
        mass.map((v, i) => v * table[i][y]),
      )
  }
  walk(n, w)
  return bits(w) - mean
}

test('Pauli moments recover the noisy four-cell law of all 15 hypotheses in all nine bases', () => {
  assert.equal(mysteries.length, 4)
  assert.deepEqual([...bases].sort(), ['XX', 'XY', 'XZ', 'YX', 'YY', 'YZ', 'ZX', 'ZY', 'ZZ'])
  let combinations = 0
  for (const [level, m] of mysteries.entries()) {
    const p = protocols[level]
    assert.equal(m.shots, p.shots)
    assert.equal(m.budget, p.path.length)
    assert.equal(m.bias, p.bias)
    assert.equal(m.options.length, moments[level].length)
    for (const b of bases) {
      const table = tables(level, b)
      for (const [i, o] of m.options.entries()) {
        vector(distributionFor(m, o, b), table[i])
        close(total(table[i]), 1)
        combinations++
      }
    }
  }
  assert.equal(combinations, 135)
})

test('a binomial parity oracle independently checks expected full-round information at two priors', () => {
  for (const level of [0, 1, 2]) {
    const m = mysteries[level]
    const priors = [uniform(m.options.length), normalize(range(m.options.length).map((i) => 2 ** i))]
    for (const b of bases)
      for (const w of priors) {
        const t = tables(level, b)
        close(information(m, w, b), parityGain(w, t, 1))
        close(batchInformation(m, w, b), parityGain(w, t, m.shots))
      }
  }
})

test('all 4^9 ordered outcomes expose information missed by parity in the local-fault challenge', () => {
  const w = uniform(4),
    table = tables(3, 'XX'),
    m = mysteries[3]
  const expected = orderedGain(w, table, m.shots)
  close(batchInformation(m, w, 'XX'), expected, 3e-10)
  assert.ok(expected - parityGain(w, table, m.shots) > 0.5)
  close(information(m, w, 'XX'), orderedGain(w, table, 1))
  const gain = bases.map((b) => batchInformation(m, w, b))
  assert.equal(bases[gain.indexOf(Math.max(...gain))], 'ZX')
})

test('fixed policies replay 256 black boxes and their 896 posterior updates before revealing each target', () => {
  let rounds = 0
  for (const [level, m] of mysteries.entries()) {
    const encountered = new Set()
    for (const seed of range(64)) {
      const g = protocols[level].path.reduce(observe, newGame(level, seed))
      const r = play(g)
      assert.equal(r.done, false)
      assert.equal(r.target, null)
      assert.equal(r.remaining, 0)
      assert.equal(observe(g, 'XY'), g)
      let w = uniform(m.options.length)
      for (const [i, row] of r.history.entries()) {
        assert.equal(row.basis, protocols[level].path[i])
        assert.equal(total(row.counts), m.shots)
        const updated = posterior(w, tables(level, row.basis), row.counts)
        vector(row.weights, updated)
        close(row.change, bits(w) - bits(updated))
        w = updated
        rounds++
      }
      vector(r.weights, w)
      const best = w.indexOf(Math.max(...w))
      const result = play(decide(g, best))
      assert.equal(result.done, true)
      assert.equal(result.solved, result.target === best && w[best] >= 0.9)
      if (result.solved) encountered.add(result.target)
    }
    assert.deepEqual([...encountered].sort(), range(m.options.length))
  }
  assert.equal(rounds, 896)
})

test('a replay branch discards later evidence and keeps the seed, first two rounds and hidden target', () => {
  const g = ['XY', 'ZZ', 'XY'].reduce(observe, newGame(2, 21))
  const before = play(g)
  assert.deepEqual(
    before.history.map((x) => x.counts),
    [
      [4, 0, 2, 4],
      [2, 0, 1, 7],
      [4, 2, 0, 4],
    ],
  )
  close(before.history[1].change, 0)
  close(before.weights[1], 0.6973940787986154)
  const premature = play(decide(g, 1))
  assert.equal(premature.correct, true)
  assert.equal(premature.solved, false)
  const first = play(decide(observe(g, 'XY'), 1))
  close(first.weights[1], 0.9876644793460589)
  assert.equal(first.solved, true)
  const branch = { ...g, path: g.path.slice(0, 2), pick: null }
  const again = observe(branch, 'XY')
  assert.deepEqual(play(again).history, before.history)
  const other = play(decide(observe(again, 'XX'), 1))
  assert.deepEqual(other.history.slice(0, 3), first.history.slice(0, 3))
  assert.equal(other.target, first.target)
  close(other.weights[1], 0.6822287378992712)
  assert.equal(other.solved, false)
  // The leader loses a little weight, yet the third hypothesis almost vanishes.
  // Lower entropy need not mean a larger maximum posterior.
  assert.ok(other.weights[1] < before.weights[1])
  close(other.history.at(-1).change, 0.2851172375868378)
})

test('a wrong answer at 95.55% and a correct answer with weak support both fail', () => {
  const g = observe(newGame(1, 84), 'XX')
  const high = play(decide(g, 0))
  assert.deepEqual(high.history[0].counts, [3, 0, 0, 2])
  close(high.weights[0], 0.955472690838424)
  assert.equal(high.target, 1)
  assert.equal(high.correct, false)
  assert.equal(high.solved, false)
  const low = play(decide(g, 1))
  assert.equal(low.correct, true)
  assert.equal(low.solved, false)
  const settled = decide(g, 0)
  assert.equal(observe(settled, 'YY'), settled)
  assert.equal(decide(settled, 1), settled)
})

const controlled = (wire, wrong = false) => [
  gate(wrong ? 'Y2P' : 'Y2M', 1 - wire),
  gate('CZ'),
  gate(wrong ? 'Y2M' : 'Y2P', 1 - wire),
]
function nativeCircuits(wrong) {
  const half = gate(wrong ? 'Y2M' : 'Y2P')
  const entangled = [half, gate('Y2P', 1), gate('CZ'), gate('Y2M', 1)]
  const cx = controlled(0, wrong)
  return [
    [half],
    entangled,
    [...entangled, gate('RZ', 0, -90)],
    cx,
    [...cx, ...controlled(1), ...controlled(0)],
    [...cx, gate('Y2M')],
  ].map((gates) => design(gates))
}

test('each native task has an in-budget phase counterexample passing every probability check', () => {
  const good = nativeCircuits(false),
    bad = nativeCircuits(true)
  assert.equal(goals.length, 6)
  for (const [i, task] of goals.entries()) {
    const reference = grade(i, good[i]),
      wrong = grade(i, bad[i])
    assert.equal(reference.correct, true, task.name)
    close(reference.fidelity, 1)
    assert.equal(good[i].gates.length, task.budget)
    assert.equal(wrong.within, true)
    assert.equal(wrong.correct, false)
    close(wrong.fidelity, 0)
    for (const column of wrong.tests) {
      assert.equal(column.probabilities, true)
      if (i >= 3) close(column.overlap, 1)
    }
    const extra = grade(i, design([gate('RZ', 0, 360), ...good[i].gates]))
    close(extra.fidelity, 1)
    assert.equal(extra.correct, false)
    assert.equal(extra.within, false)
  }
  const signed = structuredClone(good[2])
  signed.gates[4] = gate('RZ', 0, 270)
  assert.equal(grade(2, signed).correct, true)
  const reverseSwap = design([...controlled(1), ...controlled(0), ...controlled(1)])
  assert.equal(grade(4, reverseSwap).correct, true)
})

test('persistent game progress rejects duplicate wins, forged paths and wrong-phase native completions', () => {
  const progress = {
    d: design([]),
    shots: 64,
    noise: [0, 0],
    rows: [],
    seen: '',
    game: newGame(0, 42),
    wins: [0, 1, 2, 3],
    solved: nativeCircuits(false),
    quest: null,
    pending: null,
  }
  assert.equal(isWorkspace(progress), true)
  assert.equal(isWorkspace({ ...progress, wins: [0, 0, 0, 0] }), false)
  assert.equal(isWorkspace({ ...progress, wins: [-1] }), false)
  assert.equal(isWorkspace({ ...progress, game: { ...progress.game, pick: 1 } }), false)
  assert.equal(isWorkspace({ ...progress, game: { ...progress.game, path: Array(4).fill('XX') } }), false)
  for (const [i, wrong] of nativeCircuits(true).entries()) {
    assert.equal(isWorkspace({ ...progress, solved: progress.solved.with(i, wrong) }), false)
  }
})

test('no single Pauli setting repeated for all three rounds can distinguish all four Bell labels', () => {
  for (const b of bases) {
    for (const seed of [0, 1, 4, 7]) {
      const spent = [b, b, b].reduce(observe, newGame(0, seed))
      const { weights } = play(spent)
      const peak = Math.max(...weights)
      assert.ok(peak <= 0.5 + 1e-12)
      assert.ok(weights.filter((p) => Math.abs(p - peak) < 1e-12).length >= 2)
      // Even a deliberate guess of the hidden label cannot bypass the evidence rule.
      const hidden = play(decide(spent, 0)).target
      const judged = play(decide(spent, hidden))
      assert.equal(judged.correct, true)
      assert.equal(judged.solved, false)
    }
  }
})
