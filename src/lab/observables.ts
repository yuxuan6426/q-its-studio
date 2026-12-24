import { bell, corr, ideal, tv, type Cells, type Axes } from './engine.ts'
import { adjust, combine, type Batch } from './evidence.ts'

export const chshSetup = [45, -45, 0, 90] as const
export function angleSettings(values: readonly number[]) {
  if (values.length !== 4 || ![...values].every((v) => Number.isInteger(v) && Math.abs(v) <= 180))
    throw Error('请给四个方向设定 −180° 至 180° 的整数角。')
  const [a, b, c, d] = values
  const pairs: Axes[] = [
    [a, c],
    [a, d],
    [b, c],
    [b, d],
  ]
  const es = pairs.map((p) => corr(ideal(bell(0, p))))
  return { pairs, es, sum: combine(es) }
}
export const corrections = (control: Batch, held: Batch, fraction = 1) => {
  const keys = ['ctrl00.ZZ', 'ctrl01.ZZ', 'ctrl10.ZZ', 'ctrl11.ZZ', 'bell.180.ZZ', 'bell.0.XX']
  if (
    held.entries.length !== keys.length ||
    !keys.every((key, i) => held.entries[i]?.key === key) ||
    held.stage !== 'held' ||
    held.backend !== control.backend ||
    held.pair.join() !== control.pair.join() ||
    !Number.isFinite(fraction) ||
    fraction < 0 ||
    fraction > 1
  )
    throw Error('标定对象或混合比例不符')
  return held.entries.map((row) => {
    const result = adjust(control, row)
    const estimate = result.solution.map(
      (x, i) => x * fraction + (1 - fraction) * result.raw[i],
    ) as unknown as Cells
    return { row, ...result, estimate, error: tv(estimate, result.target) }
  })
}
export function conditionalOne(b: Batch, left: boolean) {
  if (!['held', 'control'].includes(b.stage)) throw Error('需要计算基控制')
  const k = left ? 1 : 2
  const rows = b.entries.filter(
    (r) => r.key === 'ctrl11.ZZ' || r.key === (left ? 'ctrl10.ZZ' : 'ctrl01.ZZ'),
  )
  if (rows.length !== 2 || rows[0].key === rows[1].key) throw Error('缺少制备 1 的记录')
  const n = rows.reduce((a, e) => a + e.counts[0] + e.counts[k], 0)
  return { n, total: 2 * b.shots, probability: n / (2 * b.shots) }
}
