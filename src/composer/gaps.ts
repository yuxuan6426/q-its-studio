// A puzzle contains only a partial score, a target state and shuffled
// alternatives. Find every legal completion without a hidden answer key.
import { exact, integer } from '../lab/engine.ts'
import {
  axisName,
  beat,
  label,
  linked,
  ordered,
  rotary,
  score,
  validScore,
  type Note,
  type Score,
} from './score.ts'
import {
  goalVector,
  isSketch,
  preparationCheck,
  shapeOf,
  weightsOf,
  type Sketch,
} from './distribution.ts'
import { distance, fidelity, probabilities, state } from './wave.ts'
import { groupReadouts, rankStates } from './distinguish.ts'

export const slotsLimit = 4
export type Card = { format: 'qits.gaps.1'; base: Score; target: Sketch; slots: Note[][] }
export type Picks = number[]
type Answer = { picks: Picks; overlap: number; tv: number; pass: boolean }
export type Deck = { card: Card; table: Answer[]; solutions: Answer[] }
const options = 4
const free = -1
export const emptyPicks = (card: Card) => Array<number>(card.slots.length).fill(free)
const goodPicks = (x: unknown, size: number): x is Picks =>
  Array.isArray(x) && x.length === size && [...x].every((q) => integer(q, free, options - 1))
const geometry = (g: Note) => [g.at, Math.min(g.q, g.to), Math.max(g.q, g.to)].join('/')
const line = (base: Score, notes: Note[]) =>
  score(base.n, [...base.notes, ...notes], base.axes, base.steps)
function insert(card: Card, picks: Picks) {
  return line(
    card.base,
    picks.flatMap((v, i) => (v === free ? [] : [card.slots[i][v]])),
  )
}
function same(a: Picks, b: Picks) {
  return a.every((v, i) => v === b[i])
}
function checkCard(x: unknown): asserts x is Card {
  const error = () => Error('题目需要完整的谱面片段、目标态与 1 至 4 个可填位置。')
  if (
    !exact(x, ['format', 'base', 'target', 'slots']) ||
    x.format !== 'qits.gaps.1' ||
    !validScore(x.base) ||
    !isSketch(x.target) ||
    x.base.n !== x.target.n ||
    !Array.isArray(x.slots) ||
    !integer(x.slots.length, 1, slotsLimit)
  )
    throw error()
  const base = x.base
  const positions: Note[] = []
  for (const group of x.slots) {
    if (
      !Array.isArray(group) ||
      group.length !== options ||
      ![...group].every((note) => note && typeof note === 'object' && validScore(line(base, [note])))
    )
      throw error()
    const where = geometry(group[0])
    if (group.some((g) => geometry(g) !== where) || new Set(group.map(label)).size !== options)
      throw Error('每一格需要四种不同的可用门，轨道和拍号必须相同。')
    positions.push(group[0])
  }
  if (!validScore(line(base, positions))) throw Error('缺拍的位置重叠或门数超过上限。')
}
export function openDeck(x: unknown): Deck {
  checkCard(x)
  const card = x
  const target = goalVector(card.target),
    weights = weightsOf(card.target)
  const table: Answer[] = []
  // All choices in a slot have the same footprint. Complete enumeration
  // costs at most 4^4 pure-state simulations, including imported cards.
  for (let k = 0; k < options ** card.slots.length; k++) {
    const picks = card.slots.map((_, i) => (k >> (2 * i)) & 3)
    const v = state(insert(card, picks), false)
    const overlap = fidelity(v, target),
      tv = distance(probabilities(v), weights)
    table.push({ picks, overlap, tv, pass: overlap > 1 - 1e-9 && tv < 1e-8 })
  }
  const solutions = table.filter((r) => r.pass)
  if (!solutions.length) throw Error('这些选项无法制备目标态，请检查目标和备选门。')
  if (solutions.length === table.length)
    throw Error('任意填法都能得到同一目标，请改藏一个能改变输出的门。')
  return { card, table, solutions }
}

function compare(picks: Picks, winner: Picks) {
  return picks.flatMap((p, i) => (p !== free && p !== winner[i] ? [i] : []))
}
export function grade(deck: Deck, picks: Picks) {
  const { card, solutions } = deck
  if (!goodPicks(picks, card.slots.length)) throw Error('缺拍的选择编号有误。')
  const current = insert(card, picks)
  const { overlap, tv, match } = preparationCheck(current, card.target)
  const p = probabilities(state(current, false)),
    q = weightsOf(card.target)
  const aligned = p.reduce((total, x, i) => total + Math.sqrt(x * q[i]), 0) ** 2
  const phaseOnly = !match && tv < 1e-8 && aligned > 1 - 1e-9
  const waiting = picks.indexOf(free)
  const changes = solutions
    .map((s) => ({ picks: s.picks, edit: compare(picks, s.picks) }))
    .sort((a, b) => a.edit.length - b.edit.length)
  const fits = changes.filter((t) => !t.edit.length).length
  const pass = waiting === -1 && match
  return {
    current,
    overlap,
    tv,
    pass,
    phaseOnly,
    filled: waiting === -1,
    match,
    fits,
    required: changes[0].edit.length,
    preferred: changes[0].picks,
    next: pass ? -1 : (changes[0].edit[0] ?? waiting),
  }
}
export function possibilities(deck: Deck, picks: Picks, at: number) {
  if (!goodPicks(picks, deck.card.slots.length) || !integer(at, 0, picks.length - 1))
    throw Error('请先选定一个缺拍。')
  return deck.card.slots[at].map((g, k) => {
    const trial = picks.map((x, i) => (i === at ? k : x))
    const { fits, overlap, tv, required } = grade(deck, trial)
    return { gate: g, fits, overlap, tv, required }
  })
}
// The two states are rotated by the same readout. Choose it without
// using the hidden gate order and without exposing a solution to the UI.
export function compareGaps(deck: Deck, picks: Picks, rank = true) {
  const { card } = deck
  const score = grade(deck, picks).current
  const basis = axisName(score)
  const current = state(score, false),
    target = goalVector(card.target)
  const best = rank ? rankStates(score, current, target).options[0].basis : basis
  const result = (axis: string) => {
    const p = groupReadouts(score, axis, current),
      q = groupReadouts(score, axis, target)
    return { basis: axis, p, q, tv: distance(p, q) }
  }
  return { original: result(basis), best: result(best), z: result('Z'.repeat(score.n)) }
}

