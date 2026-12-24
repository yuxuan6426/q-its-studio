import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { ArrowRight, Braces, ChevronDown, Info } from 'lucide-react'
import { AssistantIcon } from '../icons.tsx'
import type { RollState } from '../../composer/session.ts'
import type { StudioState } from '../../lab/workspace.ts'
import {
  condition,
  countId,
  fromSource,
  fullLine,
  getBatch,
  line,
  pairName,
  sim,
  type Batch,
  type Entry,
  type Source,
} from '../../lab/evidence.ts'
import { axesName, labels, total, type Cells } from '../../lab/engine.ts'
import { platforms } from '../../lab/runs.ts'
import { Segments, Tag } from '../parts.tsx'
export type View = {
  s: StudioState
  roll: RollState
  show: (r: Source) => void
  ask: (r: Source) => void
}
export function usePlotWidth(initial = 590) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setSize(Math.round(entry.contentRect.width))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, width: size }
}
export function useChoice<T extends string>(key: string, init: T, choices: readonly T[]) {
  const [k, set] = useState<T>(() => {
    const t = new URLSearchParams(location.hash.split('?')[1] ?? '').get(key)
    return choices.includes(t as T) ? (t as T) : init
  })
  return [
    k,
    (t: T) => {
      const [tab, raw] = location.hash.split('?')
      const u = new URLSearchParams(raw)
      if (t === init) u.delete(key)
      else u.set(key, t)
      history.replaceState(null, '', tab + (u.size ? '?' + u.toString() : ''))
      set(t)
    },
  ] as const
}
export function useIndex(key: string, n: number, initial = 0) {
  const [v, choose] = useChoice(
    key,
    String(initial),
    Array.from({ length: n }, (_, i) => String(i)),
  )
  return [Number(v), (x: number) => choose(String(Math.min(n - 1, Math.max(0, x))))] as const
}
export function Form({ title, info, children }: { title: string; info?: string; children: ReactNode }) {
  return (
    <details className="method">
      <summary>
        <Info size={16} />
        <b>{title}</b>
        {info && <small>{info}</small>}
        <ChevronDown size={17} />
      </summary>
      <div className="s-stack compact">{children}</div>
    </details>
  )
}
export function Numbers({ items }: { items: Array<[ReactNode, ReactNode, string?]> }) {
  return (
    <div className="r-numbers">
      {items.map(([title, x, theme], i) => (
        <div key={i} className={theme ?? ''}>
          <small>{title}</small>
          <strong>{x}</strong>
        </div>
      ))}
    </div>
  )
}
export function Hardware({
  value,
  set,
}: {
  value: typeof fullLine | typeof sim
  set: (s: typeof fullLine | typeof sim) => void
}) {
  return (
    <Segments
      value={value}
      set={set}
      label="数据来源"
      choices={[
        [fullLine, '天衍 176'],
        [sim, '全振幅仿真'],
      ]}
    />
  )
}
export const about = (b: Batch) =>
  platforms[b.backend] + (b.backend === 'tianyan176' ? ' · ' + pairName(b.pair) : '')
