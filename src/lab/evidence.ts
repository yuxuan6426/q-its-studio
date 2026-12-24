import archive from '../content/bench.json' with { type: 'json' }
import {
  type Pair,
  type Cells,
  type Design,
  type Vec,
  ideal,
  fromKey,
  isCounts,
  compile,
  normalize,
  corr,
  total,
  tv,
  wilson,
  labels,
  integer,
} from './engine.ts'
export type Backend = 'tianyan176' | 'tianyan_sw' | 'tianyan_swn'
export type StageName =
  | 'control'
  | 'basis'
  | 'pair'
  | 'mix'
  | 'probe'
  | 'ramsey'
  | 'angles'
  | 'pauli'
  | 'fringe'
  | 'held'
  | 'replicate'
export type Entry = { key: string; qcis: string; counts: Cells }
export type Batch = {
  calibration: 'disabled'
  readout: [[number, number], [number, number]] | null
  pair: Pair
  backend: Backend
  stage: StageName
  shots: number
  submitted: string
  received: string
  started?: string
  finished?: string
  period?: number
  retrieval?: 'sdk' | 'console'
  entries: Entry[]
}
export type Source = { batch: Batch; row: Entry }
export const data = archive as unknown as {
  device: typeof archive.device
  batches: Batch[]
  failed: Array<{
    backend: Backend
    pair: Pair
    stage: StageName
    submitted: string
    keys: string[]
    shots: number
  }>
}
export const station = data.device
export const groups = data.batches
export const pairId = ([a, b]: Pair) => a + '-' + b
export const pairName = ([a, b]: Pair) => 'Q' + a + ' / Q' + b
export const line = (b: Batch) => (b.backend === 'tianyan176' ? pairId(b.pair) : b.backend)
export const allRows = groups.flatMap((batch) => batch.entries.map((row) => ({ row, batch })))
export const fullLine = '20-26'
export const sim = 'tianyan_sw'
export const noisy = 'tianyan_swn'
export const volume = (items: Source[]) => items.reduce((n, r) => n + r.batch.shots, 0)
export const physical = allRows.filter((e) => e.batch.backend === 'tianyan176')
export const controls = groups
  .filter((x) => x.stage === 'control' && x.backend === 'tianyan176')
  .sort((a, b) => a.submitted.localeCompare(b.submitted))