// Deterministic variation permits replay without an account or a clock.
function draw(seed: number) {
  let x = seed >>> 0
  return <T>(items: T[]) => {
    const out = items.slice()
    for (let i = out.length - 1; i > 0; i--) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0
      const j = Math.floor((x / 4294967296) * (i + 1))
      const t = out[i]
      out[i] = out[j]
      out[j] = t
    }
    return out
  }
}
function variants(note: Note) {
  const { op, q, to, at, deg } = note
  const values = linked(op)
    ? [
        beat('CX', q, at, to),
        beat('CX', to, at, q),
        beat('CZ', q, at, to),
        beat('SWAP', q, at, to),
        beat('CP', q, at, to, 90),
        beat('CP', q, at, to, -90),
      ]
    : [
        beat('H', q, at),
        beat('X', q, at),
        beat('S', q, at),
        beat('Z', q, at),
        beat('SX', q, at),
        beat('Y', q, at),
        beat('T', q, at),
        beat('SDG', q, at),
      ]
  if (rotary(op))
    values.unshift(
      ...[90, -90, 45, -45, 180, -180].map((d) =>
        beat(op, q, at, to, deg + d > 720 || deg + d < -720 ? deg + d - Math.sign(deg) * 720 : deg + d),
      ),
    )
  const seen = new Set([label(note)])
  return values.filter((g) => {
    const key = label(g)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
// Prefer alternatives that actually change the prepared state when this
// slot alone is replaced. Some inactive linked gates admit no such choice.
function slot(
  notes: Note[],
  s: Score,
  index: number,
  ref: Float64Array,
  shuffle: ReturnType<typeof draw>,
) {
  const g = notes[index]
  const candidates = shuffle(variants(g))
  const different: Note[] = [],
    equivalent: Note[] = []
  for (const a of candidates) {
    const other = state({ ...s, notes: notes.map((v, i) => (i === index ? a : v)) }, false)
    if (fidelity(other, ref) < 1 - 1e-6) different.push(a)
    else equivalent.push(a)
  }
  if (!different.length) return null
  const alternatives = [...different, ...equivalent].slice(0, options - 1)
  return shuffle([g, ...alternatives])
}

export function selectableGaps(source: Score) {
  if (!validScore(source)) throw Error('请先补全谱面的连线。')
  const notes = ordered(source.notes),
    target = state(source, false)
  const pick = draw(93)
  return notes.flatMap((_, i) => (slot(notes, source, i, target, pick) ? [i] : []))
}
export function createDeck(source: Score, hidden: number[], seed: number) {
  if (!validScore(source) || !integer(seed, 0, 4294967295)) throw Error('请选择连线完整的谱面。')
  const notes = ordered(source.notes),
    ref = state(source, false)
  if (
    !Array.isArray(hidden) ||
    !integer(hidden.length, 1, slotsLimit) ||
    new Set(hidden).size !== hidden.length ||
    ![...hidden].every((v) => integer(v, 0, notes.length - 1))
  )
    throw Error('请隐藏 1 至 4 个不同的门。')
  const shuffle = draw(seed)
  const base = { ...source, notes: notes.filter((_, i) => !hidden.includes(i)) }
  const slots = [...hidden]
    .sort((a, b) => a - b)
    .map((i) => {
      const choices = slot(notes, source, i, ref, shuffle)
      if (!choices) throw Error('这格的备选门都没有改变目标态，请换一个位置。')
      return choices
    })
  return openDeck({ format: 'qits.gaps.1', base, target: shapeOf(source), slots })
}
export function randomDeck(source: Score, hiding: number, seed: number) {
  if (!integer(seed, 0, 4294967295) || !integer(hiding, 1, slotsLimit)) throw Error('题目参数有误。')
  const selections = draw(seed)(selectableGaps(source))
  if (!selections.length) throw Error('先放一个会改变输出的门，再来试试。')
  return createDeck(source, selections.slice(0, hiding), seed)
}
export function solutionReport(deck: Deck, picks: Picks) {
  const { current, pass, overlap, tv } = grade(deck, picks)
  if (!pass || !deck.solutions.some((x) => same(x.picks, picks)))
    throw Error('请先完成全部空格并达到目标态。')
  return {
    format: 'qits.filled.1',
    card: deck.card,
    picks: picks.slice(),
    score: current,
    overlap,
    tv,
    alternatives: deck.solutions.length,
    combinations: deck.table.length,
  }
}
