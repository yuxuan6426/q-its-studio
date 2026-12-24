// Two logical wires. Displayed words and bases are q1 q0 (little endian).
// Only the native subset is exported. Never send text from an editor to a device.
import { labels, total, same, type Cells, wilson } from '../domain/physics.ts'
export { labels, total, same, wilson }
export type { Cells }
export const ops = ['Y2P', 'Y2M', 'X2P', 'X2M', 'RZ', 'CZ'] as const
export type Op = (typeof ops)[number]
export type Bit = 0 | 1
export type Gate = [Op, Bit, number]
export type Axis = number | 'Y'
export type Axes = [Axis, Axis]
export type Design = { gates: Gate[]; axes: Axes }
export type Vec = [number, number]
export type State = [Vec, Vec, Vec, Vec]
export type Pair = [number, number]
export type Noise = [number, number]
export const wireOrder: Pair = [0, 1]
export const zz: Axes = [0, 0],
  xx: Axes = [90, 90]
export const gate = (g: Op, q: Bit = 0, deg = 0): Gate => [g, g === 'CZ' ? 0 : q, g === 'RZ' ? deg : 0]
export const maxGates = 24
export function axisName(a: Axis) {
  return a === 'Y' ? 'Y' : a === 90 ? 'X' : a === 0 ? 'Z' : a + '°'
}
export function axesName(axes: Axes) {
  return axes
    .map(axisName)
    .join(axes.some((x) => typeof x === 'number' && x !== 0 && x !== 90) ? ' / ' : '')
}
export const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const pct = (p: number, d = 1) => (100 * p).toFixed(d) + '%'
export const isNum = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max
export const integer = (x: unknown, min: number, max: number): x is number =>
  isNum(x, min, max) && Number.isInteger(x)
export function exact(x: unknown, keys: string[]): x is Record<string, unknown> {
  return (
    !!x &&
    typeof x === 'object' &&
    !Array.isArray(x) &&
    Object.keys(x).length === keys.length &&
    keys.every((k) => Object.hasOwn(x, k))
  )
}
export const isAxis = (x: unknown): x is Axis => x === 'Y' || integer(x, -180, 180)
export function validDesign(d: unknown): d is Design {
  return (
    exact(d, ['gates', 'axes']) &&
    Array.isArray(d.axes) &&
    d.axes.length === 2 &&
    d.axes.every(isAxis) &&
    Array.isArray(d.gates) &&
    d.gates.length <= maxGates &&
    d.gates.every(
      (x) =>
        Array.isArray(x) &&
        x.length === 3 &&
        ops.includes(x[0]) &&
        integer(x[1], 0, x[0] === 'CZ' ? 0 : 1) &&
        integer(x[2], -360, 360) &&
        (x[0] === 'RZ' || x[2] === 0),
    )
  )
}
export const isCounts = (c: unknown, n: number): c is Cells =>
  Array.isArray(c) &&
  c.length === 4 &&
  Array.from(c).every((k) => integer(k, 0, n)) &&
  c.reduce((s, v) => s + v, 0) === n
export const isNoise = (n: unknown): n is Noise =>
  Array.isArray(n) && n.length === 2 && n.every((x) => integer(x, 0, 30))
export const design = (gates: Gate[], axes: Axes = zz): Design => ({ gates, axes })
export function bell(deg = 0, axes: Axes = xx): Design {
  const z = ((deg % 360) + 360) % 360
  return design(
    [
      gate('Y2P'),
      gate('Y2P', 1),
      gate('CZ'),
      gate('Y2M', 1),
      ...(z === 180 ? [] : [gate('RZ', 0, z === 0 ? 180 : z - 180)]),
    ],
    axes,
  )
}
export const rotation = (a: Axis, q: Bit): Gate[] =>
  a === 0
    ? []
    : a === 90
      ? [gate('Y2M', q)]
      : a === 'Y'
        ? [gate('X2P', q)]
        : [gate('X2M', q), gate('RZ', q, a), gate('X2P', q)]
