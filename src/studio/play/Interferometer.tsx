import { useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Focus,
  Play,
  RotateCcw,
  Waves,
} from 'lucide-react'
import { pct } from '../../lab/engine.ts'
import {
  asKey,
  axisName,
  beat,
  endOf,
  findAt,
  label,
  maxEvents,
  maxSteps,
  score,
  validScore,
  word,
  type Basis,
  type Score,
} from '../../composer/score.ts'
import {
  contributions,
  exportTerms,
  insertPhase,
  phaseResponse,
  signedAngle,
  timeline,
  vectors,
  type ResponseCurve,
  type Timeline,
} from '../../composer/interference.ts'
import type { RollState } from '../../composer/session.ts'
import { ReferenceScan } from './ReferenceScan.tsx'
import { Dialog, download, Help, Num, Tag } from '../parts.tsx'

const fixed = (v: number, d = 3) => String(+v.toFixed(d)).replace('-', '−')
const echo = score(1, [beat('H', 0, 0), beat('H', 0, 3)], ['Z'], 4)
type Setup = { t: Timeline; alt: boolean }
function chooseView(s: Score): Setup {
  const original = timeline(s)
  if (original.change > 1e-10) return { t: original, alt: false }
  for (const axis of ['X', 'Y'] as const) {
    const t = timeline({ ...s, axes: s.axes.map(() => axis) })
    if (t.change > 1e-10) return { t, alt: true }
  }
  return { t: original, alt: false }
}
function Phasors({
  response: r,
  angle,
  set,
}: {
  response: ResponseCurve
  angle: number
  set: (v: number) => void
}) {
  const id = useId()
  const [a, b] = r.groups
  const phase = Math.hypot(a.x, a.y) > 1e-10 ? Math.atan2(a.y, a.x) : Math.atan2(b.y, b.x)
  const rotate = (v: typeof a, deg: number) => {
    const rad = (deg * Math.PI) / 180 - phase,
      c = Math.cos(rad),
      s = Math.sin(rad)
    return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }
  }
  const u = rotate(a, 0),
    v = rotate(b, angle)
  const size = Math.max(1e-7, Math.hypot(u.x, u.y) + Math.hypot(v.x, v.y))
  const x0 = 152,
    y0 = 106,
    scale = 86 / size
  const x1 = x0 + scale * u.x,
    y1 = y0 - scale * u.y,
    x2 = x1 + scale * v.x,
    y2 = y1 - scale * v.y
  const zero = Math.hypot(x2 - x0, y2 - y0) < 0.12
  const rotatable = Math.hypot(v.x, v.y) * scale > 1e-4
  function rotateTo(e: PointerEvent<SVGSVGElement>) {
    const svg = e.currentTarget,
      m = svg.getScreenCTM()
    if (!rotatable || !m) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    const dx = p.x - x1,
      dy = y1 - p.y
    if (Math.hypot(dx, dy) < 2) return
    const next = ((Math.atan2(dy, dx) - Math.atan2(b.y, b.x) + phase) * 180) / Math.PI
    set(Math.round(signedAngle(next)))
  }
  const arrow = (ax: number, ay: number, bx: number, by: number, c: string, w: number) => {
    if (Math.hypot(ax - bx, ay - by) < 0.2) return null
    const ratio = w > 4 ? 0.73 : 0.7,
      deg = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI
    return (
      <g>
        <path d={`M${ax} ${ay}L${bx} ${by}`} stroke={c} strokeWidth={w} strokeLinecap="round" />
        <path
          transform={`translate(${ax + (bx - ax) * ratio} ${ay + (by - ay) * ratio}) rotate(${deg})`}
          d="M-5 -6L5 0L-5 6Z"
          fill={c}
        />
      </g>
    )
  }
  return (
    <div className="inter-scope">
      <div className="inter-keys">
        <span>Q{r.wire} = 0</span>
        <span>Q{r.wire} = 1</span>
        <span>合振幅</span>
      </div>
      <svg
        viewBox="0 0 304 217"
        data-turn={rotatable}
        onPointerDown={(e) => {
          if (e.isPrimary && e.button === 0 && rotatable) {
            e.currentTarget.setPointerCapture(e.pointerId)
            rotateTo(e)
          }
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) rotateTo(e)
        }}
        role="img"
        aria-label={'两组振幅首尾相加，合振幅长度 ' + fixed(Math.sqrt(r.probability(angle)), 6)}
      >
        <defs>
          <pattern id={id} patternUnits="userSpaceOnUse" width="21.5" height="21.5" x="1.5" y="-1.5">
            <circle cx="0" cy="0" r="1.9" fill="#7087b9" opacity=".48" />
          </pattern>
        </defs>
        <rect x="0" y="0" width="304" height="210" fill={'url(#' + id + ')'} />
        {[0.5, 1].map((z) => (
          <circle
            key={z}
            cx={x0}
            cy={y0}
            r={86 * z}
            fill="none"
            stroke="#6380bb"
            opacity=".6"
            strokeDasharray={z === 1 ? '' : '3 4'}
          />
        ))}
        <path d="M14 106H290M152 6V204" stroke="#728bbf" opacity=".58" />
        <g fontSize="11" fill="#c2d3f5">
          <text x="265" y="98">
            实部
          </text>
          <text x="161" y="16">
            虚部
          </text>
        </g>
        <circle
          cx={x1}
          cy={y1}
          r={scale * Math.hypot(v.x, v.y)}
          fill="none"
          stroke="#68e3d8"
          strokeDasharray="2 4"
          opacity=".72"
        />
        {!zero && (
          <path
            d={`M${x0} ${y0}L${x2} ${y2}`}
            stroke="#fff"
            strokeOpacity=".36"
            strokeWidth="11"
            strokeLinecap="round"
          />
        )}
        {arrow(x0, y0, x1, y1, '#a5abff', 6)}
        {arrow(x1, y1, x2, y2, '#52e2d2', 3.2)}
        <circle cx={x0} cy={y0} r={3.6} fill="#12213d" stroke="#e6eeff" strokeWidth="1.4" />
        <circle cx={x1} cy={y1} r={3.2} fill="#c8cdff" />
        <circle
          cx={x2}
          cy={y2}
          r={zero ? 8 : 4.6}
          fill={zero ? 'none' : 'white'}
          stroke="#f4f7ff"
          strokeWidth="1.8"
        />
      </svg>
      <div className="inter-scale">
        <span>外圈振幅 {fixed(size, 4)}</span>
        <span>合振幅 {fixed(Math.sqrt(r.probability(angle)), 4)}</span>
      </div>
    </div>
  )
}
function Curve({ r, value, set }: { r: ResponseCurve; value: number; set: (v: number) => void }) {
  const max = Math.max(r.max, r.measured, 0.0001)
  const y = (p: number) => 83 - (p / max) * 71
  const x = (v: number) => 12 + (300 * (v + 180)) / 360
  const line = Array.from(
    { length: 121 },
    (_, i) => x(3 * i - 180) + ' ' + y(r.probability(3 * i - 180)),
  ).join('L')
  const shift = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const deg = Math.round(((((e.clientX - rect.left) / rect.width) * 324 - 12) / 300) * 360 - 180)
    set(Math.max(-180, Math.min(180, deg)))
  }
  return (
    <div className="inter-curve">
      <svg
        viewBox="0 0 324 106"
        preserveAspectRatio="none"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (e.isPrimary && e.button === 0) {
            e.currentTarget.setPointerCapture(e.pointerId)
            shift(e)
          }
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) shift(e)
        }}
      >
        <path d="M12 12H312M12 47H312M12 83H312M162 12V83" fill="none" stroke="#d9dfef" />
        <path d={'M' + line + 'L312 83L12 83Z'} fill="#1d63cc" opacity=".09" />
        <path d={'M' + line} fill="none" stroke="#1554b8" strokeLinecap="round" strokeWidth="2.5" />
        <path
          d={'M12 ' + y(r.measured) + 'H312'}
          stroke="#ad5319"
          strokeWidth="1.7"
          strokeDasharray="5 4"
        />
        <path d={'M' + x(value) + ' 8V83'} stroke="#0e4399" strokeWidth="1.6" />
        <circle
          cx={x(value)}
          cy={y(r.probability(value))}
          r="4.6"
          fill="#1554b8"
          stroke="white"
          strokeWidth="1.8"
        />
        <g fill="#435675" fontSize="12">
          <text x="2" y="101">
            −180°
          </text>
          <text x="154" y="101">
            0°
          </text>
          <text x="288" y="101">
            180°
          </text>
        </g>
      </svg>
      <input
        type="range"
        min="-180"
        max="180"
        step="any"
        aria-label="试转相位角"
        aria-valuetext={fixed(value, 5) + ' 度'}
        value={value}
        onChange={(e) => set(+e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            set(
              Math.max(
                -180,
                Math.min(180, value + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1)),
              ),
            )
          }
        }}
      />
    </div>
  )
}
function Details({
  t,
  k,
  cut,
  wire,
  angle,
}: {
  t: Timeline
  k: number
  cut: number
  wire: number
  angle: number
}) {
  const terms = contributions(t, cut, k),
    { parts } = vectors(terms, wire, angle)
  const save = () =>
    download(
      'qits-amplitudes.json',
      JSON.stringify(exportTerms(t, cut, k, wire, angle), null, 2),
      'application/json',
    )
  return (
    <details className="inter-table">
      <summary>振幅明细与计算方法 · {parts.length} 项</summary>
      <div className="s-stack compact">
        <p>
          按切入点的 Z
          位串分解，列出对所选读数有非零贡献的项。每项的复振幅是前半段到达该位串的振幅，乘以后半段从该位串到所选结果的振幅。
        </p>
        <div className="table-zone" role="region" tabIndex={0} aria-label="振幅明细，可左右滚动">
          <table className="s-table">
            <thead>
              <tr>
                <th>位串</th>
                <th>拍末概率</th>
                <th>后段条件概率</th>
                <th>模长</th>
                <th>相位</th>
                <th>单项模方</th>
              </tr>
            </thead>
            <tbody>
              {parts.map((v) => (
                <tr key={v.index}>
                  <th>{word(v.index, t.score.n)}</th>
                  <td>{pct(v.atCut, 3)}</td>
                  <td>{pct(v.transition, 3)}</td>
                  <td>
                    <Num v={Math.sqrt(v.power)} d={5} />
                  </td>
                  <td>{fixed(v.angle, 3)}°</td>
                  <td>{pct(v.power, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          完整演化先把复振幅相加，再取模平方。若在切入点测量全部轨道的 Z
          并丢弃结果，就将各项模平方相加。图中按 Q{wire}{' '}
          的值分两组合成，第一组合振幅为实轴参考。表格取未试转前首个非零项作相位参考。整体相位无物理影响。
        </small>
        <small>
          横向滑动会预演一次 RZ。两组振幅分别记为 A 和 B，所选读数概率为 |A + exp(iθ)
          B|²。虚线表示全部轨道先测 Z 再丢弃结果的概率。多条轨道时，它通常不同于 |A|² + |B|²。
        </small>
        <div>
          <button className="s-button" onClick={save}>
            <Download size={14} />
            导出振幅分解 JSON
          </button>
        </div>
      </div>
    </details>
  )
}
type Props = { r: RollState; cursor: number; close: () => void; reset: () => void }
type Snapshot = { t: Timeline; cut: number; wire: number; k: number; degrees: number }
type ModeProps = {
  original: Score
  mode: boolean
  saved?: Snapshot
  toggle: (v: Snapshot) => void
  stale: boolean
}
function Experiment({
  r,
  cursor,
  close,
  reset,
  original,
  mode,
  saved,
  toggle,
  stale,
}: ModeProps & Props) {
  const [setup] = useState(() => chooseView(original))
  const [t, draw] = useState(saved?.t ?? setup.t),
    [cut, move] = useState(
      saved?.cut ?? (!mode && cursor >= 0 && cursor <= original.steps ? cursor : t.best),
    )
  const [wire, choose] = useState(saved?.wire ?? t.cuts[cut].best.wire)
  const [k, follow] = useState(saved?.k ?? t.cuts[cut].best.outcome)
  const [degrees, set] = useState(saved?.degrees ?? (mode ? 180 : 0)),
    [error, show] = useState('')
  const angle = degrees === 360 ? 0 : degrees
  const s = t.score,
    axes = axisName(s),
    initial = axisName(original)
  const terms = useMemo(() => contributions(t, cut, k), [t, cut, k])
  const response = phaseResponse(terms, wire)
  const prob = response.probability(angle),
    delta = prob - response.measured
  const rotated = Math.abs(signedAngle(angle)) > 1e-9
  const alternative = axes !== initial
  const canApply = mode || alternative || rotated
  const limits = r.limits
  const limited =
    limits.keep || limits.maxGates < maxEvents || limits.maxTwo < maxEvents || limits.maxDepth < maxSteps
  const outside =
    rotated &&
    (s.notes.length >= maxEvents || cut >= maxSteps || (endOf(s) === maxSteps && !!findAt(s, wire, cut)))
  const best = response.max - response.min
  function seek(next: number) {
    move(next)
    show('')
  }
  function suggest(view = t) {
    const next = view.best
    draw(view)
    move(next)
    choose(view.cuts[next].best.wire)
    follow(view.cuts[next].best.outcome)
    set(0)
    show('')
  }
  function readout(b: string) {
    draw(timeline(b === initial ? original : { ...original, axes: b.split('').reverse() as Basis[] }))
    show('')
  }
  function write() {
    if (stale) return
    show('')
    try {
      const next = insertPhase(t, cut, wire, angle)
      if (!validScore(next)) throw Error('请先缩短谱面。')
      r.cancel()
      if (asKey(next) !== asKey(r.data.score)) r.adopt(next)
      r.local(next)
      reset()
      close()
    } catch (e) {
      show((e as Error).message)
    }
  }
  const menu = [...new Set([initial, ...['X', 'Y', 'Z'].map((b) => b.repeat(original.n))])]
  const view = t.change > 1e-10 ? t : setup.t
  return (
    <>
      <div className="s-between wrap">
        <div className="s-inline wrap">
          <Waves size={18} />
          <h3>{mode ? '两个 H，试着让 0 消失' : '原谱面 · ' + original.n + ' 轨'}</h3>
          <Tag kind="gray">理论预演</Tag>
        </div>
        <button className="s-link inter-toggle" onClick={() => toggle({ t, cut, wire, k, degrees })}>
          {mode ? (
            <>
              <ArrowLeft size={15} />
              回到原谱面
            </>
          ) : (
            '试试单轨相消'
          )}
        </button>
      </div>
      <div className="inter-panel">
        <div className="s-between wrap">
          <label className="s-inline">
            读出预演
            <select value={axes} onChange={(e) => readout(e.target.value)} aria-label="干涉读出方向">
              {menu.map((b) => (
                <option key={b} value={b}>
                  {b}
                  {initial === b ? ' · 原设置' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="s-inline">
            追踪读数
            <select aria-label="追踪读数" value={k} onChange={(e) => follow(+e.target.value)}>
              {t.final.map((_, i) => (
                <option key={i} value={i}>
                  {word(i, s.n)}
                </option>
              ))}
            </select>
          </label>
          <button className="s-link" disabled={view.change <= 1e-10} onClick={() => suggest(view)}>
            <Focus size={14} />
            {view !== t && view.change > 1e-10 ? axisName(view.score) + ' · ' : ''}找敏感拍
          </button>
        </div>
        {alternative && (
          <div className="inter-switch">
            {setup.alt && axes === axisName(setup.t.score)
              ? '为看清相位变化，先用 ' + axes + ' 预演。'
              : '当前预演 ' + axes + ' 读出。'}
            原稿仍为 {initial}。
            <button className="s-link" onClick={() => readout(initial)}>
              看原设置
            </button>
          </div>
        )}
        <div className="inter-cursor">
          <button
            className="s-icon"
            disabled={cut === 0}
            aria-label="提前一拍"
            onClick={() => seek(cut - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <div className="inter-timing">
            <div className="s-between">
              <b>{cut === 0 ? '第一拍前' : '第 ' + cut + ' 拍后'}</b>
              <span>{cut === 0 ? '初始全零态' : t.groups[cut - 1].map(label).join(' · ') || '空拍'}</span>
            </div>
            <div className="impact-line" aria-hidden="true">
              {t.cuts.map((v) => (
                <i
                  key={v.index}
                  data-active={v.index === cut}
                  style={{ height: 3 + 18 * v.best.modulation + 'px' }}
                />
              ))}
            </div>
            <input
              type="range"
              aria-label="选择干涉切入点"
              min={0}
              max={s.steps}
              step={1}
              value={cut}
              onChange={(e) => seek(+e.target.value)}
            />
          </div>
          <button
            className="s-icon"
            disabled={cut === s.steps}
            aria-label="推后一拍"
            onClick={() => seek(cut + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="inter-grid">
          <Phasors response={response} angle={angle} set={set} />
          <div className="inter-result">
            <div className="inter-reading">
              <div>
                <small>连续演化 · {word(k, s.n)}</small>
                <b>{pct(prob, 2)}</b>
              </div>
              <div>
                <small>中途先测 Z</small>
                <b>{pct(response.measured, 2)}</b>
              </div>
            </div>
            <div className="s-between wrap">
              <label className="s-inline">
                试转
                <select value={wire} aria-label="试转轨道" onChange={(e) => choose(+e.target.value)}>
                  {s.axes.map((_, q) => (
                    <option key={q} value={q}>
                      Q{q}
                    </option>
                  ))}
                </select>
              </label>
              <b>RZ {fixed(angle, 4)}°</b>
              <button className="s-link" onClick={() => set(0)}>
                <RotateCcw size={13} />
                归零
              </button>
            </div>
            <Curve r={response} value={angle} set={set} />
            <div className="inter-extremes">
              <button disabled={best < 1e-10} onClick={() => set(response.minAngle)}>
                调到最低 <b>{pct(response.min, 2)}</b>
              </button>
              <button disabled={best < 1e-10} onClick={() => set(response.maxAngle)}>
                调到最高 <b>{pct(response.max, 2)}</b>
              </button>
            </div>
          </div>
        </div>
        <div className="inter-caption">
          <b>
            {Math.abs(delta) < 1e-9 ? '概率一致' : delta > 0 ? '干涉增强' : '干涉减弱'}
            {Math.abs(delta) > 1e-9 ? ' ' + fixed(Math.abs(delta) * 100, 2) + ' 个百分点' : ''}
          </b>
          <span>
            {best > 1e-10
              ? '拖动圆盘或曲线，白点越靠近圆心，读数越少。虚线为此时测所有轨的 Z 并丢弃结果。'
              : t.change > 1e-10
                ? '此处转动这条轨不会改变所选概率。可换一个读数、轨道或切入点。'
                : '此读出下未发现相位可调的读数。试试换基，或打开单轨相消示例。'}
          </span>
        </div>
        {mode && axes === 'Z' && cut > 0 && cut < s.steps && (
          <ReferenceScan angle={degrees} k={k} set={set} curve={response.probability} />
        )}
        <Details t={t} k={k} cut={cut} angle={angle} wire={wire} />
        {stale && <Help alert>原谱面在预演期间发生了变化。请关闭后重新打开实验。</Help>}
        {(outside || error) && (
          <Help alert>{error || '当前谱面没有足够空间插入 RZ，仍可在这里预演。'}</Help>
        )}
        <div className="inter-actions">
          <small>
            {limited ? '手动编辑，助教约束不限制本次写回。' : '本地理想推演。'}写回
            {mode ? '将替换原谱面，可撤销' : '将保留原有量子门'}。{rotated ? '加入 RZ，' : ''}按 {axes}{' '}
            读出，省略中途测量。
          </small>
          <button className="s-primary" disabled={stale || outside || !canApply} onClick={write}>
            <Play size={14} fill="currentColor" />
            {mode ? '载入示例并试跑' : '写回谱面并试跑'}
          </button>
        </div>
      </div>
    </>
  )
}
export function Interferometer(props: Props) {
  const [base] = useState(props.r.data.score)
  const panel = useRef<HTMLDivElement>(null)
  const switched = useRef(false)
  const [demo, switchDemo] = useState(false)
  const [cache, remember] = useState<(Snapshot | undefined)[]>([])
  useLayoutEffect(() => {
    if (switched.current) panel.current?.querySelector<HTMLButtonElement>('.inter-toggle')?.focus()
  }, [demo])
  function toggle(v: Snapshot) {
    switched.current = true
    remember(demo ? [cache[0], v] : [v, cache[1]])
    switchDemo(!demo)
  }
  const stale = asKey(base) !== asKey(props.r.data.score) || base.steps !== props.r.data.score.steps
  return (
    <Dialog title="干涉实验" wide onClose={props.close}>
      <div className="interference" ref={panel}>
        <Experiment
          key={Number(demo)}
          mode={demo}
          {...props}
          original={demo ? echo : base}
          stale={stale}
          saved={cache[Number(demo)]}
          toggle={toggle}
        />
      </div>
    </Dialog>
  )
}
