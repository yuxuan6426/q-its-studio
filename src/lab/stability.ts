import source from '../content/stability.json' with { type: 'json' }
import { compile, exact, fromKey, integer, isCounts, wilson } from './engine.ts'
import { allRows, condition, countId, rawCSV, type Entry, type Batch } from './evidence.ts'

export const measures = [
  ['ctrl00.ZZ', '制备 00', '读到 00', [0], 1],
  ['ctrl11.ZZ', '制备 11', '读到 11', [3], 1],
  ['ramsey.0', '单比特 0°', 'Q20 读零', [0, 2], 1],
  ['ramsey.180', '单比特 180°', 'Q20 读零', [0, 2], 0],
  ['bell.0.ZZ', 'Φ⁺ 测 ZZ', '同值', [0, 3], 1],
  ['bell.0.XX', 'Φ⁺ 测 XX', '同值', [0, 3], 1],
  ['bell.180.XX', 'Φ⁻ 测 XX', '同值', [0, 3], 0],
  ['bell.90.XX', '90° 测 XX', '同值', [0, 3], 0.5],
] as const
type Item = {
  index: number
  started?: string
  finished?: string
  submitted: string
  received: string | null
  method: 'sdk' | 'console' | 'pending' | 'unavailable'
  entries: Entry[]
}
export const stages = {
  sdk: 'SDK 回读',
  console: '平台导出',
  pending: '待核对',
  unavailable: '未获得计数',
} as const
function beijing(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?\+08:00$/.test(value)
  )
    return false
  const stamp = Date.parse(value)
  if (!Number.isFinite(stamp)) return false
  return (
    new Date(stamp + 8 * 3600000).toISOString() ===
    value.slice(0, -6) + (value.includes('.') ? 'Z' : '.000Z')
  )
}
export function assemble(x: unknown) {
  const d = x as { backend: string; pair: number[]; calibration: string; shots: number; series: Item[] }
  if (
    !exact(x, ['backend', 'pair', 'calibration', 'shots', 'series']) ||
    d.backend !== 'tianyan176' ||
    !Array.isArray(d.pair) ||
    d.pair.length !== 2 ||
    d.pair[0] !== 20 ||
    d.pair[1] !== 26 ||
    d.calibration !== 'disabled' ||
    d.shots !== 512 ||
    !Array.isArray(d.series) ||
    !integer(d.series.length, 1, 7)
  )
    throw Error('跨时段参数不符')
  return Array.from(d.series, (row, j) => {
    if (
      !row ||
      !exact(row, [
        'index',
        'submitted',
        'received',
        'method',
        'entries',
        ...(Object.hasOwn(row, 'started') ? ['started', 'finished'] : []),
      ])
    )
      throw Error('复测批次字段不符')
    const { index, submitted, started, finished, received, method, entries } = row
    if (
      !integer(index, 0, 6) ||
      typeof method !== 'string' ||
      !Object.hasOwn(stages, method) ||
      !beijing(submitted) ||
      (j > 0 &&
        (d.series[j - 1].index >= index ||
          Date.parse(d.series[j - 1].submitted) >= Date.parse(submitted)))
    )
      throw Error('复测时序有误')
    if (Object.hasOwn(row, 'started')) {
      if (
        !beijing(started) ||
        !beijing(finished) ||
        !(Date.parse(submitted) <= Date.parse(started) && Date.parse(started) < Date.parse(finished)) ||
        (received !== null && Date.parse(finished) > Date.parse(received))
      )
        throw Error('复测执行时段不符')
    }
    const ok = method === 'sdk' || method === 'console'
    if (
      !Array.isArray(entries) ||
      (ok
        ? !beijing(received) || !(Date.parse(received) >= Date.parse(submitted)) || entries.length !== 8
        : received !== null || entries.length > 0)
    )
      throw Error('复测回读信息不符')
    if (!ok || !received) return { index, submitted, started, finished, received, method, batch: null }
    const batch: Batch = {
      backend: 'tianyan176',
      pair: [20, 26],
      shots: 512,
      calibration: 'disabled',
      stage: 'replicate',
      period: index + 1,
      retrieval: method,
      readout: null,
      submitted,
      ...(started && finished ? { started, finished } : {}),
      received,
      entries,
    }
    if (
      [...entries].some(
        (entry, k) =>
          !exact(entry, ['key', 'qcis', 'counts']) ||
          entry.key !== measures[k][0] ||
          !isCounts(entry.counts, 512) ||
          entry.qcis !== compile(fromKey(entry.key), batch.pair),
      )
    )
      throw Error('复测记录与原始方案不符')
    return { index, submitted, started, finished, received, method, batch }
  })
}
export const periods = assemble(source)
export const repeatRows = periods.flatMap((t) =>
  t.batch ? t.batch.entries.map((row) => condition(t.batch!, row)) : [],
)
export const libraryRows = allRows.concat(repeatRows)
if (new Set(libraryRows.map(countId)).size !== libraryRows.length) throw Error('研究归档标识冲突')
export function values(k: number, samples = periods) {
  const which = measures[k][3]
  const points = samples.map(({ batch }) => {
    if (!batch) return null
    const row = batch.entries[k]
    const n = which.reduce<number>((a, i) => a + row.counts[i], 0)
    const [low, high] = wilson(n, batch.shots)
    return { x: condition(batch, row), n, p: n / batch.shots, low, high }
  })
  const ps = points.flatMap((t) => (t ? [t.p] : []))
  const difference = ps.length >= 2 ? Math.max(...ps) - Math.min(...ps) : null
  return { points, difference, usable: ps.length }
}
export const since = (s: string) => s.slice(5, 16).replace('T', ' ')
export const duration = (a: string, b: string) => {
  const elapsed = Math.round(Math.abs(Date.parse(b) - Date.parse(a)) / 1000)
  const h = Math.floor(elapsed / 3600),
    m = Math.floor((elapsed % 3600) / 60)
  return (h ? h + ' 小时 ' : '') + (m ? m + ' 分 ' : '') + (elapsed % 60) + ' 秒'
}