export function rotated(d: Design) {
  return [...d.gates, ...rotation(d.axes[1], 0), ...rotation(d.axes[0], 1)]
}
export function prep(state: string, axes: Axes = zz) {
  const forQ = (s: string, q: Bit): Gate[] =>
    s === '+'
      ? [gate('Y2P', q)]
      : s === '-'
        ? [gate('Y2M', q)]
        : [gate('Y2P', q), gate(s === '1' ? 'Y2P' : 'Y2M', q)]
  if (!/^[01+-]{2}$/.test(state)) throw Error('制备标签有误')
  return design([...forQ(state[1], 0), ...forQ(state[0], 1)], axes)
}
export function ramsey(deg: number): Design {
  return design([
    gate('Y2P'),
    ...(!deg ? [] : [gate('RZ', 0, deg)]),
    gate('Y2M'),
    gate('Y2P', 1),
    gate('Y2M', 1),
  ])
}
export function fromKey(key: string): Design {
  const [kind, v, t] = key.split('.')
  const axes = (s: string): Axes =>
    s.includes(',')
      ? (s.split(',').map(Number) as Axes)
      : (s.split('').map((x) => (x === 'X' ? 90 : x === 'Z' ? 0 : x === 'Y' ? 'Y' : NaN)) as Axes)
  if (kind === 'bell') return bell(+v, axes(t))
  if (kind === 'ramsey') return ramsey(+v)
  if (kind === 'omit')
    return design(
      bell(180).gates.filter((x) => x[0] !== 'CZ'),
      axes(v),
    )
  if (kind.startsWith('ctrl')) return prep(kind.slice(4), axes(v))
  throw Error('未知实验')
}
export function nativeLine([op, q, deg]: Gate, [a, b]: Pair = wireOrder) {
  if (op === 'CZ') return 'CZ Q' + a + ' Q' + b
  return op + ' Q' + (q ? b : a) + (op === 'RZ' ? ' ' + Number(((deg * Math.PI) / 180).toFixed(12)) : '')
}
export function compile(d: Design, pair: Pair = wireOrder) {
  if (
    !validDesign(d) ||
    pair.length !== 2 ||
    pair[0] === pair[1] ||
    !pair.every((k) => integer(k, 0, 999))
  )
    throw Error('线路参数无效')
  const gates = rotated(d)
  // Explicit identities on idle wires for devices that require active measured wires.
  for (const q of [0, 1] as const)
    if (!gates.some(([g, k]) => g === 'CZ' || k === q)) gates.push(gate('Y2P', q), gate('Y2M', q))
  return [...gates.map((g) => nativeLine(g, pair)), 'M Q' + pair[0], 'M Q' + pair[1]].join('\n')
}
export function parsePrep(raw: string): Gate[] {
  if (raw.length > 2048) throw Error('线路文本过长')
  const result: Gate[] = []
  for (const [i, s] of raw.split('\n').entries()) {
    const line = s.split('#')[0].trim().toUpperCase()
    if (!line) continue
    if (/^CZ\s+Q(0\s+Q1|1\s+Q0)$/.test(line)) {
      result.push(gate('CZ'))
      continue
    }
    const m = /^(X2P|X2M|Y2P|Y2M|RZ)\s+Q([01])(?:\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+)))?$/.exec(line)
    if (!m || (m[1] === 'RZ') !== (m[3] !== undefined))
      throw Error('第 ' + (i + 1) + ' 行格式不符。只写 Q0、Q1 上的制备门，读出由下方测量轴生成。')
    const x = (Number(m[3] || 0) * 180) / Math.PI
    if (!Number.isFinite(x) || Math.abs(x - Math.round(x)) > 1e-5 || Math.abs(Math.round(x)) > 360)
      throw Error('第 ' + (i + 1) + ' 行的 RZ 角度须是 ±360° 内整度对应的弧度值。')
    result.push(gate(m[1] as Op, Number(m[2]) as Bit, Math.round(x)))
  }
  if (result.length > maxGates) throw Error('制备区最多 ' + maxGates + ' 个门')
  return result
}
const H = Math.SQRT1_2
const clean = (v: number) => (Math.abs(v) < 1e-13 ? 0 : Math.abs(1 - v) < 1e-13 ? 1 : v)
export function ket(gates: Gate[], input = 0): State {
  const s = [0, 1, 2, 3].map((i) => [i === input ? 1 : 0, 0]) as State
  for (const [op, q, theta] of gates) {
    if (op === 'CZ') {
      s[3] = [-s[3][0], -s[3][1]]
      continue
    }
    const mask = 1 << q
    for (let i = 0; i < 4; i++) {
      if (i & mask) continue
      const j = i | mask,
        [a, b] = s[i],
        [c, d] = s[j]
      if (op === 'RZ') {
        const t = (theta * Math.PI) / 360,
          u = Math.cos(t),
          v = Math.sin(t)
        s[i] = [a * u + b * v, b * u - a * v]
        s[j] = [c * u - d * v, d * u + c * v]
        continue
      }
      const sign = op.endsWith('P') ? 1 : -1
      if (op[0] === 'Y') {
        s[i] = [H * (a - sign * c), H * (b - sign * d)]
        s[j] = [H * (c + sign * a), H * (d + sign * b)]
      } else {
        s[i] = [H * (a + sign * d), H * (b - sign * c)]
        s[j] = [H * (c + sign * b), H * (d - sign * a)]
      }
    }
  }
  return s.map((v) => v.map(clean)) as State
}
export function probs(state: State): Cells {
  return state.map(([x, y]) => clean(x * x + y * y)) as unknown as Cells
}
export const ideal = (d: Design) => probs(ket(rotated(d)))
export const corr = (p: Cells) => clean((p[0] + p[3] - p[1] - p[2]) / total(p))
export const normalize = (c: Cells) => c.map((x) => x / total(c)) as unknown as Cells
export const tv = (a: Cells, b: Cells) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / 2
export const matches = (p: Cells) => (p[0] + p[3]) / total(p)
export function concurrence(v: State) {
  const [[a, b], [c, d], [e, f], [g, h]] = v
  return clean(2 * Math.hypot(a * g - b * h - c * e + d * f, a * h + b * g - c * f - d * e))
}
export function bloch(state: State, wire: Bit) {
  let x = 0,
    y = 0,
    z = 0
  const m = 1 << wire
  for (let i = 0; i < 4; i++)
    if (!(i & m)) {
      const [a, b] = state[i],
        [c, d] = state[i | m]
      x += 2 * (a * c + b * d)
      y += 2 * (a * d - b * c)
      z += a * a + b * b - c * c - d * d
    }
  return [clean(x), clean(y), clean(z)] as [number, number, number]
}
// Noise values are percentages P(1|0), P(0|1), shared by both independent channels.
// The cloud simulator uses a documented heterogeneous profile. Offsets
// are percentage points relative to the Q0 base. Mirrors tianyan_bridge.py.
export function profile([a, b]: Noise, n: number): Noise[] {
  return [
    [0, 0],
    [2, 4],
    [1, 2],
    [4, 6],
    [3, 3],
    [5, 5],
  ]
    .slice(0, n)
    .map(([x, y]) => [a + x, b + y])
}
export const noiseText = (v: Noise, n: number) =>
  profile(v, n)
    .map(([a, b], q) => 'Q' + q + ' 为 ' + a + '% / ' + b + '%')
    .join('，')
