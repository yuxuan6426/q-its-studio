import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  memo,
  type PointerEvent,
} from 'react'
import {
  ArrowRight,
  ChartSpline,
  ChevronDown,
  Crosshair,
  Download,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react'
import { axisName, label, ordered, rotary, word, type Score } from '../../composer/score.ts'
import { gateErrors } from '../../composer/requests.ts'
import { constraints } from '../../composer/copilot.ts'
import { processOverlap } from '../../composer/wave.ts'
import { makeKnob } from '../../composer/knobs.ts'
import type { SweepStart } from '../../composer/sweepIntent.ts'
import {
  nearby,
  previewAt,
  principal,
  readAt,
  sampleSizes,
  single,
  solution,
  sweepCsv,
  sweepReport,
  trial,
  valueAt,
  witnesses,
  type Aim,
  type Meter,
  type SamplePlan,
  type Solution,
  type Sweep,
  type Trial,
} from '../../composer/sweep.ts'
import type { RollState } from '../../composer/session.ts'
import { isNum, randomSeed, shotsList } from '../../lab/engine.ts'
import { Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import { usePlotWidth } from '../research/shared.tsx'
import '../../assets/sweep.css'

const number = (d: number, k = 5) => String(Number(d.toFixed(k)))
const angle = (v: number) => number(v, 6) + '°'
const nameOf = (m: Meter) => (m.kind === 'prob' ? 'P(' + m.read + ')' : '⟨' + m.read + '⟩')
function describe(m: Meter, v: number, k = 4) {
  if (m.kind === 'prob') return number(100 * v, k) + '%'
  return number(v, k + 1)
}

function Curve({
  meter: m,
  analysis: a,
  deg,
  set,
  data,
  targetOK,
  valid,
}: {
  targetOK: boolean
  valid: boolean
  meter: Meter
  analysis: Solution
  deg: number
  set: (d: number) => void
  data: Trial | null
}) {
  const { ref, width: w } = usePlotWidth(540)
  const id = useId()
  const width = Math.max(230, w),
    height = width < 370 ? 190 : 215
  const left = m.kind === 'prob' ? 44 : 36,
    right = width - 22,
    top = 13,
    base = height - 28
  const axis = (d: number) => left + (d / 360) * (right - left)
  const level = (v: number) => base - (base - top) * (m.kind === 'prob' ? v : (1 + v) / 2)
  const current = deg === 360 ? 360 : principal(deg),
    x = axis(current),
    y = level(valueAt(a.f, current))
  const pathOf = (f: Solution['f']) =>
    Array.from(
      { length: 181 },
      (_, i) => (i ? 'L' : 'M') + axis(i * 2) + ',' + level(valueAt(f, i * 2)),
    ).join(' ')
  const d = pathOf(a.f)
  const gesture = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | null } | null>(null)
  function pick(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const pos = (width * (e.clientX - box.left)) / box.width
    set(Math.min(360, Math.max(0, Math.round(((pos - left) * 360) / (right - left)))))
  }
  return (
    <div ref={ref} className="sweep-chart">
      <svg
        viewBox={'0 0 ' + width + ' ' + height}
        role="img"
        aria-label={
          nameOf(m) +
          ' 随角度从 0° 到 360° 在 ' +
          describe(m, a.low) +
          ' 到 ' +
          describe(m, a.high) +
          ' 之间变化。可用下方滑块选择角度。'
        }
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          gesture.current = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            axis: e.pointerType === 'mouse' ? 'x' : null,
          }
          if (e.pointerType === 'mouse') pick(e)
        }}
        onPointerMove={(e) => {
          const g = gesture.current
          if (!g || g.id !== e.pointerId) return
          const dx = Math.abs(e.clientX - g.x),
            dy = Math.abs(e.clientY - g.y)
          if (!g.axis && Math.max(dx, dy) > 7) g.axis = dx > dy * 1.3 ? 'x' : 'y'
          if (g.axis === 'x') pick(e)
        }}
        onPointerUp={(e) => {
          const g = gesture.current
          if (!g || g.id !== e.pointerId) return
          if (g.axis === 'x' || (!g.axis && Math.abs(e.clientY - g.y) <= 7)) pick(e)
          gesture.current = null
        }}
        onLostPointerCapture={() => {
          gesture.current = null
        }}
        onPointerCancel={() => {
          gesture.current = null
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#1d63cc" stopOpacity=".16" />
            <stop offset="1" stopColor="#1d63cc" stopOpacity=".015" />
          </linearGradient>
          <clipPath id={id + '-frame'}>
            <rect x={left} y={top - 1} width={right - left} height={base - top + 2} />
          </clipPath>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const v = m.kind === 'prob' ? t : 2 * t - 1
          return (
            <g key={t}>
              <path
                d={'M' + left + ' ' + level(v) + 'H' + right}
                stroke={v === 0 ? '#c3cadc' : '#e7eaf4'}
              />
              <text x={left - 8} y={level(v) + 4} textAnchor="end">
                {describe(m, v, 1)}
              </text>
            </g>
          )
        })}
        {[0, 90, 180, 270, 360].map((t) => (
          <g key={t}>
            <path d={'M' + axis(t) + ' ' + top + 'V' + base} stroke="#e6e9f3" strokeDasharray="2 4" />
            <text x={axis(t)} y={base + 20} textAnchor="middle">
              {t}°
            </text>
          </g>
        ))}
        <path d={d + 'V' + base + 'H' + left + 'Z'} fill={'url(#' + id + ')'} />
        <path d={d} stroke="#1554b8" fill="none" strokeWidth={2.8} />
        {targetOK && (
          <path
            d={'M' + left + ' ' + level(a.target) + 'H' + right}
            stroke="#ac551e"
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
        )}
        {targetOK &&
          a.attainable &&
          !a.flat &&
          a.answers.map((t) => (
            <circle
              key={t.deg}
              r={4}
              cx={axis(principal(t.deg))}
              cy={level(t.value)}
              stroke="#bc5919"
              strokeWidth="2"
              fill="white"
            />
          ))}
        {data && (
          <>
            <path
              d={pathOf(data.fit)}
              clipPath={'url(#' + id + '-frame)'}
              stroke="#008678"
              fill="none"
              strokeDasharray="2 3"
              strokeWidth={1.7}
            />
            {data.rows.map((r) => (
              <g key={r.deg} stroke="#00776b">
                <path
                  d={'M' + axis(r.deg) + ' ' + level(r.interval[0]) + 'V' + level(r.interval[1])}
                  opacity=".65"
                />
                <circle cx={axis(r.deg)} cy={level(r.value)} r={2.6} fill="#fff" />
              </g>
            ))}
          </>
        )}
        {valid && (
          <>
            <path d={'M' + x + ' ' + top + 'V' + base} stroke="#273d69" strokeDasharray="2 3" />
            <circle cx={x} cy={y} r={9} fill="#1d63cc" opacity=".2" />
            <circle cx={x} cy={y} r={5.5} fill="#0e4399" stroke="#fff" strokeWidth="2" />
          </>
        )}
      </svg>
    </div>
  )
}

