import { isNum } from '../lab/engine.ts'
import {
  beat,
  counts,
  linked,
  makeCompact,
  ordered,
  pending,
  rotary,
  score,
  touches,
  validScore,
  word,
  type Note,
  type Score,
  type SymbolName,
} from './score.ts'

// Interleave real and imaginary components, indexed by |q(n−1)…q0⟩.
// This engine previews an edit without starting a Python worker or contacting a service.
export type State = Float64Array
export type Complex = [number, number]
const rad = Math.PI / 180,
  K = Math.SQRT1_2
const small = (x: number) => (Math.abs(x) < 1e-14 ? 0 : x)
export function initial(n: number, input = 0): State {
  const a = new Float64Array(2 << n)
  a[input * 2] = 1
  return a
}
function phase(v: State, index: number, c: number, s: number) {
  const x = v[index],
    y = v[index + 1]
  v[index] = x * c - y * s
  v[index + 1] = x * s + y * c
}
function exchange(v: State, i: number, j: number) {
  const a = v[i],
    b = v[i + 1]
  v[i] = v[j]
  v[i + 1] = v[j + 1]
  v[j] = a
  v[j + 1] = b
}
export function apply(v: State, { q, to, op, deg }: Note) {
  const mask = 2 << q,
    other = 2 << to
  if (linked(op)) {
    if (to < 0 || q === to) throw Error('请先给联动门选择另一条轨，或由助教补全。')
    const angle = op === 'CZ' ? Math.PI : deg * rad,
      c = Math.cos(angle),
      s = Math.sin(angle)
    for (let i = 0; i < v.length; i += 2)
      if (i & mask) {
        if (op === 'CX') {
          if (!(i & other)) exchange(v, i, i | other)
        } else if (op === 'SWAP') {
          if (!(i & other)) exchange(v, i, (i ^ mask) | other)
        } else if (i & other) phase(v, i, c, s)
      }
    return
  }
  const angle =
    (op === 'SX'
      ? 90
      : op === 'SXDG'
        ? -90
        : op === 'Z'
          ? 180
          : op === 'S'
            ? 90
            : op === 'SDG'
              ? -90
              : op === 'T'
                ? 45
                : op === 'TDG'
                  ? -45
                  : deg) * rad
  const c = Math.cos(angle / 2),
    s = Math.sin(angle / 2)
  for (let i = 0; i < v.length; i += 2)
    if (!(i & mask)) {
      const j = i | mask,
        a = v[i],
        b = v[i + 1],
        d = v[j],
        e = v[j + 1]
      switch (op) {
        case 'X':
          exchange(v, i, j)
          break
        case 'Y':
          v[i] = e
          v[i + 1] = -d
          v[j] = -b
          v[j + 1] = a
          break
        case 'H':
          v[i] = (a + d) * K
          v[i + 1] = (b + e) * K
          v[j] = (a - d) * K
          v[j + 1] = (b - e) * K
          break
        case 'RZ':
          phase(v, i, c, -s)
          phase(v, j, c, s)
          break
        case 'RY':
          v[i] = c * a - s * d
          v[i + 1] = c * b - s * e
          v[j] = s * a + c * d
          v[j + 1] = s * b + c * e
          break
        case 'SX':
        case 'SXDG':
        case 'RX':
          v[i] = c * a + s * e
          v[i + 1] = c * b - s * d
          v[j] = c * d + s * b
          v[j + 1] = c * e - s * a
          if (op !== 'RX') {
            phase(v, i, c, s)
            phase(v, j, c, s)
          }
          break
        default:
          phase(v, j, Math.cos(angle), Math.sin(angle))
      }
    }
}
export function readings(s: Score) {
  return s.axes.flatMap((b, q) =>
    b === 'Z' ? [] : [beat(b === 'X' ? 'RY' : 'RX', q, s.steps, -1, b === 'X' ? -90 : 90)],
  )
}
export function state(s: Score, read = true, steps = s.steps, input = 0, preview = false) {
  const v = initial(s.n, input)
  for (const t of ordered(s.notes)) if (t.at < steps && (!preview || !pending(t))) apply(v, t)
  if (read) for (const r of readings(s)) apply(v, r)
  return v
}
export function probabilities(v: State) {
  const p = Array.from({ length: v.length / 2 }, (_, i) => small(v[2 * i] ** 2 + v[2 * i + 1] ** 2))
  const sum = p.reduce((x, y) => x + y, 0)
  return p.map((x) => x / sum)
}
export function localAxis(v: State, q: number) {
  let x = 0,
    y = 0,
    z = 0
  for (let i = 0; i < v.length; i += 2)
    if (!(i & (2 << q))) {
      const j = i | (2 << q),
        a = v[i],
        b = v[i + 1],
        c = v[j],
        d = v[j + 1]
      x += 2 * (a * c + b * d)
      y += 2 * (a * d - b * c)
      z += a * a + b * b - c * c - d * d
    }
  return [small(x), small(y), small(z)]
}
export const argument = (v: State, i: number) =>
  small(Math.atan2(small(v[2 * i + 1]), small(v[2 * i])) / rad)