export function SourceButtons({ x, ctx, short = false }: { x: Source; ctx: View; short?: boolean }) {
  const { s, show, ask } = ctx
  return (
    <div className="r-actions">
      <button className="s-button" onClick={() => show(x)}>
        <Braces size={16} />
        {short ? '原始记录' : '查看原始记录'}
      </button>
      <button className="s-button" onClick={() => ask(x)}>
        <AssistantIcon size={16} />
        问助教
      </button>
      <button
        className={short ? 's-button' : 's-primary'}
        onClick={() => s.load(fromSource(x), countId(x), { shots: x.batch.shots })}
      >
        载入工坊 <ArrowRight size={15} />
      </button>
    </div>
  )
}
export function CountGrid({ c, focus }: { c: Cells; focus?: number[] }) {
  return (
    <div className="count-grid" role="group" aria-label="各读数的原始计数">
      {c.map((n, i) => (
        <div key={i} className={focus?.includes(i) ? 'highlight' : ''}>
          <small>{labels[i]}</small>
          <b>{n}</b>
          <i style={{ transform: 'scaleX(' + (n / total(c)).toFixed(4) + ')' }} />
        </div>
      ))}
    </div>
  )
}
export function Sample({
  ctx,
  x,
  focus,
  children,
  title,
}: {
  ctx: View
  x: Source
  focus?: number[]
  children?: ReactNode
  title?: string
}) {
  const d = fromSource(x)
  return (
    <section className="record-box s-stack">
      <div className="surface-title">
        <h3>{title ?? '选中记录'}</h3>
        <Tag kind={line(x.batch) === sim ? '' : 'teal'}>{axesName(d.axes)}</Tag>
      </div>
      {children}
      <CountGrid c={x.row.counts} focus={focus} />
      <small>
        {about(x.batch)} · {x.batch.shots} 次<br />
        左位 Q{x.batch.pair[1]} · 右位 Q{x.batch.pair[0]}
      </small>
      <SourceButtons ctx={ctx} x={x} />
    </section>
  )
}
export function Matrix({
  label,
  values,
  rows,
  columns,
  focus,
  choose,
  format,
  range = 1,
  color,
  corner,
  negative = false,
}: {
  label: string
  values: number[][]
  rows: readonly string[]
  columns: readonly string[]
  focus?: number[]
  choose?: (i: number, j: number) => void
  format?: (x: number) => string
  range?: number
  corner?: string
  color?: 'teal' | 'blue'
  negative?: boolean
}) {
  const element = (v: number, i: number, j: number) => {
    const on = !!(focus && i === focus[0] && j === focus[1])
    const fill = Math.min(1, Math.abs(v) / range)
    const rgb = v < 0 && negative ? '180 72 34' : color === 'blue' ? '21 84 184' : '11 117 107'
    const alpha = 0.05 + 0.95 * fill
    const luminance = rgb.split(' ').reduce((L, s, j) => {
      const x = Math.round((1 - alpha) * 255 + alpha * Number(s)) / 255
      return L + [0.2126, 0.7152, 0.0722][j] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
    }, 0)
    const attr = {
      title: rows[i] + ' · ' + columns[j] + '　' + v.toFixed(6),
      style: {
        backgroundColor: 'rgb(' + rgb + ' / ' + alpha + ')',
        color: luminance < 0.179 ? 'white' : luminance < 0.27 ? '#000' : '#101935',
      } as CSSProperties,
    }
    const t = format ? format(v) : (Math.abs(v) < 0.0005 ? 0 : v).toFixed(3).replace('-', '−')
    return (
      <td key={j}>
        {choose ? (
          <button
            {...attr}
            aria-label={t + '，' + rows[i] + ' 行 ' + columns[j] + ' 列'}
            aria-description={'精确值 ' + v.toFixed(6)}
            aria-pressed={on}
            onClick={() => choose(i, j)}
          >
            {t}
          </button>
        ) : (
          <span {...attr}>{t}</span>
        )}
      </td>
    )
  }
  return (
    <table className="r-matrix" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">{corner ?? ''}</th>
          {columns.map((t) => (
            <th scope="col" key={t}>
              {t}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {values.map((row, i) => (
          <tr key={i}>
            <th scope="row">{rows[i]}</th>
            {row.map((v, j) => element(v, i, j))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
export function PickRow({
  ctx,
  b,
  row,
  children,
}: {
  ctx: View
  b: Batch
  row: Entry
  children?: ReactNode
}) {
  return (
    <button
      className="r-cell-link"
      title="查看这条线路的原始记录"
      onClick={() => ctx.show(condition(b, row))}
    >
      {children ?? row.key} <Braces size={14} />
    </button>
  )
}
export function archiveRow(id: string, stage: Parameters<typeof getBatch>[1], key: string) {
  const b = getBatch(id, stage)
  const row = b.entries.find((r) => r.key === key)
  if (!row) throw Error('缺少指定的原始记录')
  return condition(b, row)
}
