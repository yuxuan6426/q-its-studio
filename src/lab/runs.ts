import {
  compile,
  profile,
  noiseText,
  confuse,
  design,
  gate,
  ideal,
  integer,
  exact,
  isCounts,
  isNoise,
  randomSeed,
  sample,
  shotsList,
  total,
  validDesign,
  wireOrder,
  axesName,
  corr,
  matches,
  normalize,
  tv,
  labels,
  type Design,
  type Cells,
  type Noise,
  type Pair,
} from './engine.ts'
import { convertCircuit, submittedCode } from './simulators.ts'
export const platforms = {
  local: '本地采样',
  tianyan_sw: '天衍 · 全振幅',
  tianyan_swn: '天衍 · 带噪',
  tianyan_tn: '天衍 · 张量网络',
  tianyan_s: '天衍 · 稳定子',
  tianyan176: '天衍 176 · 真机',
} as const
export type Platform = keyof typeof platforms
export type Spec = { d: Design; pair: Pair; backend: Platform; shots: number; noise: Noise }
export type JobSpec = Spec & { id: string }
export type Trial = JobSpec & { at: string; counts: Cells; seed: number | null }
export const idPattern = /^[a-f0-9]{32}$/
export const isId = (x: unknown): x is string => typeof x === 'string' && idPattern.test(x)
export const id = () => crypto.randomUUID().replaceAll('-', '')
export const noop = () => design([gate('Y2P'), gate('Y2M')])
export const stages = ['queued', 'submitting', 'waiting', 'completed', 'failed'] as const
export type Stage = (typeof stages)[number]
export const messages = {
  input: '未通过线路检查。请检查门和读出设置。',
  sdk: '天衍运行环境暂不可用。',
  session: '共享服务需要本站的会话 Cookie 以保护回执。请允许后刷新页面，本次未提交。',
  login: '天衍连接不可用。检查网络或接入配置。',
  device: '当前设备、拓扑或机时类型不满足提交条件。未发送线路。',
  uncertain: '暂时无法确认平台结果。已保留本地回执，请先核对平台记录，避免重复提交。',
  rejected: '平台报告执行失败，没有计数。线路和本地结果均已保留。',
  readout: '平台返回的计数未通过一致性检查，未作为原始采样使用。',
  budget: '超出当日共享或个人上限，请减少次数或改用本地采样。',
  busy: '上一组任务仍在运行，稍后再试。',
  unavailable: '当前服务没有接入此后端，可以先在本地运行。',
  stale: '本次请求标识已使用，未重复提交。',
  missing: '当前会话无法读取这条任务回执，请先核对状态，勿直接重交。',
  storage: '本地回执无法写入，停止提交。',
} as const
export type ErrorCode = keyof typeof messages
export type Job = { stage: Stage; id: string; at: string; counts?: Cells; error?: ErrorCode }
export type Capabilities = {
  public?: boolean
  shared?: boolean
  modelLeft?: number
  jobsLeft?: number
  compiler?: boolean
  qiskit?: boolean
  model: boolean
  cloud: boolean
  hardware: boolean
  ceiling: number
  remaining: number
  simLeft: number
}
export function validCapabilities(value: unknown): value is Capabilities {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    ['cloud', 'hardware', 'model'].every((k) => typeof v[k] === 'boolean') &&
    ['compiler', 'qiskit', 'shared', 'public'].every(
      (k) => v[k] === undefined || typeof v[k] === 'boolean',
    ) &&
    ['ceiling', 'remaining', 'simLeft'].every((k) => integer(v[k], 0, 262144)) &&
    ['jobsLeft', 'modelLeft'].every((k) => v[k] === undefined || integer(v[k], 0, 262144)) &&
    Number(v.remaining) <= Number(v.ceiling) &&
    (!v.hardware || !!v.cloud)
  )
}
export function validSpec(x: unknown, localAllowed = true, extra: string[] = []): x is JobSpec {
  if (
    !exact(x, ['id', 'backend', 'pair', 'shots', 'd', 'noise', ...extra]) ||
    !isId(x.id) ||
    !validDesign(x.d) ||
    !Array.isArray(x.pair) ||
    x.pair.length !== 2 ||
    !isNoise(x.noise)
  )
    return false
  const [a, b] = x.pair
  return (
    typeof x.backend === 'string' &&
    Object.hasOwn(platforms, x.backend) &&
    (localAllowed || x.backend !== 'local') &&
    integer(a, 0, 64) &&
    integer(b, a + 1, 65) &&
    (x.backend === 'tianyan176' || (a === 0 && b === 1)) &&
    (x.backend !== 'tianyan_s' || convertCircuit(x.backend, compile(x.d, [0, 1])).ok) &&
    (x.backend === 'local' || (x.backend === 'tianyan_swn') === x.noise[0] + x.noise[1] > 0) &&
    typeof x.shots === 'number' &&
    shotsList.includes(x.shots)
  )
}
export const expected = (s: Spec) =>
  confuse(ideal(s.d), s.noise, s.backend === 'tianyan_swn' ? profile(s.noise, 2)[1] : s.noise)
