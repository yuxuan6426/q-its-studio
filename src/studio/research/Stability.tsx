import { Download } from 'lucide-react'
import { volume } from '../../lab/evidence.ts'
import { pct } from '../../lab/engine.ts'
import {
  closestStarts,
  duration,
  measures,
  periods,
  repeatRows,
  since,
  stages,
  values,
  stabilityReport,
  stabilityCSV,
} from '../../lab/stability.ts'
import { download, Help, Num, Segments } from '../parts.tsx'
import { Form, Numbers, Sample, useIndex, useChoice, usePlotWidth, type View } from './shared.tsx'
const qtime = (s: string) => s.slice(11, 16)
function Timeline({ k, selected, set }: { k: number; selected: number; set: (n: number) => void }) {
  const { ref, width: w } = usePlotWidth()
  const h = w < 395 ? 234 : 285
  const x0 = w < 395 ? 36 : 44,
    x1 = w - 22,
    y0 = 17,
    y1 = h - 41
  const { points } = values(k)
  const x = (n: number) => x0 + ((x1 - x0) * (n + 0.3)) / (periods.length - 0.4),
    y = (n: number) => y1 - (y1 - y0) * n
  return (
    <div className="r-plot" ref={ref}>
      <svg
        role="img"
        aria-label="按提交批次排列的逐批回读频率和 95% 区间。批次按钮可显示数值。"
        viewBox={`0 0 ${w} ${h}`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((n) => (
          <g key={n}>
            <path d={`M${x0} ${y(n)} H${x1}`} stroke="#d5ddeb" strokeDasharray="4 4" />
            <text x={x0 - 6} y={y(n) + 4} textAnchor="end">
              {pct(n, 0)}
            </text>
          </g>
        ))}
        <path
          d={`M${x0} ${y(measures[k][4])} H${x1}`}
          stroke="#586c8d"
          strokeWidth={1.8}
          strokeDasharray="6 5"
        />
        {points.map((p, i) => {
          const prev = points[i - 1],
            cx = x(i),
            at = i === selected
          return (
            <g key={i} onClick={() => set(i)}>
              <title>
                {since(periods[i].submitted)} · {p ? pct(p.p, 2) : stages[periods[i].method]}
              </title>
              <rect
                x={cx - (x(1) - x(0)) * 0.48}
                y={y0 - 7}
                width={(x(1) - x(0)) * 0.96}
                height={y1 - y0 + 26}
                fill={at ? '#1554b8' : 'transparent'}
                opacity={0.075}
              />
              {p ? (
                <>
                  {prev && (
                    <path
                      d={`M${x(i - 1)} ${y(prev.p)} L${cx} ${y(p.p)}`}
                      fill="none"
                      stroke="#008979"
                      strokeWidth={2}
                    />
                  )}
                  <path
                    d={`M${cx - 5} ${y(p.high)}h10 M${cx} ${y(p.high)}V${y(p.low)}h-5h10`}
                    stroke="#006c63"
                    strokeWidth={1.65}
                    fill="none"
                  />
                  {at && <circle cx={cx} cy={y(p.p)} r={10} fill="#008979" opacity=".17" />}
                  <circle
                    cx={cx}
                    cy={y(p.p)}
                    r={at ? 5 : 4}
                    stroke="white"
                    strokeWidth={1.15}
                    fill="#008979"
                  />
                </>
              ) : (
                <text x={cx} y={y(0.5) - 8} textAnchor="middle">
                  缺
                </text>
              )}
              <text x={cx} y={h - 13} textAnchor="middle">
                {w < 425 ? '#' + (periods[i].index + 1) : qtime(periods[i].submitted)}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
const wall = (s?: string | null) => s?.slice(5, -6).replace('T', ' ') ?? '待核对'
function Schedule({ k, index, set }: { k: number; index: number; set: (i: number) => void }) {
  const start = periods[0].submitted
  const end = periods
    .map((p) => p.received ?? p.finished ?? p.submitted)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0]
  const time = (s: string) =>
    (100 * (Date.parse(s) - Date.parse(start))) / Math.max(1, Date.parse(end) - Date.parse(start))
  const { points } = values(k)
  return (
    <section className="schedule" aria-label="按实际时间对齐">
      <div className="schedule-key">
        <span>■ 提交</span>
        <span>● 开跑</span>
        <span>│ 取回</span>
      </div>
      <div className="timing-line">
        <small>批次</small>
        <small>
          <span>{qtime(start)}</span>
          <span>{qtime(end)}</span>
        </small>
        <small>频率</small>
      </div>
      {periods.map((t, i) => {
        const left = time(t.submitted),
          right = t.started ? time(t.started) : left
        const p = points[i]
        return (
          <button className="timing-line" key={t.index} aria-pressed={i === index} onClick={() => set(i)}>
            <b>#{t.index + 1}</b>
            <span aria-hidden="true" className="timing-rail">
              <i style={{ left: left + '%', width: right - left + '%' }} />
              <i className="submit" style={{ left: left + '%' }} />
              {t.received && <i className="received" style={{ left: time(t.received) + '%' }} />}
              {t.started && <i className="executed" style={{ left: right + '%' }} />}
            </span>
            <span>{p ? pct(p.p, 1) : '—'}</span>
            <span className="sr-only">
              提交 {wall(t.submitted)}，开跑 {wall(t.started)}，取回 {wall(t.received)}
            </span>
          </button>
        )
      })}
      <small>
        横线表示从提交到开跑的等待。圆点靠在同一竖线上，表示开跑时间很接近。点一行可核对原始时刻。
      </small>
    </section>
  )
}
const near = closestStarts(periods)
const firstTime = periods.at(0)?.submitted,
  lastTime = periods.at(-1)?.submitted
export function Stability({ ctx }: { ctx: View }) {
  const [mode, switchMode] = useChoice('clock', 'order', ['order', 'actual'] as const)
  const [k, pick] = useIndex('metric', measures.length, 5)
  const [index, set] = useIndex('period', periods.length, 0)
  const { points, difference, usable } = values(k)
  const setData = periods[index]
  const p = points[index]
  const [, title, what, focus, ideal] = measures[k]
  return (
    <>
      <section className="s-card r-card">
        <div className="surface-title">
          <label className="s-select-line">
            <b>观测线路</b>
            <select value={k} onChange={(e) => pick(+e.target.value)}>
              {measures.map((m, i) => (
                <option value={i} key={m[0]}>
                  {m[1]} · {m[2]}
                </option>
              ))}
            </select>
          </label>
          <Segments
            label="时间轴"
            choices={[
              ['order', '按批次'],
              ['actual', '实际时间'],
            ]}
            value={mode}
            set={switchMode}
          />
        </div>
        <div className="r-columns">
          <div className="r-pane">
            {mode === 'actual' ? (
              <Schedule k={k} index={index} set={set} />
            ) : (
              <>
                <div className="plot-key">
                  <span>
                    <i className="circle" />
                    {what}频率
                  </span>
                  <span>
                    <i className="dotted" />
                    理想 {pct(ideal, 0)}
                  </span>
                  <span>
                    <i className="error-bar" />
                    95% 区间
                  </span>
                </div>
                <Timeline k={k} selected={index} set={set} />
                <div className="period-picks" role="group" aria-label="提交批次">
                  {periods.map((t, i) => (
                    <button
                      key={t.index}
                      onClick={() => set(i)}
                      aria-pressed={i === index}
                      title={since(t.submitted) + ' · ' + stages[t.method]}
                    >
                      #{t.index + 1}
                      <small>{qtime(t.submitted)}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
            <Numbers
              items={[
                [<>有计数的批次</>, usable + ' / ' + periods.length],
                [
                  '最大与最小之差',
                  difference === null ? (
                    '样本不足'
                  ) : (
                    <>
                      <Num v={difference * 100} d={2} /> 个百分点
                    </>
                  ),
                  'teal',
                ],
                ['复测总采样', volume(repeatRows).toLocaleString()],
              ]}
            />
          </div>
          {p ? (
            <Sample
              ctx={ctx}
              x={p.x}
              focus={[...focus]}
              title={'第 ' + (setData.index + 1) + ' 批 · ' + title}
            >
              <div>
                <div className="r-reading">
                  <strong>{pct(p.p, 2)}</strong>
                  <span>{p.n} / 512</span>
                </div>
                <small>
                  95% 区间　{pct(p.low)} 至 {pct(p.high)}
                </small>
              </div>
              <div>
                <small>提交　{wall(setData.submitted)}</small>
                <small>开跑　{wall(setData.started)}</small>
                <small>取回　{wall(p.x.batch.received)}</small>
                <small>
                  {stages[setData.method]}
                  {setData.started
                    ? ' · 提交后约 ' + duration(setData.submitted, setData.started) + ' 开跑'
                    : ''}
                </small>
              </div>
            </Sample>
          ) : (
            <section className="record-box s-stack">
              <h3>
                第 {setData.index + 1} 批 · {stages[setData.method]}
              </h3>
              <p>
                北京时间 {since(setData.submitted)}{' '}
                已发起。归档时未取得可核对的计数。该批留空，不计入最大值与最小值。
              </p>
            </section>
          )}
        </div>
        <Help>
          {mode === 'actual'
            ? '各行共用同一时间轴，按北京时间排列。执行时间远短于总时段，几个标记可能重叠。取回时刻还受到回读方式和核对速度影响。'
            : '横轴按提交顺序等距排列。折线只连接连续有数据的批次。切到「实际时间」查看设备排队对间隔的影响。'}
        </Help>
        {near && near.gap < 600000 && (
          <Help alert>
            第 {near.first.index + 1}、{near.second.index + 1} 批提交相隔{' '}
            {duration(near.first.submitted, near.second.submitted)}，实际只相隔{' '}
            {(near.gap / 1000).toFixed(3)} 秒开跑。它们反映的是相近时刻的读数。
          </Help>
        )}
        <Form title="复测方案与统计口径">
          <p>
            2026 年 12 月 23 日晚预先确定 7 批，目标间隔 80 分钟，每批 8 项、每项 512 次。固定 Q20 与
            Q26，禁用读出矫正。这里只列已提交的批次，记录时间为北京时间。
          </p>
          <p>
            八项对应七种不同的 QCIS。制备 00 和单比特 0°
            的指令相同，同一批中分别运行、分别计数，前者统计读到 00 的次数，后者只看 Q20 是否为
            0。配对任务以同一批的执行区间标记。
          </p>
          <p>
            每个点单独计算双侧 95% Wilson
            区间，假设同一批次内的采样独立同分布。区间没有校正多重比较，最大最小差只用来描述范围。不要用图中折线推断设备漂移的原因。
          </p>
          <div className="table-zone">
            <table className="s-table">
              <thead>
                <tr>
                  <th>批次</th>
                  <th>提交时间</th>
                  <th>实际开始</th>
                  <th>实际结束</th>
                  <th>取回时间</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody>
                {periods.map((t) => (
                  <tr key={t.index}>
                    <th>#{t.index + 1}</th>
                    <td>{t.submitted.slice(5, 19).replace('T', ' ')}</td>
                    <td>{t.started?.slice(11, -6) ?? '—'}</td>
                    <td>{t.finished?.slice(11, -6) ?? '—'}</td>
                    <td>{wall(t.received)}</td>
                    <td>{stages[t.method]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {firstTime && lastTime && periods.length > 1 && (
            <small>
              首末提交相隔 {duration(firstTime, lastTime)}。执行起止来自平台的任务详情，取回时间为 SDK
              收到结果或最后一份逐次测量表下载完成的时间。
            </small>
          )}
        </Form>
      </section>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>同一时段，八项观测</h2>
          <div className="s-inline wrap">
            <button
              className="s-button"
              onClick={() =>
                download(
                  'qits-stability.json',
                  JSON.stringify(stabilityReport(), null, 2),
                  'application/json',
                )
              }
            >
              <Download size={15} />
              复测 JSON
            </button>
            <button
              className="s-button"
              disabled={repeatRows.length === 0}
              onClick={() => download('qits-stability.csv', stabilityCSV(), 'text/csv')}
            >
              <Download size={15} />
              复测 CSV
            </button>
          </div>
        </div>
        <small>
          点击任一频率查看该批计数与 QCIS。首两行看目标读数，中间两行看右位读零，后四行看同值。
        </small>
        <div className="table-zone">
          <table className="s-table stability-table">
            <thead>
              <tr>
                <th>线路</th>
                {periods.map((t) => (
                  <th key={t.index}>#{t.index + 1}</th>
                ))}
                <th>理想</th>
              </tr>
            </thead>
            <tbody>
              {measures.map(([key, name, , , expected], j) => (
                <tr key={key} className={j === k ? 'r-selected' : ''}>
                  <th>
                    <button className="r-cell-link" onClick={() => pick(j)}>
                      {name}
                    </button>
                  </th>
                  {values(j).points.map((u, n) => (
                    <td key={n}>
                      {u ? (
                        <button
                          className="r-cell-link"
                          onClick={() => {
                            set(n)
                            pick(j)
                            ctx.show(u.x)
                          }}
                          aria-label={pct(u.p, 1) + '，' + name + ' 第 ' + (periods[n].index + 1) + ' 批'}
                          aria-description={pct(u.p, 3)}
                        >
                          {pct(u.p, 1)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  ))}
                  <td>{pct(expected, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
