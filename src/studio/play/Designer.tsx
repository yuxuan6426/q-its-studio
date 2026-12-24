import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  ChartSpline,
  Check,
  ChevronLeft,
  ChevronRight,
  CodeXml,
  Eraser,
  LoaderCircle,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react'
import { pct } from '../../lab/engine.ts'
import type { RollState } from '../../composer/session.ts'
import {
  checkShape,
  isSketch,
  originName,
  readSketch,
  selectPreparation,
  shapeOf,
  sketchOptions,
  sketchText,
  weightsOf,
  type Origin,
  type Sketch,
} from '../../composer/distribution.ts'
import { percentText } from '../precision.ts'
import { validScore, word, type Score } from '../../composer/score.ts'
import { maxNative } from '../../composer/compiler.ts'
import { Dialog, Help, Tag } from '../parts.tsx'
import { Thumb } from './Library.tsx'

type Props = { r: RollState; close: () => void; reset: () => void; ready: boolean }
function range(n: number) {
  return Array.from({ length: n }, (_, i) => i)
}
function copy(sketch: Sketch, n = sketch.n) {
  const values = range(1 << n)
  return {
    n,
    weights: values.map((i) => sketch.weights[i] ?? 0),
    phases: values.map((i) => sketch.phases[i] ?? 0),
  }
}
function palette(label: string, n: number) {
  const count = 1 << n,
    indices = range(count)
  const weights = indices.map((i) =>
    label === '均匀'
      ? 50
      : label === '波峰'
        ? Math.round(100 * Math.sin(((i + 0.5) * Math.PI) / count) ** 2)
        : label === '反相双峰' && (i === 0 || i === count - 1)
          ? 65
          : label === '三重奏' && i < 3
            ? i === 1
              ? 100
              : 50
            : 0,
  )
  return {
    n,
    weights,
    phases: indices.map((i) =>
      label === '反相双峰' && i === count - 1 ? 180 : label === '三重奏' && i === 1 ? 90 : 0,
    ),
  }
}
function numeric(n: number) {
  return Number(n.toPrecision(11)).toString()
}
function NumberEntry({
  value,
  min,
  max,
  title,
  change,
  report,
}: {
  value: number
  min: number
  max: number
  title: string
  report: (value: boolean) => void
  change: (n: number) => void
}) {
  const [draft, write] = useState<string | null>(null)
  const current = draft ?? numeric(value)
  useEffect(() => () => report(false), [])
  const valid =
    current.trim() !== '' &&
    Number.isFinite(Number(current)) &&
    Number(current) >= min &&
    Number(current) <= max
  return (
    <input
      aria-label={title}
      type="number"
      min={min}
      max={max}
      step="any"
      inputMode={min < 0 ? undefined : 'decimal'}
      aria-invalid={!valid}
      value={current}
      onChange={(e) => {
        const x = e.target.value
        write(x)
        const ok = x !== '' && Number(x) >= min && Number(x) <= max
        report(!ok)
        if (ok) change(Number(x))
      }}
      onBlur={() => {
        if (valid) write(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}
type Comparison = { forSketch: Sketch; score?: Score; message: string }
export function Designer({ r, close, ready, reset }: Props) {
  const [badWeight, checkWeight] = useState(false),
    [badPhase, checkPhase] = useState(false)
  const invalid = badWeight || badPhase
  const current = useMemo(() => shapeOf(r.data.score), [r.data.score])
  const [s, set] = useState<Sketch>(() => r.data.objective ?? current)
  const [past, history] = useState<Sketch[]>([]),
    [selected, pick] = useState(0)
  const [text, write] = useState<string | null>(null),
    [problem, fail] = useState('')
  const [other, comparison] = useState<Comparison>(),
    [working, busy] = useState(false)
  const [chosen, select] = useState<Origin>()
  const request = useRef<AbortController | null>(null)
  const drag = useRef<{ id: number; cap: number; last: number; value: number } | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const fallback = s.weights,
    valid = isSketch(s),
    p = valid ? weightsOf(s) : fallback
  const count = p.length,
    limit = Math.max(100, Math.ceil(Math.max(...s.weights)))
  const [small, resize] = useState(() => matchMedia('(max-width:560px)').matches)
  useEffect(() => {
    const query = matchMedia('(max-width:560px)')
    const change = () => resize(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  const width = Math.min(count, small ? 4 : 8),
    start = Math.floor(selected / width) * width
  const ids = range(width).map((i) => i + start)
  const all = useMemo(() => sketchOptions(s, other?.forSketch === s ? other.score : null), [s, other])
  const allowed = useMemo(
    () => selectPreparation(all, r.data.score, r.limits),
    [all, r.data.score, r.limits],
  )
  const choice = allowed.find((x) => x.origin === chosen) ?? allowed[0]
  const note = word(selected, s.n),
    limits = r.limits
  function remember() {
    history((list) => [s, ...list.slice(0, 39)])
  }
  function replace(next: Sketch, save = true, at = selected) {
    if (save) remember()
    request.current?.abort()
    busy(false)
    pick(Math.min(next.weights.length - 1, at))
    set(next)
    fail('')
    select(undefined)
  }
  function change(key: 'weights' | 'phases', x: number, i = selected) {
    if (s[key][i] === x) return
    const next = copy(s)
    next[key][i] = x
    replace(next, true, i)
  }
  function key(e: KeyboardEvent<HTMLDivElement>, i: number) {
    const n = s.weights[i],
      step = e.shiftKey ? 10 : 1
    if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
      const index = Math.max(0, Math.min(count - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))
      pick(index)
      requestAnimationFrame(() => document.getElementById('goal-' + index)?.focus())
    } else if (['Home', 'End', 'ArrowUp', 'ArrowDown', 'Delete'].includes(e.key)) {
      change(
        'weights',
        e.key === 'Home' || e.key === 'Delete'
          ? 0
          : e.key === 'End'
            ? limit
            : Math.min(limit, Math.max(0, n + (e.key === 'ArrowUp' ? step : -step))),
        i,
      )
    } else return
    e.preventDefault()
  }
  function paint(e: PointerEvent<HTMLDivElement>, first = false) {
    if (!e.isPrimary || (first && e.button !== 0) || (!first && drag.current?.id !== e.pointerId)) return
    const box = e.currentTarget.getBoundingClientRect()
    const index =
      start + Math.max(0, Math.min(width - 1, Math.floor(((e.clientX - box.left) * width) / box.width)))
    const cap = first ? limit : drag.current!.cap
    const y = (box.bottom - e.clientY) / box.height
    const value = Math.round(Math.max(0, Math.min(1, y)) * cap)
    if (first) {
      remember()
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    const previous = first ? null : drag.current
    const next = copy(s)
    if (previous && index !== previous.last) {
      const delta = index - previous.last
      for (let j = 1; j < Math.abs(delta); j++)
        next.weights[previous.last + j * Math.sign(delta)] = Math.round(
          previous.value + ((value - previous.value) * j) / Math.abs(delta),
        )
    }
    next.weights[index] = value
    drag.current = { id: e.pointerId, cap, last: index, value }
    replace(next, false, index)
  }
  async function compare() {
    if (invalid || !valid || working) return
    const ctrl = new AbortController()
    request.current = ctrl
    busy(true)
    try {
      const res = await fetch('/api/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(s),
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(42000)]),
      })
      if (!res.ok) throw Error()
      const { score } = await res.json()
      if (ctrl.signal.aborted) return
      if (validScore(score) && checkShape(score, s).match) {
        const distinct = sketchOptions(s, score).some((x) => x.origin === 'stateprep')
        comparison({
          forSketch: s,
          score,
          message: distinct ? '已复算 Qiskit 线路，按当前约束筛选。' : 'Qiskit 返回了相同的门序列。',
        })
      } else comparison({ forSketch: s, message: 'StatePreparation 没有返回 64 门内能通过复算的方案。' })
    } catch {
      if (!ctrl.signal.aborted)
        comparison({ forSketch: s, message: '暂时无法比较，可以继续使用浏览器内的方案。' })
    } finally {
      if (!ctrl.signal.aborted) busy(false)
    }
  }
  function useTarget(generate: boolean) {
    if (invalid || !valid || text !== null || (generate && !choice)) return
    r.cancel()
    r.update({ objective: s })
    if (generate) {
      r.adopt(choice.score)
      r.local(choice.score)
    }
    reset()
    close()
  }
  const priority =
    limits.priority === 'cz' ? 'CZ 数' : limits.priority === 'depth' ? '逻辑深度' : '原生门数'
  return (
    <Dialog title="画出目标分布" wide onClose={close}>
      <div
        className="goal-studio"
        onFocus={(e) => {
          const field = e.target
          const dialog = field.closest('dialog')
          if (!dialog || field.closest('.goal-actions')) return
          const top = dialog.querySelector('.modal-top')?.getBoundingClientRect().bottom
          const bottom = dialog.querySelector('.goal-actions')?.getBoundingClientRect().top
          const box = field.getBoundingClientRect()
          if (
            (top !== undefined && box.top < top + 6) ||
            (bottom !== undefined && box.bottom > bottom - 6)
          )
            field.scrollIntoView({ block: 'center', behavior: 'instant' })
        }}
      >
        <div className="goal-scroll">
          <div className="s-between wrap">
            <div className="s-inline wrap">
              <select
                aria-label="目标轨数"
                value={s.n}
                disabled={text !== null}
                onChange={(e) => replace(copy(s, Number(e.target.value)))}
              >
                {range(6).map((i) => (
                  <option key={i} value={i + 1}>
                    {i + 1} 轨 · {2 << i} 个读数
                  </option>
                ))}
              </select>
              <button
                className="s-link"
                disabled={!past.length || text !== null}
                onClick={() => {
                  replace(past[0], false)
                  history(past.slice(1))
                }}
              >
                <Undo2 size={15} />
                撤销
              </button>
              <button
                className="s-link"
                disabled={text !== null}
                onClick={() => replace(current, true, 0)}
              >
                <RotateCcw size={15} />
                从谱面取值
              </button>
            </div>
            <button
              className="s-button"
              onClick={() => {
                write(text !== null ? null : sketchText(s))
                fail('')
              }}
            >
              {text !== null ? (
                <>
                  <ChartSpline size={15} />
                  取消文本修改
                </>
              ) : (
                <>
                  <CodeXml size={16} />
                  精确输入
                </>
              )}
            </button>
          </div>
          {text === null ? (
            <>
              <div className="goal-toolbar">
                <div className="s-inline wrap">
                  {['反相双峰', '三重奏', '波峰', '均匀'].map((label) => (
                    <button
                      key={label}
                      onClick={() =>
                        replace(palette(label, label === '三重奏' ? Math.max(2, s.n) : s.n), true, 0)
                      }
                    >
                      {label}
                    </button>
                  ))}
                  <button onClick={() => replace(palette('', s.n), true, 0)}>
                    <Eraser size={13} />
                    清空
                  </button>
                </div>
                {width < count && (
                  <div className="s-inline">
                    <button aria-label="上一组读数" disabled={!start} onClick={() => pick(start - width)}>
                      <ChevronLeft size={15} />
                    </button>
                    <span>
                      {start / width + 1} / {count / width}
                    </span>
                    <button
                      aria-label="下一组读数"
                      disabled={start + width >= count}
                      onClick={() => pick(start + width)}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                )}
              </div>
              <div className="goal-pad">
                <div className="s-between wrap">
                  <span>划动绘制权重 · 自动换算概率</span>
                  <span>{p.filter((x) => x > 0).length} 项非零 · 最右位 Q0</span>
                </div>
                <div className="goal-values">
                  {ids.map((i) => (
                    <span key={i}>{percentText(p[i], 1)}</span>
                  ))}
                </div>
                <div
                  className="goal-bars"
                  onPointerDown={(e) => paint(e, true)}
                  onPointerMove={(e) => paint(e)}
                  onPointerUp={() => {
                    drag.current = null
                  }}
                  onPointerCancel={() => {
                    drag.current = null
                  }}
                  onLostPointerCapture={() => {
                    drag.current = null
                  }}
                >
                  {ids.map((i) => (
                    <div
                      role="slider"
                      aria-orientation="vertical"
                      key={i}
                      id={'goal-' + i}
                      tabIndex={0}
                      aria-valuenow={Math.round(s.weights[i] * 1e6) / 1e6}
                      aria-valuemin={0}
                      aria-valuemax={limit}
                      aria-valuetext={numeric(s.weights[i]) + '，概率 ' + percentText(p[i], 2)}
                      aria-label={word(i, s.n) + ' 权重'}
                      onFocus={() => pick(i)}
                      onKeyDown={(e) => key(e, i)}
                      data-selected={selected === i}
                    >
                      <span style={{ height: pct(s.weights[i] / limit, 5) }} />
                    </div>
                  ))}
                </div>
                <div className="goal-labels">
                  {ids.map((i) => (
                    <button key={i} onClick={() => pick(i)} aria-pressed={i === selected}>
                      {word(i, s.n)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="goal-fine">
                <b>
                  {note}
                  <small>{percentText(p[selected], 2)}</small>
                </b>
                <label>
                  权重
                  <NumberEntry
                    report={checkWeight}
                    title="选中项权重"
                    key={'w' + selected}
                    min={0}
                    max={1e6}
                    value={s.weights[selected]}
                    change={(x) => change('weights', x)}
                  />
                </label>
                <div className="goal-phase">
                  <svg viewBox="-16 -16 32 32" aria-hidden="true">
                    <circle r="14.5" fill="#eeedff" stroke="#babef4" />
                    <path d="M-14 0H14M0 -14V14" stroke="#c6cbed" />
                    <g transform={'rotate(' + -s.phases[selected] + ')'}>
                      <path d="M0 0H12" stroke="#1554b8" strokeWidth="2" />
                      <circle cx="12" cy="0" r="2.5" fill="#1554b8" />
                    </g>
                  </svg>
                  <input
                    aria-label="旋转相位"
                    type="range"
                    min="-360"
                    max="360"
                    step="1"
                    value={s.phases[selected]}
                    onChange={(e) => change('phases', Number(e.target.value))}
                  />
                </div>
                <label>
                  相位 °
                  <NumberEntry
                    report={checkPhase}
                    title="选中项相位"
                    key={'p' + selected}
                    min={-360}
                    max={360}
                    value={s.phases[selected]}
                    change={(x) => change('phases', x)}
                  />
                </label>
              </div>
              {invalid && (
                <Help alert>
                  {badWeight ? '权重须在 0 至 1000000 之间。' : ''}
                  {badPhase ? '相位须在 −360° 至 360° 之间。' : ''} 请更正数值后再生成。
                </Help>
              )}
              <small>
                点位串选中一项。相位改变干涉，在 Z
                基直接读出时柱高不变。取值使用测量前的状态，跳过未连完的门。
              </small>
            </>
          ) : (
            <div className="s-stack compact">
              <p>
                每行写一个位串、相对权重和可选的相位角。也可使用总和为 100% 的百分数。未写的位串权重归零。
              </p>
              <textarea
                aria-label="目标文本"
                spellCheck={false}
                placeholder={'001 7 90°\n110 3 0°'}
                value={text}
                onChange={(e) => {
                  write(e.target.value)
                  fail('')
                }}
                rows={6}
                maxLength={5500}
              />
              {problem && <Help alert>{problem}</Help>}
              <div>
                <button
                  className="s-primary"
                  onClick={() => {
                    try {
                      const next = readSketch(text)
                      replace(
                        next,
                        true,
                        next.weights.findIndex((w) => w > 0),
                      )
                      write(null)
                    } catch (e) {
                      fail((e as Error).message)
                    }
                  }}
                >
                  更新画板
                </button>
              </div>
            </div>
          )}
          {text === null && (
            <>
              <div className="goal-options">
                <div className="s-between wrap">
                  <h3>从零态生成谱面</h3>
                  {ready ? (
                    <button
                      className="s-link"
                      onClick={compare}
                      disabled={
                        invalid || !valid || working || (other?.forSketch === s && !!other?.score)
                      }
                    >
                      {working && <LoaderCircle className="spinning" size={14} />}比较 Qiskit 方案
                    </button>
                  ) : (
                    <Tag>离线可用</Tag>
                  )}
                </div>
                <small>
                  按{priority}优先 · 最多 {limits.maxGates} 个门，{limits.maxTwo} 个双轨门，深度{' '}
                  {limits.maxDepth}
                  {limits.keep ? ' · 已锁定原线路变换' : ''}
                </small>
                {other?.forSketch === s && <small role="status">{other.message}</small>}
                <div className="goal-choices">
                  {!invalid &&
                    allowed.map((x) => (
                      <button key={x.origin} onClick={() => select(x.origin)} aria-pressed={choice === x}>
                        <div className="s-inline">
                          <Thumb s={x.score} />
                          <div>
                            <b>{originName[x.origin]}</b>
                            <small>
                              {x.metrics.total} 门 · 深度 {x.metrics.depth} · 直编 {x.size} 门，含 {x.cz}{' '}
                              CZ
                            </small>
                          </div>
                        </div>
                        {choice === x && <Check size={17} />}
                      </button>
                    ))}
                </div>
                {invalid ? null : !valid ? (
                  <Help alert>请先画出至少一根有高度的柱子。</Help>
                ) : !choice ? (
                  <Help alert>
                    {all.length
                      ? '可制备线路未满足助手中的约束。可先固定目标，再调整限制。'
                      : '当前方法未找到 64 个逻辑门内的精确线路。可以先固定目标、减少轨数，或试试双峰。'}
                  </Help>
                ) : (
                  <small className="goal-verified">
                    已复算 · 态保真度 {choice.verified.overlap.toFixed(6)} · 概率距离{' '}
                    {choice.verified.tv.toExponential(1)}
                    {choice.size > maxNative ? ' · 直编超过云端上限，请先本地试跑。' : ''}
                  </small>
                )}
              </div>
            </>
          )}
        </div>
        {text === null && (
          <div className="goal-actions">
            <small>全 Z 读出 · 仅本地采样 · 可撤销换谱</small>
            <button className="s-button" disabled={invalid || !valid} onClick={() => useTarget(false)}>
              固定目标，自己搭
            </button>
            <button className="s-primary" disabled={invalid || !choice} onClick={() => useTarget(true)}>
              <Play size={14} fill="currentColor" />
              生成谱面并试跑
            </button>
          </div>
        )}
      </div>
    </Dialog>
  )
}
