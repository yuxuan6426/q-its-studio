// A beat is a visual column. It is independent of pulse duration on a QPU.
// The rightmost character of a bit string is wire 0.
import { exact, integer, isNum } from '../lab/engine.ts'
export const maxWires = 6,
  maxSteps = 64,
  maxEvents = 64
export const symbols = [
  'H',
  'X',
  'Y',
  'Z',
  'S',
  'SDG',
  'T',
  'TDG',
  'RX',
  'RY',
  'RZ',
  'SX',
  'SXDG',
  'CX',
  'CZ',
  'SWAP',
  'CP',
] as const
export type SymbolName = (typeof symbols)[number]
export type Basis = 'Z' | 'X' | 'Y'
export type Note = { op: SymbolName; q: number; to: number; deg: number; at: number }
export type Score = { n: number; steps: number; notes: Note[]; axes: Basis[] }
export const linked = (op: string) => op === 'CX' || op === 'CZ' || op === 'SWAP' || op === 'CP'
export const rotary = (op: string) => op === 'RX' || op === 'RY' || op === 'RZ' || op === 'CP'
export const gateInfo: Record<SymbolName, [string, string]> = {
  H: ['叠加', '从 0 出发，把概率平分给 0 和 1。再打一次，会合回原点。'],
  X: ['翻转', '将 0 和 1 的振幅交换，相当于绕 X 轴转半圈。'],
  Y: ['Y 翻转', '互换两种读数，同时引入相位。'],
  Z: ['反相', '给 1 分量加半圈相位。接一个 H 可以让相位差显现。'],
  S: ['四分之一圈', '给 1 分量多转 90°，两个 S 等于一个 Z。'],
  SDG: ['反向四分之一圈', '给 1 分量反向转 90°，与 S 相消。'],
  T: ['八分之一圈', '给 1 分量多转 45°，两个 T 等于一个 S。'],
  TDG: ['反向八分之一圈', '给 1 分量反向转 45°，与 T 相消。'],
  SX: ['X 半步', '绕 X 轴正转 90°，两次合成一个 X。'],
  SXDG: ['反向 X 半步', '绕 X 轴负转 90°，可以抵消 SX。'],
  RX: ['X 旋转', '绕 X 轴旋转指定角度，改变振幅和相位。'],
  RY: ['Y 旋转', '从 0 出发，转角 θ 时读到 1 的概率为 sin²(θ/2)。'],
  RZ: ['相位旋钮', '改变 1 相对 0 的相位。直接读 Z 看不到变化，可接 H 观察。'],
  CX: ['联动翻转', '第一轨是控制位，仅在其为 1 的分量上翻转第二轨。'],
  CZ: ['联动反相', '只给两轨同时为 1 的分量增加半圈相位。'],
  SWAP: ['交换', '把两条轨道的量子状态互换。'],
  CP: ['联动相位', '只给两轨同时为 1 的分量增加指定角度的相位。'],
}
export const showGate = (op: SymbolName) =>
  op === 'SDG' ? 'S†' : op === 'TDG' ? 'T†' : op === 'SXDG' ? '√X†' : op === 'SX' ? '√X' : op
export const beat = (op: SymbolName, q: number, at: number, to = -1, deg = 90): Note => ({
  op,
  q,
  at,
  to: linked(op) ? to : -1,
  deg: rotary(op) ? deg : 0,
})
export const fitSteps = (notes: Note[], min = 8) =>
  Math.max(min, 4 * Math.ceil((1 + Math.max(-1, ...notes.map((t) => t.at))) / 4))
export const blank = (n = 3, steps = 8): Score => ({
  n,
  steps,
  axes: Array<Basis>(n).fill('Z'),
  notes: [],
})
export const ordered = (notes: Note[]) =>
  [...notes].sort((a, b) => a.at - b.at || a.q - b.q || a.to - b.to)
export const score = (n: number, notes: Note[], axes?: Basis[], steps?: number): Score => ({
  ...blank(n, steps ?? fitSteps(notes)),
  notes: ordered(notes),
  ...(axes ? { axes } : {}),
})
export const pending = (g: Note) => linked(g.op) && g.to === -1
export const controls = (g: Note) => (g.to < 0 ? [g.q] : [g.q, g.to])
export const spans = (g: Note, q: number) =>
  g.q === q || (g.to >= 0 && Math.min(g.q, g.to) <= q && q <= Math.max(g.q, g.to))
export const touches = (a: Note, b: Note, visual = true) =>
  controls(a).some((q) => (visual ? spans(b, q) : controls(b).includes(q))) ||
  (visual && controls(b).some((q) => spans(a, q)))
