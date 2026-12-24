import { exact, integer } from '../lab/engine.ts'
import {
  asKey,
  beat,
  counts,
  endOf,
  fitSteps,
  label,
  linked,
  maxEvents,
  maxSteps,
  ordered,
  pending,
  rotary,
  score,
  symbols,
  touches,
  validScore,
  type Note,
  type Score,
} from './score.ts'
import {
  adjoint,
  apply,
  argument,
  distance,
  fidelity,
  initial,
  probabilities,
  state,
  type State,
} from './wave.ts'
import { circular, goalVector, isSketch, sketchOptions, weightsOf, type Sketch } from './distribution.ts'
import { compileDirect } from './compiler.ts'
import { withinLimits } from './synthesis.ts'
import { standard, validLimits, type Limits } from './targets.ts'

export const scopes = { grow: '保留原有门', edit: '只改一处', dial: '精调角度' } as const
export type Scope = keyof typeof scopes
type Action = 'link' | 'insert' | 'retune' | 'replace' | 'erase' | 'tail' | 'continue'
export type Evaluation = { overlap: number; tv: number; match: boolean }
export type Plan = {
  kind: Action
  removed: Note[]
  added: Note[]
  next: Score
  result: Evaluation
  description: string[]
  curve?: Curve
}
export type Curve = {
  average: number
  cosine: number
  sine: number
  angle: number
  peak: number
  flat: boolean
}
type Frames = { forward: State[]; reverse: State[] }
const rad = Math.PI / 180
const eps = 1e-11
const clip = (v: number) => Math.min(1, Math.max(0, v))
const tidy = (x: number) => Math.round(x * 1e10) / 1e10
const sameNote = (a: Note, b: Note) =>
  a.at === b.at && a.q === b.q && a.to === b.to && a.op === b.op && a.deg === b.deg
const name = (g: Note) => '第 ' + (g.at + 1) + ' 拍 ' + label(g)
function assess(v: State, goal: State, w: number[]): Evaluation {
  const overlap = fidelity(v, goal),
    tv = distance(probabilities(v), w)
  return { overlap, tv, match: overlap > 1 - 1e-9 && tv < 1e-8 }
}
function after(v: State, g: Note) {
  const x = v.slice()
  apply(x, g)
  return x
}
// The state to the right of each cut is brought back to that cut. For
// a local edit G, it is enough to evaluate |<reverse | G | forward>|².
function frames(s: Score, target: State): Frames {
  const gs = ordered(s.notes),
    forward = [initial(s.n)],
    reverse = Array<State>(gs.length + 1)
  reverse[gs.length] = target
  for (let k = 0; k < gs.length; k++) forward.push(after(forward[k], gs[k]))
  for (let i = gs.length - 1; i >= 0; i--) reverse[i] = after(reverse[i + 1], adjoint(gs[i]))
  return { forward, reverse }
}
// With one free RX, RY, RZ or CP, the squared overlap has one harmonic.
// Evaluate three distinct angles and solve for the maximum on a full turn.
// Global phases cancel, which also covers the controlled phase convention.
function fit(a: State, b: State, g: Note, buffer: State) {
  const sample = (deg: number) => {
    buffer.set(a)
    apply(buffer, { ...g, deg })
    return fidelity(buffer, b)
  }
  const zero = sample(0),
    half = sample(180),
    quarter = sample(90)
  const average = (zero + half) / 2,
    cosine = (zero - half) / 2,
    sine = quarter - average
  const radius = Math.hypot(cosine, sine),
    flat = radius < 1e-13
  const angle = flat ? circular(g.deg) : tidy(circular(Math.atan2(sine, cosine) / rad))
  return { average, cosine, sine, angle, peak: clip(average + radius), flat }
}
export function atAngle(curve: Curve, deg: number) {
  if (!Number.isFinite(deg)) throw Error('角度必须为有限值。')
  return clip(curve.average + curve.cosine * Math.cos(deg * rad) + curve.sine * Math.sin(deg * rad))
}
export function rotationCurve(s: Score, goal: Sketch, index: number): Curve {
  if (!validScore(s) || !isSketch(goal) || s.n !== goal.n || !integer(index, 0, s.notes.length - 1))
    throw Error('角度与谱面不匹配。')
  const g = ordered(s.notes)[index]
  if (!rotary(g.op)) throw Error('请选择 RX、RY、RZ 或 CP。')
  const { forward, reverse } = frames(s, goalVector(goal))
  return fit(forward[index], reverse[index + 1], g, initial(s.n))
}
export function dial(s: Score, goal: Sketch, index: number, angle: number): Plan {
  if (!Number.isFinite(angle) || Math.abs(angle) > 720) throw Error('请输入 −720° 到 720°。')
  const curve = rotationCurve(s, goal, index)
  const notes = ordered(s.notes),
    g = notes[index],
    t = { ...g, deg: angle }
  notes[index] = t
  const next = { ...s, notes }
  const result = assess(state(next, false), goalVector(goal), weightsOf(goal))
  if (Math.abs(atAngle(curve, angle) - result.overlap) > 1e-9) throw Error('角度复算不一致。')
  return {
    kind: 'retune',
    removed: [g],
    added: [t],
    next,
    result,
    curve,
    description: [name(g) + ' 改为 ' + label(t)],
  }
}
function gates(n: number) {
  const list: Note[] = []
  for (const op of symbols)
    for (let q = 0; q < n; q++) {
      if (!linked(op)) list.push(beat(op, q, 0))
      else for (let t = 0; t < n; t++) if (q !== t && (op === 'CX' || q < t)) list.push(beat(op, q, 0, t))
    }
  return list
}
const text = (kind: Action, removed: Note[], added: Note[]) => {
  if (kind === 'link') return added.map((g) => '接好' + name(g))
  if (kind === 'erase') return ['移除' + name(removed[0])]
  if (removed.length) return [name(removed[0]) + ' 改为 ' + label(added[0])]
  return added.map((g) => name(g))
}
const alphabetOrder = (notes: Note[]) =>
  notes.reduce((v, g) => v + (rotary(g.op) ? 100 : symbols.indexOf(g.op)), 0)