export function confuse(p: Cells, noise: Noise, second: Noise = noise): Cells {
  const out = [0, 0, 0, 0]
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      let v = p[i]
      for (const m of [1, 2]) {
        const [f0, f1] = m === 1 ? noise : second
        const flip = (i & m ? f1 : f0) / 100
        v *= (i ^ j) & m ? flip : 1 - flip
      }
      out[j] += v
    }
  return out as unknown as Cells
}
export function generator(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function sample(p: Cells, n: number, seed: number): Cells {
  if (
    !Array.isArray(p) ||
    p.length !== 4 ||
    !integer(n, 1, 8192) ||
    !integer(seed, 0, 4294967295) ||
    !p.every((x) => isNum(x, -1e-9, 1 + 1e-9)) ||
    Math.abs(total(p) - 1) > 1e-8
  )
    throw Error('采样参数异常')
  const rand = generator(seed),
    out = [0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    const u = rand()
    out[u < p[0] ? 0 : u < p[0] + p[1] ? 1 : u < p[0] + p[1] + p[2] ? 2 : 3]++
  }
  return out as unknown as Cells
}
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
export const shotsList = [64, 128, 256, 512, 1024, 2048]
export const templates = {
  phi: ['相位与纠缠', bell(0, xx)],
  anti: ['反相 Bell 态', bell(180, xx)],
  fringe: ['单比特干涉', ramsey(90)],
  omit: ['省略 CZ 对照', fromKey('omit.ZX')],
  bias: ['读出标定', prep('10')],
  empty: ['空白线路', design([])],
} satisfies Record<string, [string, Design]>
export type Template = keyof typeof templates