export function simulate(d: Design, shots: number, noise: Noise = [0, 0], seed = randomSeed()): Trial {
  const spec: JobSpec = { id: id(), backend: 'local', d, pair: wireOrder, shots, noise }
  if (!validSpec(spec)) throw Error('参数无效')
  return { ...spec, at: new Date().toISOString(), seed, counts: sample(expected(spec), shots, seed) }
}
export function validTrial(row: unknown): row is Trial {
  if (!validSpec(row, true, ['counts', 'seed', 'at'])) return false
  const t = row as Trial
  if (
    typeof t.at !== 'string' ||
    t.at.length > 30 ||
    !Number.isFinite(Date.parse(t.at)) ||
    new Date(t.at).toISOString() !== t.at ||
    !isCounts(t.counts, t.shots)
  )
    return false
  return t.backend === 'local'
    ? integer(t.seed, 0, 4294967295) &&
        sample(expected(t), t.shots, t.seed).every((k, i) => k === t.counts[i])
    : t.seed === null
}
export function describe(t: Trial) {
  const freq = normalize(t.counts)
  return {
    axis: axesName(t.d.axes),
    qcis: submittedCode(t.backend, compile(t.d, t.pair)),
    shots: total(t.counts),
    ideal: ideal(t.d),
    expected: expected(t),
    frequencies: freq,
    same: matches(t.counts),
    correlation: corr(t.counts),
    distance: tv(freq, expected(t)),
  }
}
export function report(t: Trial) {
  if (!validTrial(t)) throw Error('实验记录不一致')
  const { id: _id, at: _at, ...entry } = t
  return { format: 'qits.studio.2', basisOrder: 'q1 q0', labels, entry, computed: describe(t) }
}
export function readReport(value: unknown): Trial {
  if (
    !exact(value, ['format', 'basisOrder', 'labels', 'entry', 'computed']) ||
    value.format !== 'qits.studio.2' ||
    !exact(value.entry, ['backend', 'pair', 'shots', 'd', 'noise', 'seed', 'counts'])
  )
    throw Error('不支持的实验报告')
  const trial = { ...value.entry, id: id(), at: new Date().toISOString() }
  if (!validTrial(trial) || !compareFields(value, report(trial))) throw Error('实验记录与复算结果不符')
  return trial
}
function compareFields(a: unknown, b: unknown): boolean {
  if (typeof b === 'number')
    return (
      typeof a === 'number' &&
      Number.isFinite(a) &&
      (Number.isInteger(b) ? a === b : Math.abs(a - b) < 1e-11)
    )
  if (Array.isArray(b))
    return Array.isArray(a) && a.length === b.length && b.every((k, i) => compareFields(a[i], k))
  if (b && typeof b === 'object')
    return exact(a, Object.keys(b)) && Object.entries(b).every(([k, v]) => compareFields(a[k], v))
  return a === b
}
export function reportText(t: Trial) {
  const s = describe(t)
  return [
    '# Q-ITS 双比特实验记录',
    '',
    platforms[t.backend] + ' · ' + s.axis + ' · ' + s.shots + ' 次采样',
    '',
    '显示顺序为 Q' +
      t.pair[1] +
      '、Q' +
      t.pair[0] +
      '。' +
      (t.backend === 'tianyan176'
        ? '真机结果未做读出矫正，实际翻转率未知。'
        : t.backend === 'tianyan_swn'
          ? '模拟读出翻转 P(1|0) / P(0|1)，' + noiseText(t.noise, 2) + '。'
          : '两位模拟读出翻转 P(1|0)、P(0|1) 分别为 ' + t.noise.join('%、') + '%。'),
    '',
    '| 读数 | 理想 | 含设置噪声的预测 | 计数 | 频率 |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...labels.map(
      (label, i) =>
        '| ' +
        [
          label,
          s.ideal[i].toFixed(5),
          s.expected[i].toFixed(5),
          t.counts[i],
          s.frequencies[i].toFixed(5),
        ].join(' | ') +
        ' |',
    ),
    '',
    '同值率 ' +
      s.same.toFixed(5) +
      '，关联 ' +
      s.correlation.toFixed(5) +
      '，与预测的总变差距离 ' +
      s.distance.toFixed(5) +
      '。单组计数不足以判定纠缠或设备故障。',
    '',
    t.seed === null
      ? '平台回读。仅核对记录自洽性，未提供独立的身份凭据。'
      : '本地伪随机采样，种子为 ' + t.seed + '。',
    '',
    '## QCIS',
    '',
    '```text',
    s.qcis,
    '```',
    '',
  ].join('\n')
}