function dot(a: State, b: State): Complex {
  let x = 0,
    y = 0
  for (let i = 0; i < a.length; i += 2) {
    x += a[i] * b[i] + a[i + 1] * b[i + 1]
    y += a[i] * b[i + 1] - a[i + 1] * b[i]
  }
  return [x, y]
}
export const fidelity = (a: State, b: State) =>
  a.length === b.length ? Math.min(1, Math.hypot(...dot(a, b)) ** 2) : 0
export const distance = (a: number[], b: number[]) =>
  a.length !== b.length ? 1 : a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / 2
// |tr(U^†V)/d|² checks one common global phase across ALL columns. Comparing
// only computational-basis truth tables misses coherent relative phase errors.
export function processOverlap(a: Score, b: Score) {
  if (!validScore(a) || !validScore(b) || a.n !== b.n || a.axes.join() !== b.axes.join()) return 0
  let x = 0,
    y = 0
  for (let k = 0; k < 1 << a.n; k++) {
    const [dx, dy] = dot(state(a, false, a.steps, k), state(b, false, b.steps, k))
    x += dx
    y += dy
  }
  return Math.min(1, (x * x + y * y) / (1 << (a.n * 2)))
}
export function sampleFrequencies(p: number[], shots: number, seed: number) {
  let x = seed >>> 0
  const bins = Array(p.length).fill(0) as number[]
  for (let k = 0; k < shots; k++) {
    // Mulberry32. A zero seed still produces a non-constant sequence.
    x = (x + 0x6d2b79f5) >>> 0
    let y = x
    y = Math.imul(y ^ (y >>> 15), 1 | y)
    y ^= y + Math.imul(y ^ (y >>> 7), 61 | y)
    let r = ((y ^ (y >>> 14)) >>> 0) / 4294967296,
      i = 0
    while (i < p.length - 1 && r >= p[i]) {
      r -= p[i]
      i++
    }
    bins[i]++
  }
  return bins
}
export function flipNoise(p: number[], n: number, rates: number[], channels?: number[][]) {
  const out = p.slice()
  for (let q = 0; q < n; q++) {
    const [p01, p10] = channels?.[q] ?? rates
    const mask = 1 << q
    for (let i = 0; i < p.length; i++)
      if (!(i & mask)) {
        const a = out[i],
          b = out[i | mask]
        out[i] = a * (1 - p01 / 100) + (b * p10) / 100
        out[i | mask] = (a * p01) / 100 + b * (1 - p10 / 100)
      }
  }
  return out
}
export const validBins = (raw: unknown, n: number, shots: number): raw is number[] =>
  Array.isArray(raw) &&
  raw.length === 1 << n &&
  Array.from(raw).every((v) => Number.isInteger(v) && isNum(v, 0, shots)) &&
  raw.reduce((a, b) => a + b, 0) === shots
