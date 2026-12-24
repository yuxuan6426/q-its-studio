import { beat, counts, makeCompact, ordered, score, validScore, type Note, type Score } from './score.ts'
import { goal, prepare, targetCheck, type Target, type Limits } from './targets.ts'
import { gateErrors, type GateChoice } from './requests.ts'
import { compileDirect } from './compiler.ts'

// Small verified families. Search only for alternative ways to prepare a
// specified input state. This does NOT preserve the action on every input.
function fanout(t: Target) {
  if (!['cat', 'minus', 'duo'].includes(t.kind)) return []
  const n = t.n
  const bits = t.kind === 'duo' ? t.bits : ['0'.repeat(n), '1'.repeat(n)]
  const phase = t.kind === 'minus' ? 180 : t.phase
  if (t.weight === 0 || t.weight === 1) return [prepare(goal('word', n, [bits[t.weight === 0 ? 1 : 0]]))]
  const candidates: Score[] = []
  const a = parseInt(bits[0], 2),
    b = parseInt(bits[1], 2)
  const differing = Array.from({ length: n }, (_, q) => q).filter((q) => ((a ^ b) >> q) & 1)
  for (const flip of [0, 1]) {
    const from = flip ? b : a
    const ratio = flip ? 1 - t.weight : t.weight
    const angle = flip ? -phase : phase
    for (let root = 0; root < differing.length; root++) {
      for (const shape of ['tree', 'chain'] as const) {
        const rootQ = differing[root]
        const order = [
          rootQ,
          ...differing
            .filter((q) => q !== rootQ)
            .sort((u, v) => Math.abs(u - rootQ) - Math.abs(v - rootQ)),
        ]
        const ops: Note[] = []
        const add = (g: Note) => ops.push({ ...g, at: ops.length })
        add(
          ratio === 0.5
            ? beat('H', rootQ, 0)
            : beat('RY', rootQ, 0, -1, (Math.acos(Math.sqrt(ratio)) * 360) / Math.PI),
        )
        // Double the number of correlated wires each round, or cascade along a
        // chain. In the two branches they hold opposite computational bits.
        let active = 1
        while (active < order.length) {
          const take = Math.min(shape === 'tree' ? active : 1, order.length - active)
          for (let j = 0; j < take; j++) add(beat('CX', order[active - 1 - j], 0, order[active + j]))
          active += take
        }
        if (angle % 360 !== 0) {
          const last = order.at(-1)!
          add(beat(Math.abs(angle) === 180 ? 'Z' : 'RZ', last, 0, -1, angle))
        }
        for (let q = 0; q < n; q++) if (from & (1 << q)) add(beat('X', q, 0))
        candidates.push(makeCompact(score(n, ops)))
      }
    }
  }
  return candidates
}
function spell(g: Note) {
  const { q, to: t, op, deg } = g
  const h = (v: number) => beat('H', v, 0),
    z = (v: number) => beat('Z', v, 0)
  const cx = (a: number, b: number) => beat('CX', a, 0, b)
  const rz = (d: number) => beat('RZ', q, 0, -1, d)
  const ry = (d: number) => beat('RY', q, 0, -1, d)
  const rx = (d: number) => beat('RX', q, 0, -1, d)
  const alternatives: Note[][] = []
  switch (op) {
    case 'CX':
      alternatives.push([h(t), beat('CZ', q, 0, t), h(t)])
      for (const gate of [beat('CZ', q, 0, t), beat('CP', q, 0, t, 180)]) {
        alternatives.push([beat('RY', t, 0, -1, -90), gate, beat('RY', t, 0, -1, 90)])
      }
      break
    case 'CZ':
      alternatives.push([h(t), cx(q, t), h(t)], [beat('CP', q, 0, t, 180)])
      break
    case 'H':
      alternatives.push([z(q), ry(90)], [rz(180), ry(90)])
      break
    case 'X':
      alternatives.push([rx(180)], [h(q), z(q), h(q)], [beat('SX', q, 0), beat('SX', q, 0)])
      break
    case 'Y':
      alternatives.push([ry(180)])
      break
    case 'Z':
      alternatives.push([rz(180)], [beat('S', q, 0), beat('S', q, 0)], [h(q), beat('X', q, 0), h(q)])
      break
    case 'RZ':
      if (deg === 90 || deg === -90) alternatives.push([beat(deg > 0 ? 'S' : 'SDG', q, 0)])
      if (deg === 45 || deg === -45) alternatives.push([beat(deg > 0 ? 'T' : 'TDG', q, 0)])
      break
    case 'RY':
      alternatives.push([rx(90), rz(deg), rx(-90)])
      break
  }
  return [[g], ...alternatives]
}
function allowedVersion(v: Score, request: GateChoice) {
  if (!gateErrors(v, request).length) return v
  const ops: Note[] = []
  for (const g of ordered(v.notes)) {
    const choices = spell(g)
    // In state preparation the first H on an untouched |0> may use Ry(90)
    // instead. A complete target-state check still follows all rewriting.
    if (g.op === 'X' && ops.every((t) => t.q !== g.q && t.to !== g.q))
      choices.push([beat('RY', g.q, 0, -1, 180)])
    if (g.op === 'H' && ops.every((t) => t.q !== g.q && t.to !== g.q))
      choices.splice(1, 0, [beat('RY', g.q, 0, -1, 90)])
    const option = choices.find((seq) => !gateErrors(score(v.n, seq), request).length)
    if (!option) return null
    for (const o of option) ops.push({ ...o, at: ops.length })
  }
  if (ops.length > 64) return null
  return makeCompact(score(v.n, ops))
}
export function withinLimits(s: Score, limits: Limits) {
  const m = counts(s)
  return m.depth <= limits.maxDepth && m.total <= limits.maxGates && m.two <= limits.maxTwo
}
export function synthesize(t: Target, limits: Limits, request: GateChoice) {
  const original = prepare(t)
  const list = [original, ...fanout(t)]
  const seen = new Set<string>()
  const accepted = []
  for (const candidate of list) {
    const s = allowedVersion(candidate, request)
    if (!s || !validScore(s) || !withinLimits(s, limits)) continue
    const key = JSON.stringify(s.notes)
    if (seen.has(key)) continue
    seen.add(key)
    if (!targetCheck(s, t).match) continue
    const cost = counts(s)
    const native = compileDirect(s)
    const cz = native.gates.filter((x) => x[0] === 'CZ').length
    const primary =
      limits.priority === 'depth' ? cost.depth : limits.priority === 'cz' ? cz : native.gates.length
    accepted.push({ s, primary, cost, cz })
  }
  accepted.sort(
    (x, y) =>
      x.primary - y.primary || x.cost.total - y.cost.total || x.cz - y.cz || x.cost.depth - y.cost.depth,
  )
  const selected = accepted[0]?.s ?? original
  return {
    selected,
    alternatives: accepted.length,
    changed: JSON.stringify(selected) !== JSON.stringify(original),
  }
}
