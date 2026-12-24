import { useRef, useState, type CSSProperties } from 'react'
import {
  Activity,
  ArrowUpRight,
  ChartNoAxesColumn,
  ChevronDown,
  Cloud,
  Expand,
  Play,
  Table2,
  Waves,
  ScanSearch,
  SlidersHorizontal,
} from 'lucide-react'
import { pct, shotsList, wilson } from '../../lab/engine.ts'
import { platforms } from '../../lab/runs.ts'
import { precision, percentText } from '../precision.ts'
import { preparationCheck, objectiveBins } from '../../composer/distribution.ts'
import { aim } from '../../composer/puzzles.ts'
import { axisName, blank, pending, validScore, word, type Score } from '../../composer/score.ts'
import { asLogical, description, runMatches } from '../../composer/records.ts'
import type { RollState } from '../../composer/session.ts'
import { localAxis, probabilityEntries, state } from '../../composer/wave.ts'
import { Dialog, Help, Num, Segments, Tag } from '../parts.tsx'
import { PhasorIcon } from '../icons.tsx'
function Phasor({ p, angle }: { p: number; angle: number }) {
  return (
    <svg className="output-phase" viewBox="0 0 42 42" aria-hidden="true">
      <circle cx={21} cy={21} r={19} fill="#fafbfd" stroke="#dde2ec" />
      <path d="M2 21h38M21 2v38" stroke="#e5e7ef" strokeDasharray="2 2" />
      {p > 1e-10 && (
        <g transform={'rotate(' + -angle + ' 21 21)'}>
          <circle cx={21} cy={21} r={18 * Math.sqrt(p)} fill="#1d4ed8" opacity=".1" />
          <path d={'M21 21 h' + 18 * Math.sqrt(p)} strokeWidth={1.8} stroke="#1d4ed8" />
          <circle cx={21 + 18 * Math.sqrt(p)} cy={21} r={2.2} fill="#0b1220" />
        </g>
      )}
    </svg>
  )
}
type Props = {
  scan: () => void
  r: RollState
  plan: () => void
  explore: () => void
  design: () => void
  otherBusy: boolean
  notify: (message: string) => void
  cursor: number
  jump: (n: number) => void
  cloud: () => void
  book: (id: string) => void
  preview?: { id: string; score: Score; title: string; pinned?: boolean } | null
}
export function Output({
  scan,
  r,
  plan,
  explore,
  design,
  otherBusy,
  notify,
  cursor,
  jump,
  cloud,
  book,
  preview,
}: Props) {
  const nextStep = useRef<HTMLButtonElement>(null),
    heading = useRef<HTMLHeadingElement>(null)
  const [view, set] = useState('plot'),
    [all, expand] = useState(false),
    [showZeros, zeros] = useState(false)
  const s = r.data.score,
    final = cursor < 0 || cursor >= s.steps,
    k = final ? s.steps : cursor
  const open = s.notes.some(pending)
  const latest = r.latest
  const v = state(s, true, k, 0, true),
    pre = state(s, false, k, 0, true)
  const raw = final && !open && latest && runMatches(latest.r, s) ? latest.r : null
  const observations = raw ? asLogical(raw) : null
  const sketch = r.mission ? null : r.data.objective
  const compare = sketch && sketch.n === s.n && final && !open ? preparationCheck(s, sketch) : null
  const target =
    r.mission?.target.n === s.n
      ? aim(r.mission)
      : sketch && sketch.n === s.n
        ? objectiveBins(sketch, s)
        : null
  const other = s.axes.some((x) => x !== 'Z')
  const targetName = r.mission ? '关卡目标' : other ? '目标 · ' + axisName(s) : '创作目标'
  const rows = probabilityEntries(v)
  const draftProbs =
    preview && validScore(preview.score) && preview.score.n === s.n
      ? probabilityEntries(state(preview.score, true, preview.score.steps, 0, true))
      : null
  const active = rows.filter(
    (row) => row.p > 1e-9 || observations?.[row.i] || target?.[row.i] || (draftProbs?.[row.i]?.p ?? 0) > 1e-9,
  )
  const visible = rows.length <= 8 || showZeros ? rows : active
  const height = (row: (typeof rows)[number]) =>
    Math.max(
      row.p,
      target?.[row.i] ?? 0,
      draftProbs?.[row.i]?.p ?? 0,
      (observations?.[row.i] ?? 0) / (raw?.shots ?? 1),
    )
  const top = [...visible]
    .sort((a, b) => height(b) - height(a) || a.i - b.i)
    .slice(0, 8)
    .sort((a, b) => a.i - b.i)
  const max = Math.max(
    ...(target ?? []),
    ...top.map((row) =>
      Math.max(
        row.p,
        draftProbs?.[row.i]?.p ?? 0,
        (observations?.[row.i] ?? 0) / (raw?.shots ?? 1),
      ),
    ),
  )
  const scale =
    max > 0.5000001 ? 1 : max > 0.2500001 ? 0.5 : max > 0.1250001 ? 0.25 : max > 0.0625001 ? 0.125 : max
  const normal = rows.find((q) => q.p > 1e-10)?.phase ?? 0
  const phase = (angle: number) => Number((((angle - normal + 540) % 360) - 180).toFixed(4))
  const source = raw ? (latest?.imported ? '导入记录' : platforms[raw.backend]) : ''
  const table = (
    <div
      className="table-zone output-data"
      tabIndex={0}
      role="region"
      aria-label="横向查看概率与测量数据"
    >
      <table className="s-table" aria-label={axisName(s) + ' 基的输出分布'}>
        <thead>
          <tr>
            <th>读数</th>
            <th>理想概率{other ? ' · ' + axisName(s) : ''}</th>
            {target && <th>{targetName}</th>}
            <th>相对相位</th>
            {observations && (
              <>
                <th>计数</th>
                <th>频率</th>
                <th>95% 区间</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => {
            const count = observations?.[row.i] ?? 0
            return (
              <tr key={row.i}>
                <th>{row.name}</th>
                <td>{percentText(row.p, 3)}</td>
                {target && <td>{percentText(target[row.i], 3)}</td>}
                <td>{row.p < 1e-10 ? '—' : phase(row.phase) + '°'}</td>
                {raw && (
                  <>
                    <td>{count}</td>
                    <td>{pct(count / raw.shots, 2)}</td>
                    <td>
                      {wilson(count, raw.shots)
                        .map((x) => pct(x))
                        .join(' – ')}
                    </td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
  const analysisStrip = !r.mission && (
    <div className="analysis-rail" role="group" aria-label="实验分析工具">
      <span className="analysis-label">实验分析</span>
      <button
        className="analysis-btn inter-launch"
        onClick={explore}
        disabled={open}
        title={open ? '请先接完联动门' : '调相位，看怎样增强或抵消'}
      >
        <Waves size={14} />
        干涉实验
      </button>
      <button
        className="analysis-btn launch-compare"
        onClick={scan}
        disabled={open || r.busy}
        title={open ? '先补全线路' : '扫描完整线路中的一个角度'}
      >
        <SlidersHorizontal size={14} />
        调参实验
      </button>
      <button
        className="analysis-btn launch-compare"
        disabled={open}
        title={open ? '请先接完联动门' : '尝试找出最能区分两份制备的读出方向'}
        onClick={() => r.chooseContrast({ a: s, origin: 'score' })}
      >
        <ScanSearch size={14} />
        选基对照
      </button>
    </div>
  )
  const filters = rows.length > 8 && (
    <button className="s-link" onClick={() => zeros(!showZeros)}>
      {showZeros ? '收起空结果' : '显示所有读数'} <ChevronDown size={14} />
    </button>
  )
  return (
    <section className="s-card preview-wave">
      <div className="surface-title">
        <div className="s-inline wrap">
          <h2 ref={heading} tabIndex={-1}>
            <Activity size={17} /> {open ? '草稿预演' : final ? '输出分布' : '第 ' + cursor + ' 拍'}
          </h2>
          <Tag>{axisName(s)}</Tag>
          {draftProbs && <Tag kind="amber">草稿预览</Tag>}
        </div>
        <div className="s-inline">
          <Segments
            value={view}
            label="输出视图"
            set={set}
            choices={[
              [
                'plot',
                <>
                  <ChartNoAxesColumn size={14} />
                  概率
                </>,
              ],
              [
                'phase',
                <>
                  <PhasorIcon size={14} />
                  相位
                </>,
              ],
              [
                'data',
                <>
                  <Table2 size={14} />
                  数值
                </>,
              ],
            ]}
          />
          <button className="s-icon" aria-label="展开全部状态" onClick={() => expand(true)}>
            <Expand size={15} />
          </button>
        </div>
      </div>
      {sketch && (
        <div className="pinned-goal">
          <div className="s-inline wrap">
            <button className="s-link" onClick={design}>
              编辑目标
            </button>
            {s.n === sketch.n && (
              <button ref={nextStep} className="s-link" onClick={plan} disabled={r.busy}>
                接着搭 <ArrowUpRight size={15} />
              </button>
            )}
            {compare ? (
              <>
                <Tag kind={compare.match ? 'teal' : undefined}>
                  {compare.match ? '理想态达标' : '对照中'}
                </Tag>
                <small>
                  Z 概率距离 {precision(compare.tv)} · 态保真度 {precision(compare.overlap)}
                </small>
                {other && (
                  <>
                    <small>上方比较制备态。下方将原稿和目标一起换到 {axisName(s)} 基读出。</small>
                    <button
                      className="s-link"
                      onClick={() => {
                        r.cancel()
                        r.edit({ ...s, axes: s.axes.map(() => 'Z') })
                        jump(-1)
                        requestAnimationFrame(() => heading.current?.focus())
                      }}
                    >
                      切回全 Z
                    </button>
                  </>
                )}
              </>
            ) : (
              <small>
                {s.n !== sketch.n
                  ? '切换到 ' + sketch.n + ' 轨即可对照目标。'
                  : open
                    ? '补齐连线后对照目标。'
                    : '回到末拍后对照目标。'}
              </small>
            )}
            {s.n !== sketch.n && (
              <button
                className="s-link"
                onClick={() => {
                  r.cancel()
                  r.edit(blank(sketch.n))
                  jump(-1)
                  notify('已新建 ' + sketch.n + ' 轨空谱。点格子放门，或用「接着搭」试一步。')
                  requestAnimationFrame(() => nextStep.current?.focus())
                }}
              >
                新建 {sketch.n} 轨空谱
              </button>
            )}
          </div>
          <button
            className="s-link"
            onClick={() => {
              r.update({ objective: null })
              requestAnimationFrame(() => heading.current?.focus())
            }}
          >
            移除目标
          </button>
        </div>
      )}
      {open && <p className="output-warn">未连接的门暂时跳过，接好后才能采样。</p>}
      {!final && (
        <div className="s-between wrap">
          <small>当前拍末按 {axisName(s)} 读出的预期。运行会使用完整线路。</small>
          <button className="s-link" onClick={() => jump(-1)}>
            回到末拍
          </button>
        </div>
      )}
      {view === 'plot' ? (
        <>
          <div className="wave-legend">
            <div className="s-legend">
              <span>
                <i />
                理想概率
              </span>
              {draftProbs && (
                <span>
                  <i className="draft-swatch" />
                  草稿预期
                </span>
              )}
              {target && (
                <span>
                  <i className="goal-dash" />
                  {targetName}
                </span>
              )}
              {raw && (
                <span>
                  <i className="aqua" />
                  {source} · {raw.shots} 次
                </span>
              )}
            </div>
            <div className="s-inline wrap">
              {visible.length > 8 ? (
                <button className="s-link" onClick={() => expand(true)}>
                  显示前 8 项 · 查看全部
                </button>
              ) : (
                <small>右端为 Q0</small>
              )}
            </div>
          </div>
          <div className="wave-chart" data-columns={top.length} data-wide={s.n >= 4 && top.length > 4}>
            <div className="wave-chart-grid">
              {[0, 0.5, 1].map((x) => (
                <span key={x} style={{ bottom: 100 * x + '%' }}>
                  <b>{pct(scale * x, scale < 0.5 ? 1 : 0)}</b>
                </span>
              ))}
            </div>
            {top.map((row) => {
              const count = observations?.[row.i] ?? 0,
                frequency = raw ? count / raw.shots : 0
              const draftP = draftProbs?.[row.i]?.p ?? 0
              const idealRatio = scale > 0 ? Math.min(1, row.p / scale) : 0
              const freqRatio = scale > 0 ? Math.min(1, frequency / scale) : 0
              const draftRatio = scale > 0 ? Math.min(1, draftP / scale) : 0
              const topRatio = Math.max(idealRatio, raw ? freqRatio : 0, draftProbs ? draftRatio : 0)
              return (
                <div
                  key={row.i}
                  className="wave-col"
                  style={
                    {
                      '--prob': pct(idealRatio, 5),
                      '--freq': pct(freqRatio, 5),
                      '--goal': pct((target?.[row.i] ?? 0) / scale, 5),
                      '--top-ratio': topRatio,
                    } as CSSProperties
                  }
                >
                  <div
                    className="wave-stems"
                    title={
                      row.name +
                      ' · 理想 ' +
                      percentText(row.p, 4) +
                      (draftProbs ? ' · 草稿 ' + percentText(draftP, 4) : '') +
                      (raw ? ' · ' + count + ' 次' : '')
                    }
                  >
                    <i
                      style={{ '--bar-ratio': idealRatio } as CSSProperties}
                      className={row.p > 1e-8 ? '' : 'zero'}
                    />
                    {draftProbs && (
                      <i
                        style={{ '--bar-ratio': draftRatio } as CSSProperties}
                        className={'draft-bar' + (draftP > 1e-8 ? '' : ' zero')}
                      />
                    )}
                    {raw && (
                      <i
                        style={{ '--bar-ratio': freqRatio } as CSSProperties}
                        className={'aqua' + (frequency > 0 ? '' : ' zero')}
                      />
                    )}
                    {target && target[row.i] > 1e-9 && (
                      <div
                        role="img"
                        className="goal-line"
                        aria-label={'目标 ' + percentText(target[row.i], 2)}
                        title={'目标 ' + percentText(target[row.i], 2)}
                        style={{ bottom: pct(target[row.i] / scale, 5) }}
                      />
                    )}
                    <span className="wave-cap">
                      <strong className={draftProbs && Math.abs(draftP - row.p) > 0.005 ? 'draft-delta' : undefined}>
                        {(() => {
                          const fmt = (val: number) =>
                            percentText(
                              val,
                              val === 0 ||
                                val === 1 ||
                                (val >= 0.01 &&
                                  val <= 0.99 &&
                                  Math.abs(val * 100 - Math.round(val * 100)) < 1e-6)
                                ? 0
                                : 1,
                            )
                          if (draftProbs && Math.abs(draftP - row.p) > 0.005) {
                            return row.p < 0.005 ? '→' + fmt(draftP) : fmt(row.p) + '→' + fmt(draftP)
                          }
                          return fmt(row.p)
                        })()}
                      </strong>
                    </span>
                  </div>
                  <span>{row.name}</span>
                  {raw && <small>{count} 次</small>}
                </div>
              )
            })}
          </div>
        </>
      ) : view === 'data' ? (
        <>
          {filters}
          {table}
        </>
      ) : (
        <>
          <div className="state-phases">
            {top.map((row) => (
              <div key={row.i}>
                <Phasor p={row.p} angle={phase(row.phase)} />
                <div>
                  <b>{row.name}</b>
                  <small>{row.p > 1e-10 ? phase(row.phase) + '°' : '—'}</small>
                </div>
              </div>
            ))}
          </div>
          <small>
            在 {axisName(s)} 基变换后，用首个非零分量作参考。圆半径表示振幅大小，指针表示相位。
            {visible.length > 8 ? '按理想值、目标与采样频率的最大值选出八项。' : ''}
          </small>
        </>
      )}
      {raw && (
        <div className="s-between wrap wave-distance">
          <small title="总变差距离衡量随机抽样与理论概率的整体偏差，越接近 0 表示实测与理论越吻合">
            总变差距离{' '}
            <b>
              <Num v={description(raw).tv} d={4} />
            </b>{' '}
            · {raw.noise.some(Boolean) ? '相对含噪预测' : '抽样与理想偏差（越小越吻合）'}
          </small>
          <button className="s-link" onClick={() => book(raw.id)}>
            运行记录 <ArrowUpRight size={14} />
          </button>
        </div>
      )}
      <div className="wave-footer-bar">
        {analysisStrip}
        <div className="wave-run">
          <select
            aria-label="本次采样数"
            value={r.data.shots}
            onChange={(e) => r.update({ shots: Number(e.target.value) })}
          >
            {shotsList.map((n) => (
              <option value={n} key={n}>
                {n} 次
              </option>
            ))}
          </select>
          <button className="s-button" onClick={cloud} disabled={otherBusy || !!r.data.pending}>
            <Cloud size={15} />
            {otherBusy ? '双比特任务进行中' : r.data.pending ? r.stage || '任务回读' : '天衍云运行'}
          </button>
          <button
            className="s-primary"
            disabled={open}
            onClick={() => {
              r.local()
              jump(-1)
              set('plot')
            }}
          >
            <Play fill="currentColor" size={13} />
            本地运行
          </button>
        </div>
      </div>
      {all && (
        <Dialog title="量子态与测量结果" wide onClose={() => expand(false)}>
          <div className="s-stack">
            <div className="s-between wrap">
              <b>
                第 {k} / {s.steps} 拍 · {axisName(s)} 测量
              </b>
              {filters}
            </div>
            <p>
              {s.n} 位读数从 {word(0, s.n)} 至 {word(rows.length - 1, s.n)}。最左位为 Q{s.n - 1}
              。下表为在指定读出基下的概率和相位。
              {raw ? '计数来自' + source + '，每格给出独立二项假设下的逐项 Wilson 区间。' : ''}
            </p>
            {table}
            <h3>测量前的单轨状态</h3>
            <div className="table-zone">
              <table className="s-table">
                <thead>
                  <tr>
                    <th>轨道</th>
                    <th>X</th>
                    <th>Y</th>
                    <th>Z</th>
                    <th>纯度</th>
                  </tr>
                </thead>
                <tbody>
                  {s.axes.map((_, q) => {
                    const vec = localAxis(pre, q)
                    return (
                      <tr key={q}>
                        <th>Q{q}</th>
                        {vec.map((x, i) => (
                          <td key={i}>
                            <Num v={x} />
                          </td>
                        ))}
                        <td>
                          <Num v={(1 + vec.reduce((u, k) => u + k * k, 0)) / 2} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Help>
              这里取的是浏览器内理想纯态的单比特约化态。整体处于纯态时，某一轨纯度小于 1
              表示它与其余轨道之间存在纠缠，不能据此推断真实设备的状态。
            </Help>
          </div>
        </Dialog>
      )}
    </section>
  )
}
