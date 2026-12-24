import { exact, integer, isNum } from '../lab/engine.ts'
import {
  beat,
  blank,
  makeCompact,
  maxEvents,
  score,
  validScore,
  word,
  type Note,
  type Score,
} from './score.ts'
import { distance, fidelity, probabilities, state, type State } from './wave.ts'
export type Kind = 'cat' | 'minus' | 'uniform' | 'one' | 'zero' | 'ones' | 'cluster' | 'word' | 'duo'
export type Target = { kind: Kind; n: number; bits: string[]; weight: number; phase: number }
export const nameOf: Record<Kind, string> = {
  cat: '同步亮起',
  minus: '反相合奏',
  uniform: '铺满所有格',
  one: '一盏灯',
  zero: '回到起点',
  ones: '全部翻转',
  cluster: '相邻连锁',
  word: '指定读数',
  duo: '两种读数',
}
export const goal = (kind: Kind, n: number, bits: string[] = [], weight = 0.5, phase = 0): Target => ({
  kind,
  n,
  bits,
  weight,
  phase,
})
export const validWord = (v: unknown, n: number) =>
  typeof v === 'string' && v.length === n && /^[01]+$/.test(v)
export function validTarget(t: unknown): t is Target {
  if (
    !exact(t, ['kind', 'n', 'bits', 'weight', 'phase']) ||
    !integer(t.n, 1, 6) ||
    !isNum(t.weight, 0, 1) ||
    !isNum(t.phase, -360, 360) ||
    typeof t.kind !== 'string' ||
    !Object.hasOwn(nameOf, t.kind) ||
    !Array.isArray(t.bits)
  )
    return false
  const n = t.n
  return (
    t.bits.length === (t.kind === 'word' ? 1 : t.kind === 'duo' ? 2 : 0) &&
    new Set(t.bits).size === t.bits.length &&
    t.bits.every((x) => validWord(x, n)) &&
    (t.kind === 'duo' || (t.weight === 0.5 && t.phase === 0))
  )
}
export function describeTarget(t: Target) {
  const a = word(0, t.n),
    b = '1'.repeat(t.n)
  switch (t.kind) {
    case 'cat':
    case 'minus':
      return a + ' 和 ' + b + ' 各半，相对相位 ' + (t.kind === 'minus' ? '180°' : '0°')
    case 'uniform':
      return (1 << t.n) + ' 个读数等概率、同相位'
    case 'one':
      return t.n + ' 位 W 态，每次只有一个 1，各位置等概率、同相位'
    case 'zero':
      return '确定读出 ' + a
    case 'ones':
      return '确定读出 ' + b
    case 'cluster':
      return '每轨先做 H，再对相邻轨施加 CZ'
    case 'word':
      return '确定读出 ' + t.bits[0]
    case 'duo':
      return (
        t.bits[0] +
        ' 占 ' +
        Number((t.weight * 100).toPrecision(7)) +
        '%，' +
        t.bits[1] +
        ' 占 ' +
        Number(((1 - t.weight) * 100).toPrecision(7)) +
        '%。相对相位 ' +
        Number(t.phase.toFixed(6)) +
        '°'
      )
  }
}
function branches(t: Target): [number, number, number, number] {
  return t.kind === 'duo'
    ? [parseInt(t.bits[0], 2), parseInt(t.bits[1], 2), t.weight, t.phase]
    : [0, (1 << t.n) - 1, 0.5, t.kind === 'minus' ? 180 : 0]
}
// Compute the target without evaluating the circuit that will prepare it.
export function targetState(t: Target) {
  if (!validTarget(t)) throw Error('目标超出可验证范围。')
  const n = t.n,
    count = 1 << n,
    v = new Float64Array(count * 2)
  if (t.kind === 'one') {
    for (let q = 0; q < n; q++) v[2 << q] = 1 / Math.sqrt(n)
  } else if (t.kind === 'uniform' || t.kind === 'cluster') {
    for (let i = 0; i < count; i++) {
      let a = 1 / Math.sqrt(count)
      if (t.kind === 'cluster') for (let q = 0; q < n - 1; q++) if (((i >> q) & 3) === 3) a = -a
      v[2 * i] = a
    }
  } else if (['cat', 'minus', 'duo'].includes(t.kind)) {
    const [a, b, w, phase] = branches(t)
    v[2 * a] = Math.sqrt(w)
    v[2 * b] = Math.sqrt(1 - w) * Math.cos((phase * Math.PI) / 180)
    v[2 * b + 1] = Math.sqrt(1 - w) * Math.sin((phase * Math.PI) / 180)
  } else v[2 * (t.kind === 'word' ? parseInt(t.bits[0], 2) : t.kind === 'ones' ? count - 1 : 0)] = 1
  return v
}
export function prepare(t: Target) {
  if (!validTarget(t)) throw Error('目标设置不完整。')
  const n = t.n,
    list: Note[] = []
  const add = (...args: Parameters<typeof beat>) => list.push(beat(...args))
  if (t.kind === 'one') {
    add('X', 0, 0)
    // Controlled Ry sends the remaining excitation down the chain. Undo the
    // previous excited bit only on the branch that moved to the next site.
    for (let q = 0; q < n - 1; q++) {
      const half = (Math.acos(1 / Math.sqrt(n - q)) * 180) / Math.PI
      add('RY', q + 1, list.length, -1, half)
      add('CX', q, list.length, q + 1)
      add('RY', q + 1, list.length, -1, -half)
      add('CX', q, list.length, q + 1)
      add('CX', q + 1, list.length, q)
    }
  } else if (t.kind === 'uniform' || t.kind === 'cluster') {
    for (let q = 0; q < n; q++) add('H', q, 0)
    if (t.kind === 'cluster') for (let q = 0; q < n - 1; q++) add('CZ', q, 1 + (q % 2), q + 1)
  } else if (['cat', 'minus', 'duo'].includes(t.kind)) {
    const [a, b, w, phase] = branches(t)
    const changed = Array.from({ length: n }, (_, i) => i).filter((i) => ((a ^ b) >> i) & 1)
    const lead = changed[0]
    if (w === 0.5) add('H', lead, 0)
    else add('RY', lead, 0, -1, (2 * Math.acos(Math.sqrt(w)) * 180) / Math.PI)
    if (phase) add(Math.abs(phase) === 180 ? 'Z' : 'RZ', lead, list.length, -1, phase)
    for (let i = 1; i < changed.length; i++) add('CX', changed[i - 1], list.length, changed[i])
    for (let q = 0; q < n; q++) if (a & (1 << q)) add('X', q, list.length)
  } else {
    const v = t.kind === 'word' ? parseInt(t.bits[0], 2) : t.kind === 'ones' ? (1 << n) - 1 : 0
    for (let q = 0; q < n; q++) if (v & (1 << q)) add('X', q, 0)
  }
  const result = makeCompact(score(n, list))
  if (!validScore(result) || fidelity(state(result), targetState(t)) < 1 - 1e-10)
    throw Error('目标制备复算失败。')
  return result
}
export function targetCheck(s: Score, t: Target) {
  const ok = s.n === t.n && validScore(s)
  const ref: State = targetState(t)
  const overlap = ok ? fidelity(state(s, false), ref) : 0
  const tv = ok ? distance(probabilities(state(s)), probabilities(ref)) : 1
  return { overlap, tv, match: ok && tv < 1e-8 && overlap > 1 - 1e-9 && s.axes.every((x) => x === 'Z') }
}
export function starter() {
  return score(3, [
    beat('H', 0, 0),
    beat('X', 2, 1),
    beat('CX', 0, 2, 1),
    beat('X', 2, 3),
    beat('CX', 1, 5, 2),
  ])
}
export function spread(s: Score) {
  const width = Math.max(1, ...s.notes.map((x) => x.at))
  if (width >= 5) return s
  return score(
    s.n,
    s.notes.map((x) => ({ ...x, at: Math.round((x.at * 5) / width) })),
    s.axes,
  )
}
export const presets: { name: string; detail: string; make: () => Score }[] = [
  { name: '三轨合奏', detail: '让 000 和 111 一起亮起', make: starter },
  { name: '双轨联动', detail: '只保留相同的读数', make: () => spread(prepare(goal('cat', 2))) },
  {
    name: '单轨回声',
    detail: '两次叠加之间调节相位',
    make: () => score(1, [beat('H', 0, 0), beat('RZ', 0, 2, -1, 120), beat('H', 0, 5)]),
  },
  {
    name: '四轨连锁',
    detail: '切换测量方向寻找相位痕迹',
    make: () => spread(prepare(goal('cluster', 4))),
  },
  { name: '只亮一盏', detail: '三位 W 态，沿轨道传递一次激发', make: () => prepare(goal('one', 3)) },
  {
    name: '远程交换',
    detail: '追踪原生门与输出映射',
    make: () => score(4, [beat('X', 0, 0), beat('CX', 0, 2, 3), beat('SWAP', 0, 5, 2)]),
  },
  {
    name: '不等权叠加',
    detail: '001 和 110 按 7 比 3 出现',
    make: () => spread(prepare(goal('duo', 3, ['001', '110'], 0.7, 90))),
  },
  { name: '六轨齐奏', detail: '八拍同时创作六个比特', make: () => prepare(goal('cat', 6)) },
  { name: '空白谱面', detail: '每一格都由你决定', make: () => blank(3) },
]
export type Limits = {
  maxGates: number
  maxTwo: number
  maxDepth: number
  priority: 'cz' | 'depth' | 'gates'
  keep: boolean
}
export const standard: Limits = {
  maxGates: maxEvents,
  maxTwo: maxEvents,
  maxDepth: maxEvents,
  priority: 'cz',
  keep: false,
}
export function validLimits(v: unknown): v is Limits {
  return (
    exact(v, ['maxGates', 'maxTwo', 'maxDepth', 'priority', 'keep']) &&
    integer(v.maxGates, 0, maxEvents) &&
    integer(v.maxDepth, 0, maxEvents) &&
    integer(v.maxTwo, 0, maxEvents) &&
    ['cz', 'depth', 'gates'].some((k) => v.priority === k) &&
    typeof v.keep === 'boolean'
  )
}