export const findBatch = (id: string, s: StageName) => groups.find((b) => line(b) === id && b.stage === s)
export function getBatch(id: string, s: StageName): Batch {
  const x = findBatch(id, s)
  if (!x) throw Error('此组合没有回读记录')
  return x
}
export const condition = (b: Batch, r: Entry) => ({ batch: b, row: r })
export const basisKeys = ['XX', 'XY', 'XZ', 'YX', 'YY', 'YZ', 'ZX', 'ZY', 'ZZ']
export const analysisNames: Record<StageName, string> = {
  ramsey: '单比特干涉',
  control: '读出标定',
  basis: '换基控制',
  pair: '相位对照',
  mix: '经典对照',
  probe: '故障排查',
  angles: '四组角度',
  pauli: '九基层析',
  fringe: '相位扫描',
  held: '独立留出',
  replicate: '跨时段复测',
}
export function checkData() {
  if (station.edges.length !== 94 || station.gate.length !== 66 || station.read0.length !== 66)
    throw Error('拓扑数据不符')
  const seen = new Set<string>()
  for (const b of groups) {
    const ref = line(b) + '-' + b.stage
    if (
      seen.has(ref) ||
      !Object.hasOwn(analysisNames, b.stage) ||
      !(Date.parse(b.submitted) <= Date.parse(b.received)) ||
      !integer(b.shots, 1, 4096)
    )
      throw Error('实验批次不符')
    seen.add(ref)
    if (
      b.backend === 'tianyan176' &&
      !station.edges.some((p) => p[0] === b.pair[0] && p[1] === b.pair[1])
    )
      throw Error('物理映射有误')
    if (new Set(b.entries.map((r) => r.key)).size !== b.entries.length) throw Error('重复的线路')
    for (const r of b.entries)
      if (!isCounts(r.counts, b.shots) || compile(fromKey(r.key), b.pair) !== r.qcis)
        throw Error('归档校验失败 ' + r.key)
  }
  return true
}
checkData()
export function screening(b: Batch) {
  if (!['control', 'basis'].includes(b.stage)) throw Error('筛查需要已知输入')
  const rows = b.entries.map((row) => {
    const j = ideal(fromKey(row.key)).findIndex((x) => x > 1 - 1e-9)
    const n = row.counts[j],
      interval = wilson(n, b.shots)
    return { row, j, n, interval, ok: interval[0] > 0.8 && row.counts.every((x, i) => i === j || x < n) }
  })
  return { rows, pass: rows.every((x) => x.ok), floor: Math.min(...rows.map((x) => x.interval[0])) }
}
export function status(b: Batch) {
  if (!screening(b).pass) return '读出未通过'
  const k = line(b),
    trial = findBatch(k, 'basis')
  if (!trial || !screening(trial).pass) return '换基未通过'
  if (data.failed.some((x) => pairId(x.pair) === k)) return '关联运行失败'
  return findBatch(k, 'pair') ? '已完成对照' : '缺少关联数据'
}
export function fringe(b: Batch) {
  if (b.entries.length !== 13 || !['fringe', 'ramsey'].includes(b.stage))
    throw Error('相位扫描需要十三个角度')
  const points = b.entries.map((row, i) => {
    const x = i * 30
    if (row.key !== (b.stage === 'fringe' ? 'bell.' + x + '.XX' : 'ramsey.' + x))
      throw Error('相位标记错误')
    const ones = row.counts[0] + row.counts[b.stage === 'ramsey' ? 2 : 3]
    const [a, z] = wilson(ones, b.shots)
    return { x, y: (2 * ones) / b.shots - 1, low: 2 * a - 1, high: 2 * z - 1, row }
  })
  let center = 0,
    c = 0,
    s = 0
  for (const { x, y } of points.slice(0, -1)) {
    center += y / 12
    c += (y * Math.cos((x * Math.PI) / 180)) / 6
    s += (y * Math.sin((x * Math.PI) / 180)) / 6
  }
  const fit = (v: number) =>
    center + c * Math.cos((v * Math.PI) / 180) + s * Math.sin((v * Math.PI) / 180)
  return {
    points,
    fit,
    center,
    amplitude: Math.hypot(c, s),
    peak: (Math.atan2(s, c) * 180) / Math.PI,
    repeat: points[12].y - points[0].y,
    rms: Math.sqrt(points.slice(0, 12).reduce((t, p) => t + (p.y - fit(p.x)) ** 2, 0) / 12),
  }
}
export const chshKeys = ['45,0', '45,90', '-45,0', '-45,90']
export const combine = (arr: number[]) => arr[0] + arr[1] + arr[2] - arr[3]
export function chsh(b: Batch) {
  if (
    b.stage !== 'angles' ||
    b.entries.length !== 4 ||
    !b.entries.every((e, i) => e.key === 'bell.0.' + chshKeys[i])
  )
    throw Error('角度顺序不符')
  const values = b.entries.map((e) => corr(e.counts))
  const S = combine(values)
  return { values, S, margin: 4 * Math.sqrt((2 * Math.log(8 / 0.05)) / b.shots) }
}
export function witness(b: Batch, positive: boolean) {
  const z = b.entries.find((e) => e.key === 'bell.' + (positive ? 0 : 180) + '.ZZ')!,
    x = b.entries.find((e) => e.key === 'bell.' + (positive ? 0 : 180) + '.XX')!
  const score = corr(z.counts) + (positive ? 1 : -1) * corr(x.counts)
  return { z, x, score, lower: score - 2 * Math.sqrt((2 * Math.log(40)) / b.shots) }
}
// A Hermitian 4 × 4 matrix is represented by a real symmetric 8 × 8 matrix.
// Jacobi rotations preserve its spectrum. Each eigenvalue appears twice.
function diagonalize(rho: Vec[][]) {
  const n = 8
  const vectors: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => Number(i === j)),
  )
  const r = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      const [x, y] = rho[i % 4][j % 4]
      return i < 4 === j < 4 ? x : i < 4 ? -y : y
    }),
  )
  for (let k = 0; k < 400; k++) {
    let size = 0,
      p = 0,
      q = 1
    for (let i = 0; i < n; i++)
      for (let j = 0; j < i; j++)
        if (Math.abs(r[i][j]) > size) {
          size = Math.abs(r[i][j])
          p = i
          q = j
        }
    if (size < 1e-12) break
    const a = r[p][p],
      b = r[q][q],
      v = r[p][q],
      theta = Math.atan2(2 * v, b - a) / 2,
      c = Math.cos(theta),
      s = Math.sin(theta)
    for (let i = 0; i < n; i++)
      if (i !== p && i !== q) {
        const x = r[i][p],
          y = r[i][q]
        r[p][i] = r[i][p] = c * x - s * y
        r[q][i] = r[i][q] = s * x + c * y
      }
    for (const v of vectors) {
      const x = v[p],
        y = v[q]
      v[p] = c * x - s * y
      v[q] = s * x + c * y
    }
    r[p][p] = a * c * c + b * s * s - 2 * c * s * v
    r[q][q] = a * s * s + b * c * c + 2 * c * s * v
    r[p][q] = r[q][p] = 0
  }
  const columns = r
    .map((a, i) => ({ value: a[i], vector: vectors.map((v) => v[i]) }))
    .sort((x, y) => x.value - y.value)
  const values = columns
    .filter((_, i) => i % 2 === 0)
    .map((c, k) => (c.value + columns[2 * k + 1].value) / 2)
  return { values, columns }
}
export const spectrum = (rho: Vec[][]) => diagonalize(rho).values
// Orthogonal projection in the Frobenius metric. Preserve the eigenvectors,
// project the four eigenvalues to the simplex and undo the real embedding.
export function physicalProjection(rho: Vec[][]) {
  const { values, columns } = diagonalize(rho)
  const weights = simplex(values)
  const at = (i: number, j: number) =>
    columns.reduce((sum, c, k) => sum + c.vector[i] * weights[k >> 1] * c.vector[j], 0)
  const matrix = labels.map((_, i) =>
    labels.map((_, j): Vec => [(at(i, j) + at(i + 4, j + 4)) / 2, (at(i + 4, j) - at(i, j + 4)) / 2]),
  )
  const distance = Math.sqrt(weights.reduce((sum, v, i) => sum + (v - values[i]) ** 2, 0))
  const overlap = (matrix[0][0][0] + matrix[3][3][0] + 2 * matrix[0][3][0]) / 2
  return {
    rho: matrix,
    eigen: [...weights],
    distance,
    overlap,
    purity: weights.reduce((t, x) => t + x * x, 0),
  }
}
const paulis: Record<string, Vec[]> = {
  I: [
    [1, 0],
    [0, 0],
    [0, 0],
    [1, 0],
  ],
  X: [
    [0, 0],
    [1, 0],
    [1, 0],
    [0, 0],
  ],
  Y: [
    [0, 0],
    [0, -1],
    [0, 1],
    [0, 0],
  ],
  Z: [
    [1, 0],
    [0, 0],
    [0, 0],
    [-1, 0],
  ],
}
export function pauliTerms(ev: Record<string, number>, i: number, j: number) {
  return Object.entries(ev)
    .map(([key, value]) => {
      const [a, b] = paulis[key[0]][2 * (i >> 1) + (j >> 1)],
        [c, d] = paulis[key[1]][2 * (i % 2) + (j % 2)]
      const factor: Vec = [a * c - b * d, a * d + b * c]
      const contribution: Vec = [(value * factor[0]) / 4, (value * factor[1]) / 4]
      return { key, value, factor, contribution }
    })
    .filter((t) => t.factor.some((x) => x !== 0))
}
export function tomography(b: Batch) {
  if (b.stage !== 'pauli' || b.entries.length !== 9) throw Error('需九组 Pauli 计数')
  const ev: Record<string, number> = { II: 1 }
  for (const key of basisKeys) {
    const e = b.entries.find((x) => x.key === 'bell.0.' + key)!
    const p = normalize(e.counts)
    ev[key] = corr(p)
    const l = key[0] + 'I',
      r = 'I' + key[1]
    ev[l] = (ev[l] || 0) + (p[0] + p[1] - p[2] - p[3]) / 3
    ev[r] = (ev[r] || 0) + (p[0] + p[2] - p[1] - p[3]) / 3
  }
  const rho = labels.map((_, i) =>
    labels.map((_, j): Vec => {
      return pauliTerms(ev, i, j).reduce<Vec>(
        ([x, y], { contribution: [a, b] }) => [x + a, y + b],
        [0, 0],
      )
    }),
  )
  const eigen = spectrum(rho)
  const purity = eigen.reduce((sum, x) => sum + x * x, 0)
  const overlap = (1 + ev.XX - ev.YY + ev.ZZ) / 4
  return { rho, eigen, ev, purity, overlap, physical: eigen[0] >= -1e-8 }
}
function simplex(x: number[]): Cells {
  const sorted = [...x].sort((a, b) => b - a)
  let sum = 0,
    bias = 0
  for (let i = 0; i < sorted.length; i++) {
    sum += sorted[i]
    const w = (sum - 1) / (i + 1)
    if (sorted[i] > w) bias = w
  }
  return x.map((v) => Math.max(0, v - bias)) as unknown as Cells
}
export function adjust(control: Batch, row: Entry) {
  if (
    control.stage !== 'control' ||
    control.entries.length !== 4 ||
    !control.entries.every((e, i) => e.key === 'ctrl' + labels[i] + '.ZZ')
  )
    throw Error('标定输入有误')
  const cols = control.entries.map((e) => normalize(e.counts)),
    raw = normalize(row.counts),
    target = ideal(fromKey(row.key))
  // Projected gradient, Lipschitz upper bound by the Frobenius norm squared.
  const step = 1 / cols.flat().reduce((s, v) => s + v * v, 0)
  let solution = raw,
    delta = 1,
    k = 0
  for (; k < 2000 && delta > 1e-10; k++) {
    const residual = raw.map((v, i) => cols.reduce((s, c, j) => s + c[i] * solution[j], 0) - v)
    const next = simplex(
      solution.map((v, i) => v - step * cols[i].reduce((s, c, j) => s + c * residual[j], 0)),
    )
    delta = tv(next, solution)
    solution = next
  }
  return {
    target,
    raw,
    solution,
    before: tv(raw, target),
    after: tv(solution, target),
    converged: delta <= 1e-10,
  }
}
export const fromSource = ({ row }: Source): Design => fromKey(row.key)
export const countId = (s: Source) =>
  line(s.batch) +
  ':' +
  s.batch.stage +
  ':' +
  (s.batch.stage === 'replicate' ? s.batch.submitted + ':' : '') +
  s.row.key
export function rawCSV(items: Source[]) {
  const cell = (s: string | number) => '"' + String(s).replaceAll('"', '""') + '"'
  const withDeviceTime = items.some((s) => s.batch.stage === 'replicate')
  return [
    [
      'backend',
      'q0',
      'q1',
      'stage',
      'circuit',
      withDeviceTime ? 'submitted' : 'start',
      'returned',
      'shots',
      '00',
      '01',
      '10',
      '11',
      'qcis',
      ...(withDeviceTime ? ['device_start', 'device_end', 'period', 'retrieval'] : []),
    ],
    ...items.map(({ batch: b, row: e }) => [
      b.backend,
      ...b.pair,
      b.stage,
      e.key,
      b.submitted,
      b.received,
      total(e.counts),
      ...e.counts,
      e.qcis,
      ...(withDeviceTime ? [b.started ?? '', b.finished ?? '', b.period ?? '', b.retrieval ?? ''] : []),
    ]),
  ]
    .map((x) => x.map(cell).join(','))
    .join('\r\n')
}
