import rawRuns from '../content/runs.json' with { type: 'json' }

export const labels = ['00', '01', '10', '11'] as const
export type Cells = readonly [number, number, number, number]
export type Candidate = 'A' | 'B' | 'C'
export const candidates: Candidate[] = ['A', 'B', 'C']
export const backends = {
  tianyan_sw: '天衍 · 全振幅',
  tianyan_s: '天衍 · 稳定子',
  tianyan_tn: '天衍 · 张量网络',
  tianyan_swn: '天衍 · 带噪密度矩阵',
  tianyan176: '天衍 176',
} as const
export const sources = { simulation: '仿真记录', noisy: '带噪仿真', hardware: '真机实测' } as const
export type Run = Readonly<{
  id: string
  backend: keyof typeof backends
  kind: keyof typeof sources
  basis: 'ZZ'
  program: 'pair' | 'flip'
  shots: number
  counts: Cells
  mitigation: boolean
  noise: null | string
  qcis: string
  start: string
  end: string
}>
export const version = 'qits.zz.20261223.1'
export const datasetHash = '20c2314439b63c4d7bde07f9e1ec495a4db0425993f0b717d603b7f0526b4da3'
export const total = (c: Cells) => c.reduce((a, b) => a + b, 0)
export const same = (c: Cells) => c[0] + c[3]
export const matchRate = (c: Cells) => same(c) / total(c)
export const reverse = (c: Cells): Cells => [c[0], c[2], c[1], c[3]]
export const margins = (c: Cells) => ({ left: c[2] + c[3], right: c[1] + c[3] })
export const percent = (x: number, digits = 2) => Number((x * 100).toFixed(digits)) + '%'
export const distance = (c: Cells, p: Cells) =>
  c.reduce((d, n, i) => d + Math.abs(n / total(c) - p[i]), 0) / 2
export function wilson(k: number, n: number, z = 1.959963984540054): [number, number] {
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    !Number.isSafeInteger(k) ||
    k < 0 ||
    k > n ||
    z <= 0 ||
    !Number.isFinite(z)
  )
    throw new RangeError('invalid binomial data')
  const p = k / n,
    denom = 1 + (z * z) / n
  const center = (p + (z * z) / (2 * n)) / denom
  const spread = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom
  return [k === 0 ? 0 : Math.max(0, center - spread), k === n ? 1 : Math.min(1, center + spread)]
}
function validate(r: Run) {
  if (
    !Object.hasOwn(backends, r.backend) ||
    r.id !== r.backend + '-' + r.program ||
    !['flip', 'pair'].includes(r.program) ||
    r.basis !== 'ZZ' ||
    r.mitigation !== false ||
    r.shots !== 128 ||
    !Array.isArray(r.counts) ||
    r.counts.length !== 4 ||
    r.counts.some((n) => !Number.isSafeInteger(n) || n < 0) ||
    total(r.counts) !== r.shots ||
    !r.qcis.endsWith(r.backend === 'tianyan176' ? 'M Q1\nM Q7' : 'M Q0\nM Q1') ||
    r.kind !==
      (r.backend === 'tianyan176' ? 'hardware' : r.backend === 'tianyan_swn' ? 'noisy' : 'simulation') ||
    r.noise !== (r.kind === 'noisy' ? '2% symmetric readout on Q0 only' : null) ||
    !(Date.parse(r.end) >= Date.parse(r.start))
  )
    throw Error('实验记录损坏')
  Object.freeze(r.counts)
  return Object.freeze(r)
}
export const runs = Object.freeze((rawRuns as unknown as Run[]).map(validate))
if (new Set(runs.map((r) => r.id)).size !== 10 || runs.length !== 10) throw Error('记录集合不完整')
function byId(id: string) {
  return runs.find((r) => r.id === id)!
}
export const prepA = byId('tianyan_sw-pair')
export const prepB = byId('tianyan_s-pair')
export const control = byId('tianyan176-flip')
export const pair = byId('tianyan176-pair')
export const transferSample: Cells = Object.freeze([0, 64, 64, 0])

// Teaching model only. If A and B are independent Bin(128, 1/2) counts of
// 00, then A + (128-B) has law Bin(256, 1/2). Fold its mass around 128.
export const observedGap = Math.abs(prepA.counts[0] - prepB.counts[0])
function foldedBinomial(n: number) {
  const mass = Array(n + 1).fill(0) as number[]
  let p = 2 ** (-2 * n)
  for (let i = 0; i <= 2 * n; i++) {
    mass[Math.abs(i - n)] += p
    p = (p * (2 * n - i)) / (i + 1)
  }
  return Object.freeze(mass)
}
export const gapMass = foldedBinomial(128)
export function gapTail(d: number) {
  if (!Number.isInteger(d) || d < 0 || d > 128) throw new RangeError('invalid gap')
  if (d === 0) return 1
  return gapMass.slice(d).reduce((sum, x) => sum + x, 0)
}

// The same axis is chosen on both fresh copies' qubits, in the XZ plane.
// The archive is never resampled. C is the incoherent mixture of 00 and 11.
export function distribution(which: Candidate, degrees: number): Cells {
  if (!candidates.includes(which) || !Number.isFinite(degrees) || degrees < 0 || degrees > 90)
    throw new RangeError('invalid setting')
  const s2 = degrees === 90 ? 1 : degrees === 45 ? 0.5 : Math.sin((degrees * Math.PI) / 180) ** 2
  const different = { A: 1, B: 0, C: 0.5 }[which] * s2
  return [(1 - different) / 2, different / 2, different / 2, (1 - different) / 2]
}
export type Axis = 'Z' | 'X'
export function faultPredictions(q7: Axis, q1: Axis): Record<'omit' | 'reset', Cells> {
  // Display convention Q7 then Q1. Both hypotheses put Q7 in |0>.
  const left0 = q7 === 'Z' ? 1 : 0.5
  const product = (right0: number): Cells => [
    left0 * right0,
    left0 * (1 - right0),
    (1 - left0) * right0,
    (1 - left0) * (1 - right0),
  ]
  return { omit: product(q1 === 'Z' ? 0.5 : 1), reset: product(0.5) }
}
export function hardwareStats(c: Cells = pair.counts) {
  return {
    counts: c,
    same: same(c),
    rate: matchRate(c),
    interval: wilson(same(c), total(c)),
    margins: margins(c),
    tvTarget: distance(c, distribution('A', 0)),
    tvOmit: distance(c, faultPredictions('Z', 'Z').omit),
    tvReset: distance(c, faultPredictions('Z', 'Z').reset),
  }
}