export const probabilityEntries = (v: State) =>
  probabilities(v).map((p, i) => ({
    p,
    i,
    name: word(i, Math.log2(v.length / 2)),
    phase: argument(v, i),
  }))
const inverse: Partial<Record<SymbolName, SymbolName>> = {
  X: 'X',
  Y: 'Y',
  Z: 'Z',
  H: 'H',
  CZ: 'CZ',
  CX: 'CX',
  SWAP: 'SWAP',
  S: 'SDG',
  SDG: 'S',
  SX: 'SXDG',
  SXDG: 'SX',
  T: 'TDG',
  TDG: 'T',
}
const angleZ: Partial<Record<SymbolName, number>> = { Z: 180, S: 90, SDG: -90, T: 45, TDG: -45 }
const angleX: Partial<Record<SymbolName, number>> = { X: 180, SX: 90, SXDG: -90 }
const angle = (n: number) => (((n % 360) + 540) % 360) - 180
export function adjoint(g: Note): Note {
  return { ...g, op: inverse[g.op] ?? g.op, deg: rotary(g.op) ? -g.deg : g.deg }
}
function rotation(t: Note): [SymbolName, number] | null {
  if (t.op in angleZ) return ['RZ', angleZ[t.op]!]
  if (t.op in angleX) return ['RX', angleX[t.op]!]
  if (t.op === 'Y') return ['RY', 180]
  if (['RX', 'RY', 'RZ', 'CP'].includes(t.op)) return [t.op, t.deg]
  return null
}
function merged(a: Note, b: Note): Note | undefined | null {
  const reverse = a.q === b.to && a.to === b.q && a.op === b.op && ['CZ', 'CP', 'SWAP'].includes(a.op)
  if (!reverse && (a.q !== b.q || a.to !== b.to)) return null
  if (inverse[a.op] === b.op) return
  const aRot = rotation(a),
    bRot = rotation(b)
  if (!aRot || !bRot || aRot[0] !== bRot[0]) return null
  const n = angle(aRot[1] + bRot[1])
  if (Math.abs(n) < 1e-9) return
  const op = aRot[0]
  const short =
    op === 'RZ'
      ? Math.abs(n) === 180
        ? 'Z'
        : n === 90
          ? 'S'
          : n === -90
            ? 'SDG'
            : n === 45
              ? 'T'
              : n === -45
                ? 'TDG'
                : null
      : op === 'RX'
        ? Math.abs(n) === 180
          ? 'X'
          : n === 90
            ? 'SX'
            : n === -90
              ? 'SXDG'
              : null
        : op === 'RY' && Math.abs(n) === 180
          ? 'Y'
          : op === 'CP' && Math.abs(n) === 180
            ? 'CZ'
            : null
  return beat(short ?? op, a.q, a.at, a.to, n)
}
export function simplify(s: Score) {
  if (!validScore(s)) throw Error('先补全线路。')
  const out: Note[] = [],
    steps: string[] = []
  for (const t of ordered(s.notes)) {
    const r = rotation(t)
    if (r && Math.abs(angle(r[1])) < 1e-9) {
      steps.push('去掉整圈旋转 ' + t.op + '。')
      continue
    }
    const i = out.findLastIndex((x) => touches(x, t, false))
    if (i < 0) {
      out.push(t)
      continue
    }
    const old = out[i],
      m = merged(old, t)
    if (m === null) {
      out.push(t)
      continue
    }
    out.splice(i, 1)
    if (m) out.splice(i, 0, m)
    steps.push(
      m
        ? '把 ' + old.op + '、' + t.op + ' 合并为 ' + m.op + '。'
        : '抵消 ' + old.op + ' 和 ' + t.op + '。',
    )
  }
  const next = makeCompact(score(s.n, out, s.axes))
  const overlap = processOverlap(s, next)
  if (overlap < 1 - 1e-10) throw Error('未通过等价检验，已保留原稿。')
  if (counts(next).beats < counts(s).beats) steps.push('把互不影响的操作排到同一拍，收起空拍。')
  return { score: next, changes: steps, overlap }
}
