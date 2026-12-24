import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Download,
  Focus,
  MoveRight,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Target,
} from 'lucide-react'
import {
  asKey,
  axisName,
  counts,
  label,
  ordered,
  pending,
  showGate,
  word,
  type Note,
  type Score,
} from '../../composer/score.ts'
import { circular, goalVector, weightsOf, type Sketch } from '../../composer/distribution.ts'
import {
  atAngle,
  dial,
  findSteps,
  firstStep,
  moveReport,
  rotIndex,
  scopes,
  type Curve,
  type Evaluation,
  type Plan,
  type Scope,
} from '../../composer/moves.ts'
import { argument, probabilities, state, type State } from '../../composer/wave.ts'
import type { RollState } from '../../composer/session.ts'
import { pct } from '../../lab/engine.ts'
import { Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import { Form, usePlotWidth } from '../research/shared.tsx'
import { percentText, precision } from '../precision.ts'
import '../../assets/moves.css'

const titles: Record<Plan['kind'], string> = {
  link: '补全连线',
  insert: '加一个门',
  retune: '调整角度',
  replace: '替换一个门',
  erase: '移除一个门',
  tail: '在末尾加两步',
  continue: '沿用原稿继续',
}
const tiny = (x: number) => Number(x.toFixed(6))
const lineLabel = (g: Note) => '第 ' + (g.at + 1) + ' 拍 · ' + label(g)
function Notes({ plan }: { plan: Plan }) {
  const scroll = useRef<HTMLDivElement>(null)
  const { next, removed, added } = plan
  const erased = plan.kind === 'erase' ? removed : []
  const visible = ordered([...next.notes, ...erased])
  const columns = Array.from(new Set(visible.map((g) => g.at)))
  const positions = columns.map((_, i) => 40 + 53 * i + 26)
  const width = 54 + 53 * columns.length,
    h = next.n * 38 + 32
  const y = (q: number) => 44 + q * 38
  useLayoutEffect(() => {
    const row = scroll.current
    if (!row) return
    const index = positions[columns.indexOf((added[0] ?? removed[0]).at)]
    row.scrollLeft = Math.max(0, index - row.clientWidth / 2)
  }, [added[0]?.at, removed[0]?.at, width])
  return (
    <div
      className="move-diagram"
      tabIndex={0}
      ref={scroll}
      role="region"
      aria-label="改动位置，只显示有操作的拍子"
    >
      <div className="move-drawing" style={{ width }}>
        <svg className="move-labels" width="35" height={h} aria-hidden="true">
          {next.axes.map((_, q) => (
            <text key={q} x="18" y={y(q) + 4}>
              Q{q}
            </text>
          ))}
        </svg>
        <svg aria-hidden="true" width={width} height={h} viewBox={'0 0 ' + width + ' ' + h}>
          {columns.map((t, k) => (
            <text key={t} x={positions[k]} y="18">
              {String(t + 1).padStart(2, '0')}
            </text>
          ))}
          {next.axes.map((_, q) => (
            <g key={q}>
              <path d={'M35 ' + y(q) + 'H' + (width - 8)} stroke="#4c648f" />
            </g>
          ))}
          {visible.map((g, i) => {
            const x = positions[columns.indexOf(g.at)],
              a = y(g.q),
              b = y(g.to)
            const changed = added.includes(g),
              deleted = erased.includes(g)
            const fill = changed ? '#72edce' : deleted ? '#feadac' : '#cad6f5'
            return (
              <g key={i} opacity={changed || deleted ? 1 : 0.85}>
                {g.to >= 0 && (
                  <>
                    <path d={'M' + x + ' ' + a + 'V' + b} stroke={fill} strokeWidth="2.5" />
                    <circle cx={x} cy={b} r={7} fill="#172949" stroke={fill} strokeWidth="2.5" />
                    <circle cx={x} cy={b} r="2.7" fill={fill} />
                  </>
                )}
                {changed && (
                  <rect
                    x={x - 22}
                    y={a - 16}
                    width={44}
                    height={32}
                    rx="8"
                    stroke={fill}
                    fill="transparent"
                  />
                )}
                <rect x={x - 19} y={a - 13} width={38} height={26} rx="6" fill={fill} />
                <text x={x} y={a + 4} className="move-symbol">
                  {showGate(g.op)}
                </text>
                {deleted && (
                  <path
                    d={'M' + (x - 20) + ' ' + (a + 11) + 'l40 -22'}
                    stroke="#8f2235"
                    strokeWidth="2.2"
                  />
                )}
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
function Sweep({
  curve,
  deg,
  initial,
  change,
}: {
  curve: Curve
  deg: number
  initial: number
  change: (n: number) => void
}) {
  const { ref, width } = usePlotWidth(356)
  const drag = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * width) / rect.width
    if (event.type === 'pointerdown') {
      if (!event.isPrimary || event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      change(Math.max(-180, Math.min(180, Math.round((((x - l) * 360) / (r - l) - 180) * 10) / 10)))
    }
  }
  const l = 36,
    r = width - 20,
    t = 15,
    b = 125
  const x = (n: number) => l + ((n + 180) * (r - l)) / 360,
    y = (f: number) => b - (b - t) * f
  const plotted = (angle: number) => (angle >= -180 && angle <= 180 ? angle : circular(angle))
  const sliderDeg = plotted(deg)
  const markers = width < 345 ? [-180, 0, 180] : [-180, -90, 0, 90, 180]
  const points = Array.from(
    { length: 181 },
    (_, k) => x(2 * k - 180) + ',' + y(atAngle(curve, k * 2 - 180)),
  ).join(' ')
  return (
    <div className="move-sweep">
      <div className="s-between wrap">
        <b>
          <SlidersHorizontal size={15} /> 单门扫角
        </b>
        <button className="s-link" onClick={() => change(initial)}>
          <RotateCcw size={13} />
          原角度 {tiny(initial)}°
        </button>
      </div>
      <div ref={ref} className="move-plot">
        <svg
          viewBox={`0 0 ${width} 150`}
          onPointerDown={drag}
          onPointerMove={drag}
          role="img"
          aria-label={
            '角度与态保真度。' +
            (curve.flat
              ? '本门在所有角度下保真度相同。'
              : '最高为 ' + precision(curve.peak) + '，角度 ' + tiny(curve.angle) + '°。')
          }
        >
          {[0, 0.5, 1].map((v) => (
            <g key={v}>
              <path d={'M' + l + ' ' + y(v) + 'H' + r} stroke="#ced9ee" strokeDasharray="3 3" />
              <text x={l - 9} y={y(v) + 4} textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          {markers.map((n) => (
            <text key={n} x={x(n)} y={b + 18} textAnchor="middle">
              {n}°
            </text>
          ))}
          <polyline points={points} strokeWidth="2.8" fill="none" stroke="#1554b8" />
          <circle
            cx={x(plotted(initial))}
            cy={y(atAngle(curve, initial))}
            r="4.5"
            fill="white"
            stroke="#a45512"
            strokeWidth="2"
          />
          {!curve.flat && (
            <circle
              cx={x(curve.angle)}
              cy={y(curve.peak)}
              r={6.5}
              stroke="#028071"
              strokeWidth="2"
              fill="white"
            />
          )}
          <path
            d={'M' + x(sliderDeg) + ' ' + b + ' V' + y(atAngle(curve, deg))}
            stroke="#455784"
            strokeDasharray="3 3"
          />
          <circle cx={x(sliderDeg)} cy={y(atAngle(curve, deg))} r="4" fill="#3533ab" />
        </svg>
      </div>
      <div className="move-angle">
        <input
          type="range"
          aria-label="试探角度"
          min={-180}
          max={180}
          step={0.1}
          value={sliderDeg}
          aria-valuetext={tiny(deg) + '°'}
          onChange={(e) => change(+e.currentTarget.value)}
        />
      </div>
      <div className="s-between wrap">
        <span className="move-read">
          <b>当前 {tiny(deg)}°</b>
          <small>拖动曲线或滑杆调整</small>
        </span>
      </div>
      <div className="s-between wrap">
        <small>{curve.flat ? '这次扫角的保真度不变。' : '单门最高 ' + precision(curve.peak)}</small>
        {!curve.flat && (
          <button className="s-link" onClick={() => change(curve.angle)}>
            <Focus size={14} />
            用峰值 {tiny(curve.angle)}°
          </button>
        )}
      </div>
    </div>
  )
}
function Match({
  s,
  goal,
  plan,
  before,
}: {
  s: Score
  goal: Sketch
  plan: Plan
  before: Evaluation | null
}) {
  const after = plan.result
  const [phase, toggle] = useState(false)
  const original = before ? state(s, false) : null,
    updated = state(plan.next, false),
    vector = goalVector(goal)
  const prior = original ? probabilities(original) : null
  const p = probabilities(updated),
    target = weightsOf(goal)
  const all = p
    .map((value, i) => ({ i, value, size: Math.max(value, target[i], prior?.[i] ?? 0) }))
    .filter((t) => t.size > 1e-10)
  const top = all
    .sort((a, b) => b.size - a.size || a.i - b.i)
    .slice(0, 6)
    .sort((a, b) => a.i - b.i)
  const ref =
    top.find((x) => target[x.i] > 1e-10 && p[x.i] > 1e-10 && prior && prior[x.i] > 1e-10)?.i ??
    top.find((x) => target[x.i] > 1e-10 && p[x.i] > 1e-10)?.i ??
    top.find((x) => target[x.i] > 1e-10)?.i ??
    target.findIndex((x) => x > 1e-10)
  const cell = (v: State, xs: number[], i: number) => {
    if (!phase) return percentText(xs[i], 1)
    if (xs[i] < 1e-10 || ref < 0 || xs[ref] < 1e-10) return '—'
    return Number(circular(argument(v, i) - argument(v, ref)).toFixed(2)) + '°'
  }
  const phaseOnly = after.tv < 1e-8 && !after.match
  return (
    <div className="move-result">
      <div className="move-overlap">
        <div className="s-between wrap">
          <b>态保真度</b>
          <span>
            {after.match
              ? '制备达标'
              : before && after.overlap > before.overlap + 1e-11
                ? '更接近目标'
                : '与目标比较'}
          </span>
        </div>
        <div className="move-math">
          {before ? <span>{precision(before.overlap)}</span> : <small>待连接</small>}
          <MoveRight size={21} />
          <strong>{precision(after.overlap)}</strong>
        </div>
        <div className="move-scale" aria-hidden="true">
          <i style={{ width: pct(after.overlap, 5) }} />
          {before && <em style={{ left: pct(before.overlap, 5) }} />}
        </div>
        <div className="s-between wrap">
          <span>Z 概率距离</span>
          <b>
            {before ? precision(before.tv) : '—'} → {precision(after.tv)}
          </b>
        </div>
      </div>
      <small>
        {phaseOnly
          ? '概率吻合，相对相位还没有对齐。'
          : after.match
            ? '制备的概率和相对相位都已对齐。试跑计数仍有抽样波动。'
            : '保真度越接近 1 越好，概率距离越小越好。两者都是理想值。'}
      </small>
      <Segments<number>
        label="目标比较"
        value={phase ? 1 : 0}
        set={(n) => toggle(!!n)}
        choices={[
          [0, 'Z 概率'],
          [1, '相对相位'],
        ]}
      />
      <table>
        <caption>
          {all.length > 6 ? '概率最高的六项' : '全部非零项'}
          {phase && ref >= 0 ? ' · 参考 ' + word(ref, s.n) : ''}
        </caption>
        <thead>
          <tr>
            <th>读数</th>
            <th>原稿</th>
            <th>改后</th>
            <th>目标</th>
          </tr>
        </thead>
        <tbody>
          {top.map(({ i }) => (
            <tr key={i}>
              <th>{word(i, s.n)}</th>
              <td>{original && prior ? cell(original, prior, i) : '—'}</td>
              <td>{cell(updated, p, i)}</td>
              <td>{cell(vector, target, i)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {phase && <small>相位按制备完成时的振幅计算。本项或参考项没有可辨的振幅时显示横线。</small>}
    </div>
  )
}
type Props = { r: RollState; close: () => void; done: (message: string) => void; design: () => void }
export default function Moves({ r, close, done, design }: Props) {
  const s = r.data.score,
    goal = r.data.objective!
  const [scope, changeScope] = useState<Scope>('grow')
  const [selection, select] = useState(0),
    [angle, turn] = useState<number>()
  const set = (k: number) => {
    select(k)
    turn(undefined)
  }
  const locked = s.n !== goal.n,
    other = s.axes.some((b) => b !== 'Z')
  const result = useMemo(
    () => (locked ? null : findSteps(s, goal, r.limits, scope)),
    [s, goal, r.limits, scope, locked],
  )
  const candidate = result?.choices[selection]
  const plan =
    candidate && scope === 'dial' && angle !== undefined
      ? dial(s, goal, rotIndex(s, candidate), angle)
      : candidate
  const open = s.notes.some(pending),
    metrics = plan ? counts(plan.next) : null
  const apply = (first: boolean) => {
    if (!plan || r.limits.keep || r.busy) return
    const next = first ? firstStep(s, plan) : plan.next
    r.cancel()
    r.edit(next)
    if (!first) r.local(next)
    done(
      first
        ? '已放入第一步，原有门保留在原拍。'
        : '已在本地试跑 ' + r.data.shots + ' 次。可以撤销本次改动。',
    )
  }
  const message =
    scope === 'grow'
      ? '先保留已有门的位置。试插一门、末尾加两门，或从相同的中间态接上已验证的制备步骤。'
      : scope === 'dial'
        ? '选一个旋转门，观察角度变化对制备的影响。其余门保持原样。'
        : '每次只动一个已有的门。比较删去、替换、改角度后的效果。'
  const unchanged = plan && asKey(plan.next) === asKey(s)
  const downloadPlan = () => {
    if (plan)
      download(
        'qits-move.json',
        JSON.stringify(moveReport(s, goal, r.limits, scope, plan), null, 2),
        'application/json',
      )
  }
  const firstOnly = plan && (plan.kind === 'tail' || plan.kind === 'continue') && plan.added.length > 1
  return (
    <Dialog title="接着我的谱面搭" wide onClose={close}>
      <div
        className="move-lab"
        onFocus={(e) => {
          const el = e.target,
            dialog = el.closest('dialog')
          const top = dialog?.querySelector('.modal-top')?.getBoundingClientRect().bottom
          if (top && el.getBoundingClientRect().top < top + 3) el.scrollIntoView({ block: 'center' })
        }}
      >
        <div className="s-between wrap">
          <Segments<Scope>
            value={scope}
            set={(v) => {
              set(0)
              changeScope(v)
            }}
            label="改动方式"
            choices={(Object.keys(scopes) as Scope[]).map((k) => [k, scopes[k]] as const)}
          />
          <button className="s-link" onClick={design}>
            <Target size={15} />
            改目标
          </button>
        </div>
        <small>{open ? '优先补齐当前拍的连线，保留已接好的门。' : message}</small>
        {locked ? (
          <Help alert>
            目标有 {goal.n} 轨，谱面有 {s.n} 轨。请先调整轨数或修改目标。
          </Help>
        ) : (
          result && (
            <>
              {result.message && <Help alert={!result.before?.match}>{result.message}</Help>}
              {plan && metrics && (
                <>
                  <div className="move-layout">
                    <div className="move-work">
                      <div className="s-between wrap">
                        <label>
                          候选{' '}
                          <select
                            aria-label="选择改动"
                            value={selection}
                            onChange={(e) => set(+e.target.value)}
                          >
                            {result.choices.map((v, k) => (
                              <option value={k} key={k}>
                                {scope === 'dial'
                                  ? lineLabel(v.removed[0])
                                  : k + 1 + ' · ' + titles[v.kind] + ' · ' + precision(v.result.overlap)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <Tag kind="gray">
                          {metrics.total} 个门 · 深度 {metrics.depth}
                        </Tag>
                      </div>
                      <Notes plan={plan} />
                      <div className="move-instructions">
                        <h3>
                          {plan.kind === 'erase' ? '划掉的门将移除' : '亮色标出改动'} ·{' '}
                          {titles[plan.kind]}
                        </h3>
                        <ol>
                          {plan.description.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ol>
                      </div>
                      {scope === 'dial' && plan.curve ? (
                        <Sweep
                          curve={plan.curve}
                          initial={plan.removed[0].deg}
                          deg={plan.added[0].deg}
                          change={turn}
                        />
                      ) : (
                        <>
                          <small>
                            {plan.kind === 'link'
                              ? '连线放回原拍。对调 CX 的两端可能改变结果，CZ、CP 和 SWAP 交换两端的理想变换相同。'
                              : plan.kind === 'retune'
                                ? '固定其他操作，按整圈的保真度曲线选角度。选择「精调角度」可以自己拖动。'
                                : firstOnly
                                  ? '可以只放第一步，留给自己完成。中间一步的保真度可能先下降。'
                                  : plan.kind === 'erase'
                                    ? '只移除标出的门，保留其余拍号。'
                                    : '图中略去空拍。可以在下方检查数值和全部指令。'}
                          </small>
                        </>
                      )}
                    </div>
                    <Match s={s} goal={goal} plan={plan} before={result.before} />
                  </div>
                  {other && (
                    <Help>
                      创作目标按 Z 读出比较。试跑仍会按原稿的 {axisName(s)} 读出。回到谱面后可以换基。
                    </Help>
                  )}
                  <div className="s-between wrap move-actions">
                    <button className="s-link" onClick={downloadPlan}>
                      <Download size={15} />
                      导出试算 JSON
                    </button>
                    <div className="s-inline wrap">
                      {firstOnly && (
                        <button className="s-button" onClick={() => apply(true)} disabled={r.busy}>
                          只放第一步
                          <ArrowRight size={14} />
                        </button>
                      )}
                      <button
                        className="s-primary"
                        onClick={() => apply(false)}
                        disabled={r.busy || unchanged}
                      >
                        <Play size={15} />
                        {unchanged ? '与原稿相同' : '采用并试跑'}
                      </button>
                    </div>
                  </div>
                </>
              )}
              <Form
                title="怎样找到这一步"
                info={'已试算 ' + result.attempts.toLocaleString() + ' 个位置与门的组合'}
              >
                <p>
                  从全零出发，先算出各拍之前的状态，再把目标沿后面的门倒推。两者之间试插一个门，比较改后的态保真度。它等于目标和制备态内积的模平方，考虑了相对相位。概率距离是
                  Z 分布的总变差距离。
                </p>
                <p>
                  单个旋转门的保真度曲线形如 A + B cos θ + C sin θ。算 0°、90°、180°
                  三个值即可确定曲线。蓝点标记当前试算值，棕圈标记原角度，绿圈标记峰值。角度出现多次时，只动选中的这一处。
                </p>
                <p>
                  搜索遵守当前逻辑门与深度上限。保留原稿时，最多试两条未接线的终点组合。两步追加只试含至多一个自由角度的门对。若能接上已验证的制备中间态或两项叠加，也会检查更长的后续步骤。精调以外最多列出五个候选，优先比较态保真度，再按偏好参考基础编译代价。
                </p>
                <p>
                  采纳前会对整条候选从头重算。这里只核对给定输入态，无法推出其他输入等价、全局最优或真机效果。
                </p>
              </Form>
            </>
          )
        )}
      </div>
    </Dialog>
  )
}