function Readouts({ meter: m, set }: { meter: Meter; set: (v: Meter) => void }) {
  const mean = m.kind === 'pauli',
    skip = mean ? 'I' : '*',
    active = m.read.split('').filter((v) => v !== skip).length
  const replace = (s: string, i: number, v: string) => s.slice(0, i) + v + s.slice(i + 1)
  return (
    <div className="sweep-mask" role="group" aria-label="按高位到 Q0 选择读出">
      {[...m.basis].map((v, i) => {
        const q = 'Q' + (m.basis.length - 1 - i),
          bit = m.read[i]
        return (
          <div className="sweep-wire" key={i}>
            <b>{q}</b>
            <select
              value={v}
              aria-label={q + ' 测量方向'}
              onChange={(e) =>
                set({
                  ...m,
                  basis: replace(m.basis, i, e.target.value),
                  read: mean && bit !== 'I' ? replace(m.read, i, e.target.value) : m.read,
                })
              }
            >
              {['Z', 'X', 'Y'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <select
              value={bit}
              aria-label={q + (mean ? ' 关联选择' : ' 目标读数')}
              onChange={(e) => set({ ...m, read: replace(m.read, i, e.target.value) })}
            >
              {mean ? (
                <option value={v}>参与</option>
              ) : (
                <>
                  <option value="0">读 0</option>
                  <option value="1">读 1</option>
                </>
              )}
              <option value={skip} disabled={active === 1 && bit !== skip}>
                忽略
              </option>
            </select>
          </div>
        )
      })}
    </div>
  )
}

type Props = { init: SweepStart; r: RollState; close: () => void; done: (message: string) => void }
const TrialTable = memo(function TrialTable({
  spec,
  data,
  select,
}: {
  spec: Sweep
  data: Trial
  select: (angle: number) => void
}) {
  const m = spec.meter
  return (
    <div className="sweep-proof">
      <div className="s-between wrap">
        <div>
          <b>本地理想采样 · 共 {data.plan.shots * data.plan.points} 次</b>
          <small>均方根误差 {describe(m, data.rmse)}，相对整圈理想曲线计算。每个读数来自独立制备。</small>
        </div>
        <button
          className="s-link"
          onClick={() => download('qits-sweep.csv', sweepCsv(spec, data.plan), 'text/csv')}
        >
          <Download size={15} />
          逐点 CSV
        </button>
      </div>
      <details>
        <summary>
          逐点查看计数和区间 <ChevronDown size={15} />
        </summary>
        <div className="sweep-scroll" tabIndex={0} role="region" aria-label="逐角度本地采样表">
          <table>
            <thead>
              <tr>
                <th>选角度</th>
                <th>{m.kind === 'prob' ? '符合' : '乘积为正'}</th>
                <th>采样</th>
                <th>理想值</th>
                <th>95% 区间</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((t) => (
                <tr key={t.deg}>
                  <th scope="row">
                    <button
                      className="s-link"
                      onFocus={(e) => {
                        const btn = e.currentTarget,
                          region = btn.closest<HTMLElement>('.sweep-scroll')!
                        const top = region.querySelector('thead')!.getBoundingClientRect().bottom + 5
                        const box = btn.getBoundingClientRect()
                        if (box.top < top) region.scrollTop -= top - box.top
                        else if (box.bottom > region.getBoundingClientRect().bottom - 4)
                          region.scrollTop += box.bottom - region.getBoundingClientRect().bottom + 4
                      }}
                      onClick={() => select(t.deg)}
                    >
                      {angle(t.deg)}
                    </button>
                  </th>
                  <td>
                    {t.positive} / {data.plan.shots}
                  </td>
                  <td>{describe(m, t.value, 2)}</td>
                  <td>{describe(m, t.ideal, 2)}</td>
                  <td>{t.interval.map((v) => describe(m, v, 2)).join(' – ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>
          每个角度单独计算 Wilson 区间。关联读数把正号比例 p 换算为 2p − 1。区间不覆盖整条曲线。CSV
          包含全部位串的计数。
        </small>
      </details>
    </div>
  )
})

function Work({
  s,
  index,
  init,
  notice,
  r,
  done,
}: { s: Score; index: number; notice: string } & Pick<Props, 'init' | 'r' | 'done'>) {
  const g = ordered(s.notes)[index]
  const [meter, change] = useState(init.meter ?? single(s, g.q))
  const mean = meter.kind === 'pauli'
  const [aim, choose] = useState<'max' | 'min' | 'target'>(
    typeof init.goal === 'string' ? init.goal : 'target',
  )
  const [target, write] = useState(
    typeof init.goal === 'number' ? number(init.goal * (mean ? 1 : 100), 14) : mean ? '0.5' : '75',
  )
  const targetOK =
    aim !== 'target' || (target.trim() !== '' && isNum(Number(target), mean ? -1 : 0, mean ? 1 : 100))
  const goal: Aim = aim === 'target' ? (targetOK ? Number(target) / (mean ? 1 : 100) : 0) : aim
  const spec = useMemo(() => ({ source: s, index, meter, goal }), [s, index, meter, goal])
  const analysis = useMemo(() => solution(spec), [spec])
  const { flat, answers, low, high, target: wanted, attainable } = analysis
  const search = useMemo(() => witnesses({ source: s, index }), [s, index])
  const best = search[0]
  const [manual, preview] = useState<number>()
  const [raw, input] = useState<string>()
  const valid =
    raw === undefined ||
    (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim()) && isNum(Number(raw), -720, 720))
  const deg =
    raw !== undefined && valid
      ? Number(raw)
      : (manual ?? (targetOK && attainable && init.goal !== undefined ? answers[0].deg : g.deg))
  function move(d: number) {
    input(undefined)
    preview(d)
  }
  const at = readAt(spec, deg),
    value = at.value!
  const [points, count] = useState(24),
    [shots, sample] = useState(r.data.shots)
  const [plan, record] = useState<SamplePlan | null>(null)
  const focus = useRef<HTMLHeadingElement>(null)
  const data = useMemo(
    () => (plan ? trial({ source: s, index, meter, goal: 'max' }, plan) : null),
    [plan, s, index, meter],
  )
  const next = previewAt(spec, deg)
  const errors = constraints(next, r.limits)
  if (init.prior) errors.push(...constraints(next, init.prior))
  if (init.allowed) errors.push(...gateErrors(next, init.allowed))
  if ((r.limits.keep || init.prior?.keep) && processOverlap(r.data.score, next) < 1 - 1e-10)
    errors.push('已锁定原变换与读出')
  const blocked = errors.length > 0 || !valid || !targetOK || r.busy
  const basis = axisName(r.data.score)
  const axesChanged = meter.basis !== basis
  function setMeter(m: Meter) {
    if (m.kind !== meter.kind) {
      write(m.kind === 'prob' ? '75' : '0.5')
      choose('target')
    }
    change(m)
    record(null)
    preview(deg)
  }
  function switchMeter(kind: Meter['kind']) {
    if (kind === meter.kind) return
    const read = [...meter.read]
      .map((c, i) => (kind === 'pauli' ? (c === '*' ? 'I' : meter.basis[i]) : c === 'I' ? '*' : '1'))
      .join('')
    setMeter({ ...meter, kind, read })
  }
  function setAngle(n: number) {
    if (!isNum(n, -720, 720)) return
    move(n)
  }
  function apply() {
    if (blocked) return
    r.cancel()
    r.adopt(next, undefined, !!init.draft || !!notice)
    const run = r.local(next)
    if (run)
      done(
        '第 ' +
          (g.at + 1) +
          ' 拍 ' +
          g.op +
          ' 已设为 ' +
          angle(deg) +
          '，本地试跑 ' +
          run.shots +
          ' 次。可用撤销回到原稿。',
      )
  }
  const selectPoint = useCallback(
    (d: number) => {
      input(undefined)
      preview(nearby(d, g.deg))
      focus.current?.focus()
    },
    [g.deg],
  )
  const isTarget = valid && targetOK && attainable && Math.abs(value - wanted) < 2e-12
  const original = analysis.checks[2].direct
  const top = at.p
    .map((p, i) => ({ p, i }))
    .filter((t) => t.p > 1e-10)
    .sort((a, b) => Math.round(b.p * 1e12) - Math.round(a.p * 1e12))
    .slice(0, 4)
  const obstacles = [...new Set(errors)].join('，')
  return (
    <>
      {!!notice && (
        <div className="sweep-intro">{notice}。起始角已通过全部输入的等价检查，采用后才会写回。</div>
      )}
      <div className="sweep-row">
        <Segments
          label="观察量"
          value={meter.kind}
          set={switchMeter}
          choices={[
            ['prob', '读数概率'],
            ['pauli', '泡利关联'],
          ]}
        />
        <Readouts meter={meter} set={setMeter} />
      </div>
      <div className="sweep-main">
        <section className="sweep-plot">
          <div className="s-between wrap">
            <div className="sweep-heading">
              <h3 ref={focus} tabIndex={-1}>
                {!mean && meter.read.replaceAll('*', '').length === 1
                  ? 'Q' +
                    (meter.read.length - 1 - meter.read.search(/[01]/)) +
                    ' 读到 ' +
                    meter.read.replaceAll('*', '')
                  : nameOf(meter)}
                <span> · {meter.basis} 读出</span>
              </h3>
              <strong>{valid ? describe(meter, value) : '—'}</strong>
            </div>
            <div className="sweep-legend">
              <span>理想值</span>
              {targetOK && <span className="sweep-target">目标 {describe(meter, wanted)}</span>}
              {data && <span className="sweep-sampled">采样与拟合</span>}
            </div>
          </div>
          <Curve
            meter={meter}
            analysis={analysis}
            deg={deg}
            targetOK={targetOK}
            valid={valid}
            set={setAngle}
            data={data}
          />
          <div className="sweep-drag">
            <input
              aria-label="沿曲线调角度"
              type="range"
              min="0"
              max="360"
              step="0.1"
              value={deg === 360 ? 360 : principal(deg)}
              onChange={(e) => setAngle(+e.target.value)}
            />
            <label className="sweep-precise">
              <input
                aria-label="选定角度"
                aria-invalid={!valid}
                type="text"
                inputMode="decimal"
                value={raw ?? number(deg, 9)}
                onChange={(e) => input(e.target.value)}
              />
              °
            </label>
          </div>
          {!valid && (
            <div role="alert" className="sweep-error">
              请输入 −720° 到 720° 的角度，可填小数。
            </div>
          )}
          <div className="s-between wrap sweep-range">
            <span>
              可达{' '}
              <b>
                {describe(meter, low)} – {describe(meter, high)}
              </b>
            </span>
            <button className="s-link" onClick={() => move(g.deg)}>
              <RotateCcw size={14} />
              回到 {angle(g.deg)}
            </button>
          </div>
        </section>

        <section className="sweep-solve">
          <h3>
            <Crosshair size={16} />
            想得到怎样的结果？
          </h3>
          <Segments
            label="求解方式"
            value={aim}
            set={(v) => {
              choose(v)
              preview(deg)
            }}
            choices={[
              ['target', '指定值'],
              ['max', '最大'],
              ['min', '最小'],
            ]}
          />
          {aim === 'target' ? (
            <label className="sweep-desired">
              {mean ? '目标关联' : '目标概率'}
              <input
                aria-invalid={!targetOK}
                aria-label={mean ? '目标关联' : '目标百分比'}
                type="number"
                step="any"
                value={target}
                min={mean ? -1 : 0}
                max={mean ? 1 : 100}
                onChange={(e) => {
                  write(e.target.value)
                  preview(deg)
                }}
              />
              {!mean ? '%' : ''}
            </label>
          ) : (
            <div className="sweep-desired">
              {aim === 'max' ? '最高' : '最低'}可达 <b>{describe(meter, wanted)}</b>
            </div>
          )}
          <div role="status" className={'sweep-status ' + (!targetOK || !attainable ? 'out' : '')}>
            {!targetOK
              ? mean
                ? '请输入 −1 至 1 的数。'
                : '请输入 0 至 100 的百分比。'
              : flat
                ? attainable
                  ? '任意角度都达到目标。'
                  : '这项读数不随角度变化，目标不可达。'
                : !attainable
                  ? '只调这个门无法达到目标。最近能到 ' + describe(meter, analysis.best) + '。'
                  : isTarget
                    ? '选定角度已达到理想目标。'
                    : '点选一个解，预览线路变化。'}
          </div>
          {targetOK && !flat && (
            <div className="sweep-roots">
              {answers.map((a, i) => (
                <button
                  className="s-button"
                  key={i}
                  aria-pressed={Math.abs(principal(deg - a.deg + 180) - 180) < 1e-8}
                  onClick={() => move(a.deg)}
                >
                  <span>
                    {attainable ? (answers.length === 1 ? '唯一解' : i ? '另一解' : '推荐解') : '最近点'}
                  </span>
                  <b>{angle(a.deg)}</b>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          )}
          {flat && (
            <p>
              {best.radius
                ? '试着换个读法，让旋转的影响显现。'
                : '所有泡利读数都不变。这个门在当前输入上至多改变整体相位。'}
            </p>
          )}
          <small>
            {mean ? '参与的轨道读到 0 记 +1，1 记 −1。取乘积的平均。' : '星号代表忽略该位，右端是 Q0。'}
            {!flat && ' 每圈解只列一次。'}
          </small>
        </section>
      </div>
      {targetOK && attainable && !flat && answers.length === 2 && (
        <div className="sweep-find">
          <div>
            <b>同一个读数，状态也一样吗？</b>
            <small>
              对照 {angle(answers[0].deg)} 与 {angle(answers[1].deg)}，寻找最容易区分的测量。
            </small>
          </div>
          <button
            className="s-link"
            onClick={() =>
              r.chooseContrast({
                a: previewAt(spec, answers[0].deg),
                b: previewAt(spec, answers[1].deg),
                origin: 'sweep',
              })
            }
          >
            比较两种解 <ArrowRight size={14} />
          </button>
        </div>
      )}
      {best.radius > analysis.radius * (mean ? 1 : 2) + 1e-10 && (
        <div className="sweep-find">
          <div>
            <b>试试 {nameOf(best.meter)}</b>
            <small>
              比较了 {search.length} 个泡利算符，这一项的峰谷差最大，为 {number(2 * best.radius)}。
            </small>
          </div>
          <button
            className="s-link"
            onClick={() => {
              setMeter(best.meter)
              choose('max')
              focus.current?.focus()
            }}
          >
            换个读法 <ArrowRight size={14} />
          </button>
        </div>
      )}
      {valid && (
        <div className="sweep-preview">
          <div>
            <b>
              {g.op} · {angle(g.deg)} → {angle(deg)}
            </b>
            <small>
              {nameOf(meter)}　{describe(meter, original)} → {describe(meter, value)}
            </small>
          </div>
          <div className="sweep-peaks">
            {top.map(({ p, i }) => (
              <span key={i}>
                <b>{word(i, next.n)}</b> {describe({ ...meter, kind: 'prob' }, p, 2)}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="sweep-apply">
        <div>
          <small>
            {obstacles
              ? obstacles + '。只能预览。'
              : (init.draft ? '采用整份助教草稿。' : '') +
                (axesChanged
                  ? '读出也会从 ' + basis + ' 改为 ' + meter.basis + '。'
                  : '保留原读出方向。') +
                '只在本地试跑。'}
          </small>
          <small>
            {!valid ? '角度无效。' : targetOK && !isTarget ? '当前角度未达到目标。' : ''}
            {r.data.objective ? '原创作目标继续保留。' : ''}
          </small>
        </div>
        <button className="s-primary" disabled={blocked} onClick={apply}>
          <Play size={15} />
          {init.draft ? '采用整份并试跑' : axesChanged ? '采用角度与读出并试跑' : '采用此角度并试跑'}
        </button>
      </div>
      <div className="sweep-sample">
        <div className="s-between wrap">
          <div>
            <b>沿曲线取样</b>
            <small>0° 起等间距，不重复取 360°。</small>
          </div>
          <div className="s-inline wrap">
            <select
              aria-label="角度数量"
              value={points}
              onChange={(e) => {
                count(+e.target.value)
                record(null)
              }}
            >
              {sampleSizes.map((v) => (
                <option key={v} value={v}>
                  {v} 个角度
                </option>
              ))}
            </select>
            <select
              aria-label="每个角度采样次数"
              value={shots}
              onChange={(e) => {
                sample(+e.target.value)
                record(null)
              }}
            >
              {shotsList.map((v) => (
                <option key={v} value={v}>
                  每点 {v} 次
                </option>
              ))}
            </select>
            <button
              className="s-button"
              onClick={() => {
                record({ points, shots, seed: randomSeed() })
                focus.current?.focus()
              }}
            >
              <ChartSpline size={16} />
              {data ? '再采一轮' : '本地逐点采样'}
            </button>
          </div>
        </div>
        {data && <TrialTable data={data} spec={spec} select={selectPoint} />}
      </div>
      <div className="sweep-find sweep-reference">
        <div>
          <b>真机案例 · 单轨 RY</b>
          <small>120° 与 240° 在理想 Z 读出下都是 75%。实际测到多少？</small>
        </div>
        <a className="s-link" href="#research/rotation">
          看天衍复测 <ArrowRight size={14} />
        </a>
      </div>
      <div className="s-between wrap">
        <details className="sweep-method">
          <summary>
            为什么三个角度就够了？
            <ChevronDown size={16} />
          </summary>
          <p>
            从全零输入出发，只改同一个门的一处角度，其他操作固定。RX、RY、RZ 和 CP
            的两组本征相位只相差一个转角，读数概率和泡利平均值都能写成 c + a cos θ + b sin θ。用
            0°、90°、180° 算出三个系数。
          </p>
          <p>
            再把 270°、−45°、原始角度和候选解放回完整电路计算。角度相差 360°
            时读数相同，代表值尽量靠近原来的角度。解按每圈统计，误差小于 10⁻¹² 的边界按数值精度处理。
          </p>
          <p>
            c = {number(analysis.f.constant, 8)}，a = {number(analysis.f.cos, 8)}，b ={' '}
            {number(analysis.f.sin, 8)}。三个检验点的最大误差为{' '}
            {Math.max(...analysis.checks.map((t) => Math.abs(t.direct - t.prediction))).toExponential(2)}
            。
          </p>
          {data && (
            <p>
              采样虚线用整圈数据做最小二乘拟合，保留常数项与一阶正弦、余弦项。有限样本可能使拟合超出物理区间，图上只显示区间内的部分。推荐角度从理想线路求解。
            </p>
          )}
        </details>
        <button
          className="s-link"
          disabled={!targetOK || !valid}
          onClick={() =>
            download(
              'qits-sweep.json',
              JSON.stringify(sweepReport(spec, deg, plan), null, 2),
              'application/json',
            )
          }
        >
          <Download size={15} />
          导出复算 JSON
        </button>
      </div>
    </>
  )
}

export default function SweepDialog({ init, r, close, done }: Props) {
  const proposal = useMemo(() => makeKnob(init.source), [init])
  const lab = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = lab.current
    if (!el) return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      const focus = document.activeElement
      if (focus instanceof HTMLElement && el.contains(focus) && focus.matches('input,select'))
        focus.scrollIntoView({ block: 'nearest' })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const [index, pick] = useState(init.index ?? proposal?.index ?? 0)
  if (!proposal)
    return (
      <Dialog title="调参实验" onClose={close}>
        <Help>请确认连线完整。若谱面已满，可先留出一个空位放置 RX、RY、RZ 或 CP，再试一次。</Help>
      </Dialog>
    )
  const s = proposal.source
  const choices = ordered(s.notes)
    .map((g, i) => ({ g, i }))
    .filter((t) => rotary(t.g.op))
  return (
    <Dialog title="调参实验" wide onClose={close}>
      <div ref={lab} className="sweep-lab">
        {init.question && (
          <div className="sweep-quote">
            <Tag>本地求解</Tag>
            <span>
              {init.draft ? '助教草稿 · ' : ''}
              {init.question}
            </span>
          </div>
        )}
        <div className="s-between wrap sweep-top">
          <label>
            <SlidersHorizontal size={16} />
            调哪一块
            <select aria-label="选择旋转门" value={index} onChange={(e) => pick(Number(e.target.value))}>
              {choices.map(({ g, i }) => (
                <option value={i} key={i}>
                  第 {g.at + 1} 拍 · {label(g)}
                </option>
              ))}
            </select>
          </label>
          <small>
            {init.draft ? '助教草稿' : '完整谱面'} · {s.n} 轨 · 全零输入 · 理想计算
          </small>
        </div>
        <Work key={index} s={s} index={index} notice={proposal.message} init={init} r={r} done={done} />
      </div>
    </Dialog>
  )
}
