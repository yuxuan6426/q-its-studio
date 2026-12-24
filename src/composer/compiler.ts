import { exact, integer } from '../lab/engine.ts'
import { controls, line, station, status } from '../lab/evidence.ts'
import { beat, ordered, validScore, type Note, type Score } from './score.ts'
import { apply, initial, readings, state } from './wave.ts'
export const nativeNames = ['X2P', 'X2M', 'Y2P', 'Y2M', 'RZ', 'CZ'] as const
export type NativeName = (typeof nativeNames)[number]
// Native qubits are positions on a compact, ordered physical path.
// A final permutation is part of the program, including a virtual SWAP.
export type Native = [NativeName, number, number]
export type Compiler = 'direct' | 'cqlib' | 'enhanced' | 'qiskit'
export const compilerName = {
  direct: '基础分解',
  cqlib: 'CQLib',
  enhanced: 'CQLib · 增强',
  qiskit: 'Qiskit',
}
export type Program = { engine: Compiler; gates: Native[]; layout: number[] }
export type Verified = Program & { size: number; cz: number; depth: number; error: number }
export const maxNative = 320
const tau = Math.PI * 2
const unit = Array.from({ length: 6 }, (_, q) => q)
export const identity = (n: number) => unit.slice(0, n)
export const adjacent = (q: number, v: number) =>
  station.edges.some((e) => (e[0] === q && e[1] === v) || (e[1] === q && e[0] === v))
export function paths(n: number) {
  if (!integer(n, 1, 6)) return []
  const out: number[][] = []
  const walk = (path: number[]) => {
    if (path.length === n) {
      if (n === 1 || path[0] < path.at(-1)!) out.push(path)
      return
    }
    const q = path.at(-1)!
    for (const [a, b] of station.edges) {
      const next = q === a ? b : q === b ? a : -1
      if (next >= 0 && !path.includes(next)) walk([...path, next])
    }
  }
  station.gate.forEach((_, q) => walk([q]))
  // Single-qubit snapshots are a search heuristic, never a fidelity promise.
  const cost = (p: number[]) => p.reduce((s, q) => s + station.gate[q] + 100 * (1 - station.read0[q]), 0)
  return out.sort((p, q) => cost(p) - cost(q) || p.join('-').localeCompare(q.join('-')))
}
const caution = new Set(controls.filter((b) => status(b) !== '已完成对照').map(line))
// Q32 had a low |1⟩ hit rate in the dedicated input check. Keep it
// selectable, but avoid it in the initial demonstration path.
export const flagged = (p: number[]) =>
  p.includes(32) ||
  p.some((q, i) => i > 0 && caution.has(Math.min(p[i - 1], q) + '-' + Math.max(p[i - 1], q)))
export function defaultPath(n: number) {
  const candidates = paths(n)
  if (n === 3) return [13, 20, 26]
  return candidates.find((p) => p[0] === 20 && (n === 1 || p[1] === 26) && !flagged(p)) ?? candidates[0]
}
export function validPath(p: unknown, n: number, hardware: boolean): p is number[] {
  return (
    integer(n, 1, 6) &&
    Array.isArray(p) &&
    p.length === n &&
    new Set(p).size === n &&
    [...p].every((q, i) => integer(q, 0, 65) && (hardware ? i === 0 || adjacent(q, p[i - 1]) : q === i))
  )
}
export const measured = (p: number[]) => [...p].sort((a, b) => a - b)
export const outputs = (r: Program, p: number[]) => r.layout.map((q) => p[q])
export function fromRaw(raw: number[], r: Program, p: number[]) {
  const positions = outputs(r, p).map((q) => measured(p).indexOf(q))
  return raw.map((_, i) => raw[permute(i, positions)])
}
export const permute = (index: number, map: number[]) =>
  map.reduce((r, q, j) => r | (((index >> j) & 1) << q), 0)