export const findAt = (s: Score, q: number, t: number) => s.notes.find((v) => v.at === t && spans(v, q))
export const endOf = (s: Score) => s.notes.reduce((m, g) => Math.max(m, g.at + 1), 0)
export const axisName = (s: Score) => [...s.axes].reverse().join('')
export const word = (v: number, n: number) => v.toString(2).padStart(n, '0')
export const words = (n: number) => Array.from({ length: 1 << n }, (_, i) => word(i, n))
export function label(g: Note) {
  return (
    showGate(g.op) +
    (rotary(g.op) ? '(' + Number(g.deg.toFixed(5)) + '°)' : '') +
    ' Q' +
    g.q +
    (pending(g) ? ' → ?' : g.to < 0 ? '' : ' → Q' + g.to)
  )
}
export function validScore(raw: unknown, unfinished = false): raw is Score {
  if (
    !exact(raw, ['n', 'steps', 'axes', 'notes']) ||
    !integer(raw.n, 1, maxWires) ||
    !integer(raw.steps, 1, maxSteps) ||
    !Array.isArray(raw.axes) ||
    raw.axes.length !== raw.n ||
    ![...raw.axes].every((v) => v === 'Z' || v === 'X' || v === 'Y') ||
    !Array.isArray(raw.notes) ||
    raw.notes.length > maxEvents
  )
    return false
  const n = raw.n,
    steps = raw.steps,
    seen: Note[] = []
  for (const v of raw.notes) {
    if (
      !exact(v, ['op', 'q', 'to', 'at', 'deg']) ||
      !symbols.includes(v.op as SymbolName) ||
      !integer(v.q, 0, n - 1) ||
      !integer(v.at, 0, steps - 1) ||
      !integer(v.to, -1, n - 1) ||
      !isNum(v.deg, -720, 720)
    )
      return false
    const t = v as Note
    if (
      t.q === t.to ||
      (!rotary(t.op) && t.deg !== 0) ||
      (!linked(t.op) && t.to !== -1) ||
      (!unfinished && pending(t))
    )
      return false
    if (seen.some((x) => x.at === t.at && touches(x, t))) return false
    seen.push(t)
  }
  return true
}
export function makeCompact(s: Score) {
  const next: Note[] = []
  for (const g of ordered(s.notes)) {
    let at = 0
    for (const prev of next) if (touches(g, prev)) at = Math.max(at, prev.at + 1)
    next.push({ ...g, at })
  }
  return score(s.n, next, s.axes)
}
export function counts(s: Score) {
  const d = Array(s.n).fill(0) as number[]
  for (const note of ordered(s.notes)) {
    const wires = controls(note),
      k = Math.max(...wires.map((q) => d[q])) + 1
    for (const q of wires) d[q] = k
  }
  return {
    total: s.notes.length,
    two: s.notes.filter((g) => g.to >= 0).length,
    depth: Math.max(...d),
    beats: endOf(s),
  }
}
// A drag operation is atomic. If the destination is occupied, its column
// and the suffix move one beat. The user never loses a gate on collision.
export function place(s: Score, note: Note, original?: Note): Score {
  const keep = s.notes.filter((g) => g !== original)
  if (keep.length >= maxEvents) throw Error('谱面已满，最多放置 ' + maxEvents + ' 个门。')
  const overlap = keep.some((g) => g.at === note.at && touches(g, note))
  const changed = [...keep.map((g) => (overlap && g.at >= note.at ? { ...g, at: g.at + 1 } : g)), note]
  const next = score(s.n, changed, s.axes, fitSteps(changed, s.steps))
  if (!validScore(next, true)) throw Error('这次移动超出谱面。请缩短空拍或换一个位置。')
  return next
}
export function resize(s: Score, n: number) {
  if (!integer(n, 1, maxWires)) throw Error('支持一至六条轨道。')
  if (s.notes.some((t) => t.q >= n || t.to >= n))
    throw Error('要移除的轨道上仍有门。请先移动或删除这些门。')
  return { ...s, n, axes: [...s.axes, ...blank(n).axes].slice(0, n) }
}
export const asKey = (s: Score) =>
  JSON.stringify([s.n, s.axes, ordered(s.notes).map((g) => [g.op, g.q, g.to, g.deg, g.at])])
export function repair(s: Score) {
  if (!validScore(s, true)) throw Error('谱面格式不正确。')
  let current = s
  const changes: string[] = []
  if (s.n === 1 && s.notes.some(pending)) {
    current = resize(s, 2)
    changes.push('为联动门增加一条目标轨 Q1。')
  }
  for (const slot of ordered(s.notes).filter(pending)) {
    const g = current.notes.find((other) => other.q === slot.q && pending(other))!
    const order = Array.from({ length: current.n }, (_, i) => i)
      .filter((i) => i !== g.q)
      .sort((a, b) => Math.abs(a - g.q) - Math.abs(b - g.q) || b - a)
    const to =
      order.find(
        (q) => !current.notes.some((x) => x !== g && x.at === g.at && touches({ ...g, to: q }, x)),
      ) ?? order[0]
    try {
      current = place(current, { ...g, to }, g)
    } catch {
      const notes = ordered(current.notes).map((x, i) =>
        x === g ? { ...x, to, at: i } : { ...x, at: i },
      )
      current = makeCompact(score(current.n, notes, current.axes))
    }
    changes.push('第 ' + (g.at + 1) + ' 拍，补上 ' + g.op + ' 从 Q' + g.q + ' 到 Q' + to + ' 的连接。')
  }
  if (!validScore(current)) throw Error('有未接完的联动门。')
  return { fixed: current, changes }
}