// Keep the planned spacing and the scheduling on the device separate.
export function closestStarts(list: ReturnType<typeof assemble>) {
  const stamps = list
    .flatMap((r) =>
      r.started && r.finished && r.batch
        ? [{ index: r.index, submitted: r.submitted, started: r.started }]
        : [],
    )
    .sort((a, b) => Date.parse(a.started) - Date.parse(b.started))
  return (
    stamps
      .slice(1)
      .map((second, k) => {
        const first = stamps[k]
        return { first, second, gap: Date.parse(second.started) - Date.parse(first.started) }
      })
      .sort((a, b) => a.gap - b.gap)[0] ?? null
  )
}

export const stabilityCSV = () => rawCSV(repeatRows)
export function stabilityReport(length = periods.length) {
  if (!integer(length, 1, periods.length)) throw Error('需要当前版本可核对的完整批次。')
  const selected = periods.slice(0, length)
  const near = closestStarts(selected)
  const metrics = measures.map(([key, , , bins, ideal], k) => {
    const { points, difference, usable } = values(k, selected)
    return {
      key,
      bins,
      ideal,
      usable,
      difference,
      points: points.map((t) => t && { n: t.n, p: t.p, low: t.low, high: t.high }),
    }
  })
  return {
    format: 'qits.stability.1',
    data: { ...source, series: source.series.slice(0, length) },
    binOrder: ['00', '01', '10', '11'],
    total: selected.filter((t) => t.batch).length * 8 * source.shots,
    metrics,
    timeline: selected.map((t) => ({
      period: t.index + 1,
      waitMs: t.started ? Date.parse(t.started) - Date.parse(t.submitted) : null,
      runMs: t.started && t.finished ? Date.parse(t.finished) - Date.parse(t.started) : null,
      retrievalMs: t.received && t.finished ? Date.parse(t.received) - Date.parse(t.finished) : null,
    })),
    closest: near
      ? {
          periods: [near.first.index + 1, near.second.index + 1],
          submissionGapMs: Math.abs(Date.parse(near.second.submitted) - Date.parse(near.first.submitted)),
          startGapMs: near.gap,
        }
      : null,
  }
}