export function asNote([op, q, arg]: Native) {
  if (op === 'RZ') return beat(op, q, 0, -1, (arg * 180) / Math.PI)
  if (op === 'CZ') return beat(op, q, 0, arg)
  return beat(op[0] === 'X' ? 'RX' : 'RY', q, 0, -1, op.endsWith('P') ? 90 : -90)
}
export function checkProgram(r: unknown, n: number): r is Program {
  if (
    !exact(r, ['engine', 'gates', 'layout']) ||
    typeof r.engine !== 'string' ||
    !Object.hasOwn(compilerName, r.engine) ||
    !validPermutation(r.layout, n) ||
    !Array.isArray(r.gates) ||
    r.gates.length > 3500
  )
    return false
  const active = new Set<number>()
  for (const g of r.gates) {
    if (!Array.isArray(g) || g.length !== 3 || !nativeNames.includes(g[0]) || !integer(g[1], 0, n - 1))
      return false
    const [op, q, x] = g
    active.add(q)
    if (op === 'RZ') {
      if (!Number.isFinite(x) || Math.abs(x) > tau + 1e-10) return false
    } else if (op === 'CZ') {
      if (!integer(x, 0, n - 1) || Math.abs(x - q) !== 1) return false
      active.add(x)
    } else if (x !== 0) return false
  }
  return active.size === n
}
export function validPermutation(v: unknown, n: number): v is number[] {
  return (
    integer(n, 1, 6) &&
    Array.isArray(v) &&
    v.length === n &&
    [...v].every((x) => integer(x, 0, n - 1)) &&
    new Set(v).size === n
  )
}
export function verify(s: Score, r: Program): Verified {
  if (!validScore(s) || !checkProgram(r, s.n)) throw Error('未通过原生门或线路映射检查。')
  const layers = Array(s.n).fill(0) as number[]
  let cz = 0
  const ops = r.gates.map((g) => {
    const [op, q, t] = g
    if (op === 'CZ') {
      cz++
      layers[q] = layers[t] = Math.max(layers[q], layers[t]) + 1
    } else layers[q]++
    return asNote(g)
  })
  let re = 0,
    im = 0,
    error = 0
  const width = 1 << s.n
  const index = Array.from({ length: width }, (_, i) => 2 * permute(i, r.layout))
  // Fix a single phase against the first non-zero component. Numerically
  // compare each matrix element, also when a whole input column changed sign.
  for (let k = 0; k < width; k++) {
    const v = initial(s.n, k)
    for (const g of ops) apply(v, g)
    const u = state(s, true, s.steps, k)
    if (!k) {
      let best = -1
      for (let j = 0; j < width; j++) {
        const a = u[2 * j],
          b = u[2 * j + 1],
          c = v[index[j]],
          d = v[index[j] + 1],
          p = a * a + b * b
        if (p > best) {
          best = p
          re = c * a + d * b
          im = d * a - c * b
        }
      }
      const norm = Math.hypot(re, im)
      if (norm < 1e-12) throw Error('编译后的线路与原稿不等价。')
      re /= norm
      im /= norm
    }
    for (let j = 0; j < width; j++) {
      const a = u[2 * j],
        b = u[2 * j + 1],
        c = v[index[j]],
        d = v[index[j] + 1]
      error = Math.max(error, Math.hypot(a * re - b * im - c, a * im + b * re - d))
    }
  }
  if (!Number.isFinite(error) || error > 3e-8) throw Error('编译后的线路与原稿不等价。')
  return { ...r, cz, size: ops.length, depth: Math.max(...layers), error }
}
export function bare({ engine, gates, layout }: Program): Program {
  return { engine, gates, layout }
}
export function nativeCode(r: Program, path = identity(r.layout.length)) {
  if (
    !checkProgram(bare(r), path.length) ||
    (!validPath(path, r.layout.length, true) && !validPath(path, r.layout.length, false))
  )
    throw Error('原生线路无效。')
  const lines = r.gates.map(
    ([op, q, x]) =>
      op + ' Q' + path[q] + (op === 'CZ' ? ' Q' + path[x] : op === 'RZ' ? ' ' + decimal(x) : ''),
  )
  return [...lines, ...measured(path).map((q) => 'M Q' + q)].join('\n')
}
function decimal(v: number) {
  return v === 0 ? '0' : v.toFixed(16).replace(/0+$/, '').replace(/\.$/, '').replace(/^-0$/, '0')
}
export type Origin = {
  operation: Note | null
  kind: 'logical' | 'readout' | 'idle'
  before: number[]
  after: number[]
  start: number
  stop: number
  routing: number
}
export function traceDirect(s: Score) {
  const origins: Origin[] = []
  return { program: decompose(s, origins), origins }
}
export function compileDirect(s: Score) {
  return decompose(s)
}
function decompose(s: Score, origins?: Origin[]): Program {
  if (!validScore(s)) throw Error('请补全联动门。')
  const r: Program = { engine: 'direct', layout: identity(s.n), gates: [] }
  const add = (op: NativeName, q: number, x = 0) => {
    r.gates.push([op, q, x])
  }
  const z = (q: number, deg: number) => {
    if (deg % 360 !== 0) add('RZ', q, ((deg % 360) * Math.PI) / 180)
  }
  const cx = (q: number, t: number) => {
    add('Y2M', t)
    add('CZ', q, t)
    add('Y2P', t)
  }
  const swap = (q: number, t: number) => {
    cx(q, t)
    cx(t, q)
    cx(q, t)
    r.layout = r.layout.map((w) => (w === q ? t : w === t ? q : w))
  }
  for (const g of actionList(s)) {
    const origin: Origin = {
      operation: g,
      kind: g.at === s.steps ? 'readout' : 'logical',
      before: [...r.layout],
      after: [],
      start: r.gates.length,
      stop: -1,
      routing: 0,
    }
    if (g.op === 'SWAP') {
      const m = r.layout
      ;[m[g.q], m[g.to]] = [m[g.to], m[g.q]]
      origins?.push({ ...origin, after: [...m], stop: r.gates.length })
      continue
    }
    const t = r.layout[g.to]
    let q = r.layout[g.q]
    if (g.to >= 0)
      while (Math.abs(q - t) > 1) {
        const v = q + Math.sign(t - q)
        swap(q, v)
        q = v
      }
    origin.routing = r.gates.length - origin.start
    const n = g.deg
    switch (g.op) {
      case 'CX':
        cx(q, t)
        break
      case 'CZ':
        add('CZ', q, t)
        break
      case 'CP':
        z(q, n / 2)
        z(t, n / 2)
        cx(q, t)
        z(t, -n / 2)
        cx(q, t)
        break
      case 'H':
        z(q, 180)
        add('Y2P', q)
        break
      case 'X':
        add('X2P', q)
        add('X2P', q)
        break
      case 'Y':
        add('Y2P', q)
        add('Y2P', q)
        break
      case 'Z':
        z(q, 180)
        break
      case 'RZ':
        z(q, n)
        break
      case 'S':
      case 'SDG':
      case 'T':
      case 'TDG':
        z(q, (g.op[0] === 'S' ? 90 : 45) * (g.op.length === 1 ? 1 : -1))
        break
      case 'SX':
      case 'SXDG':
        add(g.op === 'SX' ? 'X2P' : 'X2M', q)
        break
      case 'RY':
      case 'RX': {
        const x = g.op === 'RX'
        if (n === 90 || n === -90) add(x ? (n > 0 ? 'X2P' : 'X2M') : n > 0 ? 'Y2P' : 'Y2M', q)
        else {
          add(x ? 'Y2M' : 'X2P', q)
          z(q, n)
          add(x ? 'Y2P' : 'X2M', q)
        }
      }
    }
    origins?.push({ ...origin, after: [...r.layout], stop: r.gates.length })
  }
  for (let i = 0; i < s.n; i++)
    if (!r.gates.some(([op, q, t]) => i === q || (op === 'CZ' && i === t))) {
      const start = r.gates.length
      add('Y2P', i)
      add('Y2M', i)
      origins?.push({
        operation: null,
        kind: 'idle',
        before: [...r.layout],
        after: [...r.layout],
        start,
        stop: start + 2,
        routing: 0,
      })
    }
  return r
}
export function rankPrograms(ps: Verified[], priority: 'depth' | 'cz' | 'gates' = 'cz') {
  return [...ps].sort(
    (a, b) =>
      Number(a.size > maxNative) - Number(b.size > maxNative) ||
      (priority === 'depth' ? a.depth - b.depth : priority === 'gates' ? a.size - b.size : a.cz - b.cz) ||
      a.cz - b.cz ||
      a.depth - b.depth ||
      a.size - b.size ||
      a.engine.localeCompare(b.engine),
  )
}
export function backToBench(r: Program) {
  if (
    r.layout.length !== 2 ||
    r.gates.length > 24 ||
    r.layout[0] !== 0 ||
    r.gates.some(
      ([op, , x]) =>
        op === 'RZ' && Math.abs((180 * x) / Math.PI - Math.round((180 * x) / Math.PI)) > 1e-8,
    )
  )
    return
  return r.gates.map(([op, q, t]) => [
    op,
    op === 'CZ' ? 0 : q,
    op === 'RZ' ? Math.round((180 * t) / Math.PI) : 0,
  ])
}
export const actionList = (s: Score): Note[] => [...ordered(s.notes), ...readings(s)]