export type Search = { before: Evaluation | null; attempts: number; choices: Plan[]; message: string }
type Candidate = { hit?: boolean; kind: Action; added: Note[]; removed: Note[]; f: number; curve?: Curve }
function countCost(candidate: Candidate) {
  const { added, removed } = candidate
  return [
    added.length - removed.length,
    added.filter((g) => linked(g.op)).length - removed.filter((g) => linked(g.op)).length,
    alphabetOrder(added),
  ]
}
function merit(a: Candidate, b: Candidate) {
  return Number(!!b.hit) - Number(!!a.hit) || Math.round(b.f / eps) - Math.round(a.f / eps)
}
function compare(a: Candidate, b: Candidate) {
  const gap = merit(a, b)
  if (gap) return gap
  const x = countCost(a),
    y = countCost(b)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

export function findSteps(
  s: Score,
  goal: Sketch,
  limits: Limits = standard,
  scope: Scope = 'grow',
): Search {
  if (
    !validScore(s, true) ||
    !isSketch(goal) ||
    s.n !== goal.n ||
    !validLimits(limits) ||
    !Object.hasOwn(scopes, scope)
  )
    throw Error('请用相同轨数的有效目标与谱面。')
  const target = goalVector(goal),
    weights = weightsOf(goal)
  const existing = ordered(s.notes),
    open = existing.filter(pending),
    total = existing.length
  const before = open.length ? null : assess(state(s, false), target, weights)
  let attempts = 0
  const empty = (message: string) => ({ before, attempts, choices: [], message })
  if (limits.keep) return empty('已锁定原变换。要改变制备结果，请先在编排约束中解除锁定。')
  if (scope === 'dial' && open.length) return empty('补全联动门后才能扫描角度。')
  if (before?.match && scope !== 'dial') return empty('这份谱面已经制备出目标态。')
  if (open.length && s.n < 2) return empty('联动门还需要另一条轨道。请先增加轨道并将目标调到相同轨数。')
  if (open.length > 2) return empty('有三个以上的门还没接好。请先为它们选择终点，或用一键调优补全连线。')
  const work = initial(s.n),
    end = endOf(s)
  const best: Candidate[] = [],
    keys = new Set<string>()
  // Keep room for alternative families without ranking thousands of full
  // circuits. An edit is admissible only if its full, rescored circuit fits.
  const make = (x: Candidate) => {
    const next = existing.filter((g) => !x.removed.includes(g)).concat(x.added)
    return score(s.n, next, s.axes, next.some((g) => g.at >= s.steps) ? fitSteps(next, s.steps) : s.steps)
  }
  const put = (x: Candidate) => {
    // The fidelity deficit can be quadratic even when the TV error is
    // first-order. Never lose an exact match to a rounded fidelity tie.
    const near = x.f > 1 - 1.01e-9
    if (!near && before && scope !== 'dial' && x.f <= before.overlap + eps) return
    if (!near && best.length >= 18 && scope !== 'dial' && compare(best[best.length - 1], x) <= 0) return
    const candidate = make(x)
    if (!validScore(candidate) || !withinLimits(candidate, limits)) return
    if (near) x.hit = assess(state(candidate, false), target, weights).match
    if (!x.hit && before && scope !== 'dial' && x.f <= before.overlap + eps) return
    if (best.length >= 18 && scope !== 'dial' && compare(best[best.length - 1], x) <= 0) return
    const key = asKey(candidate) + (scope === 'dial' ? ':' + x.removed[0].at + ':' + x.removed[0].q : '')
    if (keys.has(key)) return
    keys.add(key)
    best.push(x)
    best.sort(compare)
    if (scope !== 'dial' && best.length > 18) best.pop()
  }
  const tryGate = (
    a: State,
    b: State,
    g: Note,
    kind: Action,
    remove: Note[] = [],
    front: Note[] = [],
    back: Note[] = [],
  ) => {
    attempts++
    if (rotary(g.op)) {
      const curve = fit(a, b, g, work)
      if (curve.flat && scope !== 'dial') return
      put({
        kind,
        removed: remove,
        added: [...front, { ...g, deg: curve.angle }, ...back],
        f: curve.peak,
        curve,
      })
    } else {
      work.set(a)
      apply(work, g)
      put({ kind, removed: remove, added: [...front, g, ...back], f: fidelity(work, b) })
    }
  }
  if (open.length) {
    // Two loose connections give at most 25 endpoint assignments. Preserve
    // every other slot and do not displace a block to make a new wire fit.
    const rest = existing.filter((g) => !pending(g))
    const finish = (added: Note[]) => {
      if (added.length === open.length) {
        attempts++
        const edit: Candidate = { kind: 'link', removed: open, added, f: 0 }
        const next = make(edit)
        if (validScore(next)) put({ ...edit, f: fidelity(state(next, false), target) })
        return
      }
      const g = open[added.length]
      for (let q = 0; q < s.n; q++) {
        if (q === g.q) continue
        const linked = { ...g, to: q }
        if (rest.concat(added).some((t) => t.at === g.at && touches(linked, t))) continue
        finish([...added, linked])
      }
    }
    finish([])
  } else {
    const { forward, reverse } = frames(s, target)
    const all = gates(s.n)
    if (scope === 'edit' || scope === 'dial') {
      existing.forEach((old, j) => {
        const a = forward[j],
          b = reverse[j + 1]
        if (rotary(old.op)) tryGate(a, b, old, 'retune', [old])
        if (scope === 'dial') return
        attempts++
        put({ kind: 'erase', added: [], removed: [old], f: fidelity(a, b) })
        for (const g of all) {
          if (g.q !== old.q && !(linked(g.op) && g.to === old.q)) continue
          if (g.q === old.q && g.to === old.to && g.op === old.op) continue
          if (existing.some((x) => x !== old && x.at === old.at && touches(g, x))) continue
          tryGate(a, b, { ...g, at: old.at }, 'replace', [old])
        }
      })
      if (scope === 'dial' && !attempts) return empty('谱面里没有旋转门。在参数可调的门上可以连续扫角。')
    } else if (total < Math.min(limits.maxGates, maxEvents)) {
      // Prefer the first free beat after the score. In an interior gap,
      // identical empty cuts are evaluated once, closest to the following gate.
      const tried = new Set<string>()
      for (let at = Math.min(maxSteps - 1, end); at >= 0; at--) {
        const j = existing.filter((g) => g.at < at).length
        const column = existing.filter((g) => g.at === at)
        for (const g of all) {
          if (column.some((h) => touches(h, g))) continue
          const key = [j, g.op, g.q, g.to].join(':')
          if (tried.has(key)) continue
          tried.add(key)
          tryGate(forward[j], reverse[j], { ...g, at }, 'insert')
        }
      }
      if (!best[0]?.hit) {
        if (end + 2 <= maxSteps && total + 2 <= Math.min(maxEvents, limits.maxGates)) {
          const original = forward[total]
          const fixed = all.filter((g) => !rotary(g.op)),
            rotations = all.filter((g) => rotary(g.op))
          for (const g of fixed) {
            const first = { ...g, at: end },
              last = { ...g, at: end + 1 }
            const v = after(original, g),
              reverseEnd = after(target, adjoint(g))
            for (const h of all) tryGate(v, target, { ...h, at: end + 1 }, 'tail', [], [first])
            for (const h of rotations)
              tryGate(original, reverseEnd, { ...h, at: end }, 'tail', [], [], [last])
          }
        }

        for (const added of pairTails(forward[total], target, end)) {
          if (!added.length || added.at(-1)!.at >= maxSteps || total + added.length > maxEvents) continue
          attempts++
          const final = forward[total].slice()
          for (const note of added) apply(final, note)
          if (assess(final, target, weights).match)
            put({ kind: 'continue', removed: [], added, f: fidelity(final, target) })
        }
        // A known preparation can continue an arbitrary opening when both
        // produce the same intermediate state. This is a state goal starting
        // from zero. It says nothing about other inputs of the two prefixes.
        for (const route of sketchOptions(goal)) {
          const path = ordered(route.score.notes)
          const v = initial(s.n)
          for (let k = 0; k < path.length; k++) {
            if (fidelity(v, forward[total]) > 1 - eps && path.length - k + total <= maxEvents) {
              const added = path.slice(k).map((g) => ({ ...g, at: end + g.at - path[k].at }))
              if (added.at(-1)!.at < maxSteps) {
                attempts++
                const final = forward[total].slice()
                for (const note of added) apply(final, note)
                if (assess(final, target, weights).match)
                  put({ kind: 'continue', removed: [], added, f: fidelity(final, target) })
              }
            }
            apply(v, path[k])
          }
        }
      }
    } else return empty('门数已达上限。可以尝试「只改一处」或调整编排约束。')
  }
  // Ties between retained candidates respect the current cost preference.
  const weight = (x: Candidate) => {
    const choice = make(x)
    if (limits.priority === 'depth') return counts(choice).depth
    const gates = compileDirect(choice).gates
    return limits.priority === 'cz' ? gates.filter((g) => g[0] === 'CZ').length : gates.length
  }
  const priorities = new Map(best.map((x) => [x, weight(x)]))
  best.sort((a, b) => merit(a, b) || priorities.get(a)! - priorities.get(b)! || compare(a, b))
  const choices: Plan[] = []
  const types = new Map<string, number>()
  for (const x of best) {
    const next = make(x)
    const result = assess(state(next, false), target, weights)
    if (Math.abs(result.overlap - x.f) > 1e-8) throw Error('候选未通过独立正向复算。')
    const category = x.kind + ':' + x.added.map((g) => g.op + g.q + ',' + g.to).join('/')
    const repeats = types.get(category) ?? 0
    if (scope !== 'dial' && repeats >= 2) continue
    types.set(category, repeats + 1)
    choices.push({
      kind: x.kind,
      removed: x.removed,
      added: x.added,
      next,
      result,
      description: text(x.kind, x.removed, x.added),
      ...(x.curve ? { curve: x.curve } : {}),
    })
    if (scope !== 'dial' && choices.length >= 5) break
  }
  if (!choices.length)
    return empty(
      open.length
        ? '原拍没有满足约束的接线位置。请移开同列的门或检查约束。'
        : '在这些改动和约束内没有找到更接近目标的一步。试试另一种改法，或回到画板比较完整制备方案。',
    )
  return { before, attempts, choices, message: '' }
}
export const rotIndex = (s: Score, p: Plan) =>
  ordered(s.notes).findIndex((g) => p.removed.length === 1 && sameNote(g, p.removed[0]))
export function firstStep(s: Score, p: Plan) {
  if ((p.kind !== 'tail' && p.kind !== 'continue') || p.added.length < 2) return p.next
  const notes = s.notes.concat(p.added[0])
  return score(s.n, notes, s.axes, p.added[0].at >= s.steps ? fitSteps(notes, s.steps) : s.steps)
}
export function moveReport(s: Score, goal: Sketch, limits: Limits, scope: Scope, choice: Plan) {
  return {
    format: 'qits.move.1',
    initial: s,
    goal,
    limits,
    scope,
    input: 'zero',
    basis: 'before readout',
    change: { kind: choice.kind, remove: choice.removed, add: choice.added },
    next: choice.next,
    cost: counts(choice.next),
    result: choice.result,
    curve: choice.curve ?? null,
  }
}
export function replayMove(input: unknown) {
  if (
    !exact(input, [
      'format',
      'initial',
      'goal',
      'limits',
      'scope',
      'input',
      'basis',
      'change',
      'next',
      'cost',
      'result',
      'curve',
    ]) ||
    input.format !== 'qits.move.1' ||
    !validScore(input.initial, true) ||
    !validScore(input.next) ||
    !validLimits(input.limits) ||
    !isSketch(input.goal) ||
    typeof input.scope !== 'string' ||
    !Object.hasOwn(scopes, input.scope) ||
    input.limits.keep
  )
    throw Error('无法核验这次局部改动。')
  const s = input.initial,
    goal = input.goal,
    limits = input.limits,
    scope = input.scope as Scope
  const existing = findSteps(s, goal, limits, scope)
  const key = asKey(input.next)
  if (scope === 'dial') {
    const updated = ordered(input.next.notes)
    if (
      !exact(input.change, ['kind', 'remove', 'add']) ||
      !Array.isArray(input.change.remove) ||
      input.change.remove.length !== 1
    )
      throw Error('精调需要唯一的原门。')
    const marker = input.change.remove[0]
    for (const p of existing.choices) {
      if (!marker || !sameNote(p.removed[0], marker)) continue
      const i = rotIndex(s, p)
      if (i === -1 || !updated[i]) continue
      const result = dial(s, goal, i, updated[i].deg)
      if (asKey(result.next) === key) return moveReport(s, goal, limits, scope, result)
    }
  } else {
    const p = existing.choices.find((p) => asKey(p.next) === key)
    if (p) return moveReport(s, goal, limits, scope, p)
  }
  throw Error('局部改动与原谱、目标或约束不符。')
}

// For a two-component state any differing wire can be used as a control.
// Orient the two components so that the control reads 0 in branch A and
// 1 in B. A CX then changes just branch B. Re-weight only after all other
// differences are cleared, and re-apply the target phase in that frame.
function pairTails(input: State, wanted: State, start: number) {
  const width = Math.log2(input.length / 2)
  const p = probabilities(input),
    q = probabilities(wanted)
  const support = (v: number[]) => v.flatMap((a, i) => (a > 1e-12 ? [i] : []))
  const sources = support(p),
    dest = support(q)
  const list: Note[][] = []
  if (sources.length !== 2 || dest.length !== 2) return list
  const slots = Array.from({ length: width }, (_, i) => i)
  const differing = (words: number[]) => slots.filter((i) => ((words[0] ^ words[1]) >> i) & 1)
  const first = (words: number[], i: number) => ((words[0] >> i) & 1 ? [words[1], words[0]] : words)
  const left = differing(sources),
    right = differing(dest)
  for (const wire of left)
    for (const root of right) {
      if (left.includes(root) && wire !== root) continue
      const [u, v] = first(sources, wire),
        [a, b] = first(dest, root)
      const alpha = argument(input, v) - argument(input, u),
        beta = argument(wanted, b) - argument(wanted, a)
      const path: Note[] = []
      const add = (op: Note['op'], from: number, to = -1, deg = 0) =>
        path.push(beat(op, from, start + path.length, to, deg))
      const phase = (value: number) => {
        const deg = tidy(circular(value))
        if (!deg) return
        const op =
          deg === 90
            ? 'S'
            : deg === -90
              ? 'SDG'
              : Math.abs(deg) === 180
                ? 'Z'
                : deg === 45
                  ? 'T'
                  : deg === -45
                    ? 'TDG'
                    : 'RZ'
        add(op, root, -1, deg)
      }
      const swap = (k: number) => (((k >> wire) ^ (k >> root)) & 1 ? k ^ (1 << wire) ^ (1 << root) : k)
      let x = swap(u),
        y = swap(v)
      if (root !== wire) add('SWAP', wire, root)
      const angle = tidy(
        (2 *
          (Math.atan2(Math.sqrt(q[b]), Math.sqrt(q[a])) - Math.atan2(Math.sqrt(p[v]), Math.sqrt(p[u])))) /
          rad,
      )
      if (Math.abs(angle) > 1e-8) {
        for (const i of slots)
          if (i !== root && ((x ^ y) >> i) & 1) {
            add('CX', root, i)
            y ^= 1 << i
          }
        phase(-alpha)
        add('RY', root, -1, angle)
        phase(beta)
      } else phase(beta - alpha)
      for (const i of slots) if (((x ^ y ^ (a ^ b)) >> i) & 1) add('CX', root, i)
      for (const i of slots) if (((x ^ a) >> i) & 1) add('X', i)
      list.push(path)
    }
  return list
}
