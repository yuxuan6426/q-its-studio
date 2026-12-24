import { useEffect, useState, type PointerEvent } from 'react'
import { Pause, Play, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { fringe, fullLine, getBatch, sim, condition } from '../../lab/evidence.ts'
import { pct } from '../../lab/engine.ts'
import { Num, Segments, Tag, Help } from '../parts.tsx'
import { Form, Numbers, Sample, useChoice, useIndex, usePlotWidth, type View } from './shared.tsx'

const deg = Math.PI / 180
type Scan = ReturnType<typeof fringe>
const real = '#008276',
  reference = '#1554b8',
  test = '#b76014',
  ideal = '#62758e'
function ScanChart({
  a,
  b,
  index,
  onSelect,
  custom,
  showFit,
  interval,
  visible,
}: {
  a: Scan
  b: Scan
  index: number
  onSelect: (i: number) => void
  custom: ((phi: number) => number) | null
  showFit: boolean
  interval: boolean
  visible: boolean
}) {
  const { ref, width: w } = usePlotWidth()
  const h = Math.max(216, Math.min(332, Math.round(w * 0.448)))
  const x0 = w < 360 ? 30 : 38,
    x1 = w - 20,
    y0 = 15,
    y1 = h - 35
  const x = (v: number) => x0 + (v * (x1 - x0)) / 360,
    y = (v: number) => y1 - ((v + 1) / 2) * (y1 - y0)
  const path = (f: (phi: number) => number) =>
    Array.from({ length: 121 }, (_, i) => x(i * 3).toFixed(2) + ',' + y(f(i * 3)).toFixed(2)).join(' ')
  function select(e: PointerEvent<SVGSVGElement>) {
    const el = e.currentTarget
    const dx = ((e.clientX - el.getBoundingClientRect().left) * w) / el.getBoundingClientRect().width
    onSelect(Math.round(((dx - x0) * 12) / (x1 - x0)))
  }
  const pos = x(index * 30)
  return (
    <div ref={ref} className="r-plot">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="相位扫描曲线，横轴为度数，纵轴从负一到一。用下方滑块读各点数值。"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          select(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) select(e)
        }}
      >
        {[-1, -0.5, 0, 0.5, 1].map((n) => (
          <g key={n}>
            <path
              d={`M${x0} ${y(n)} H${x1}`}
              stroke={n ? '#e1e7f2' : '#bfc9dd'}
              strokeDasharray={n ? '4 4' : ''}
            />
            <text x={x0 - 9} y={y(n) + 4} textAnchor="end">
              {n}
            </text>
          </g>
        ))}
        {a.points.map(({ x: t }, i) => (
          <g key={i}>
            <path d={`M${x(t)} ${y1} v5`} stroke="#cbd2e2" />
            {(w > 585 || i % (w > 340 ? 2 : 3) === 0) && (
              <text x={x(t)} y={h - 10} textAnchor="middle">
                {t}°
              </text>
            )}
          </g>
        ))}
        <path d={`M${pos} ${y0 - 4} V${y1 + 3}`} stroke="#828ca6" strokeDasharray="4 3" />
        <polyline
          points={path((t) => Math.cos(t * deg))}
          fill="none"
          stroke={ideal}
          strokeWidth="1.8"
          strokeDasharray="6 5"
        />
        {showFit && <polyline points={path(a.fit)} fill="none" stroke={real} strokeWidth="2.5" />}
        {custom && (
          <polyline
            points={path(custom)}
            fill="none"
            stroke={test}
            strokeWidth="2.1"
            strokeDasharray="7 3"
          />
        )}
        {[b, a].map(({ points }, j) => {
          if (!j && !visible) return null
          const color = j ? real : reference
          return (
            <g key={j}>
              {points.map((p, i) => {
                const cx = x(p.x),
                  cy = y(p.y),
                  at = index === i
                return (
                  <g key={i}>
                    <title>
                      {(j ? '176 真机' : '全振幅仿真') +
                        ' ' +
                        p.x +
                        '° · ' +
                        p.y.toFixed(4) +
                        ' [' +
                        p.low.toFixed(3) +
                        ', ' +
                        p.high.toFixed(3) +
                        ']'}
                    </title>
                    {interval && (
                      <path
                        d={`M${cx - 3} ${y(p.low)} h6 m-3 0 V${y(p.high)} h-3 h6`}
                        stroke={color}
                        strokeWidth="1.4"
                        fill="none"
                      />
                    )}
                    {at && <circle cx={cx} cy={cy} r={10} fill={color} fillOpacity=".15" />}
                    {j ? (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={at ? 5.8 : 4.1}
                        fill={color}
                        stroke="white"
                        strokeWidth="1.25"
                      />
                    ) : (
                      <rect
                        x={cx - 3.4}
                        y={cy - 3.4}
                        width={6.8}
                        height={6.8}
                        stroke={color}
                        fill="#fff"
                        strokeWidth={at ? 2.4 : 1.8}
                      />
                    )}
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
function fitInfo(a: Scan) {
  return [
    ['真机拟合振幅', <Num v={a.amplitude} d={4} />, 'teal'],
    [
      '峰位',
      <>
        <Num v={a.peak} d={1} />°
      </>,
    ],
    ['中心值', <Num v={a.center} />],
    ['残差 RMS', <Num v={a.rms} />],
  ] satisfies Parameters<typeof Numbers>[0]['items']
}
export function Interference({ ctx }: { ctx: View }) {
  const [stage, choose] = useChoice('type', 'fringe', ['fringe', 'ramsey'] as const)
  const double = stage === 'fringe'
  const [index, pos] = useIndex('at', 13, 5)
  const [showSim, setSim] = useState(true),
    [showErr, setErr] = useState(true)
  const [editing, customize] = useState(false),
    [fit, fitOn] = useState(true)
  const [amp, amplitude] = useState(80),
    [angle, peak] = useState(0),
    [mean, center] = useState(0)
  const [playing, play] = useState(false)
  const [source, switchTo] = useChoice('set', fullLine, [fullLine, sim])
  const hardware = getBatch(fullLine, stage),
    cloud = getBatch(sim, stage)
  const a = fringe(hardware),
    b = fringe(cloud)
  const item = source === fullLine ? a.points[index] : b.points[index]
  const record = condition(source === fullLine ? hardware : cloud, item.row)
  const expected = Math.cos(item.x * deg)
  const manual = (v: number) => mean / 100 + (amp / 100) * Math.cos((v - angle) * deg)
  const cost = Math.sqrt(a.points.slice(0, 12).reduce((n, p) => n + (p.y - manual(p.x)) ** 2, 0) / 12)
  const select = (i: number) => {
    play(false)
    pos(i)
  }
  useEffect(() => {
    if (!playing) return
    if (index === 12) {
      play(false)
      return
    }
    const t = setTimeout(() => pos(index + 1), 780)
    return () => clearTimeout(t)
  }, [playing, index, pos])
  return (
    <>
      <section className="s-card r-card scan">
        <div className="surface-title">
          <Segments
            value={stage}
            label="扫描线路"
            set={(v) => {
              choose(v)
              customize(false)
            }}
            choices={[
              ['fringe', '双比特 · XX'],
              ['ramsey', '单比特 · Ramsey'],
            ]}
          />
          <button
            className="s-link"
            aria-expanded={editing}
            onClick={() => {
              customize(!editing)
              fitOn(editing)
            }}
          >
            <SlidersHorizontal size={15} />
            {editing ? '退出手动拟合' : '自己拟合曲线'}
          </button>
        </div>
        <div className="r-columns">
          <div className="r-pane">
            <div className="scan-head">
              <b>{double ? '关联量 Eₓₓ' : '2P(右位 = 0) − 1'}</b>
              <Tag kind="gray">φ = {item.x}°</Tag>
            </div>
            <div className="plot-key">
              <span>
                <i className="circle" />
                天衍 176
              </span>
              <button aria-pressed={showSim} onClick={() => setSim(!showSim)}>
                <i className="rect" />
                全振幅
              </button>
              <span>
                <i className="dotted" />
                理想
              </span>
              <button aria-pressed={fit} onClick={() => fitOn(!fit)}>
                <i className="line" />
                真机拟合
              </button>
              <button aria-pressed={showErr} onClick={() => setErr(!showErr)}>
                <i className="error-bar" />
                95% 区间
              </button>
              {editing && (
                <span>
                  <i className="tune" />
                  试拟合
                </span>
              )}
            </div>
            <ScanChart
              a={a}
              b={b}
              index={index}
              onSelect={select}
              custom={editing ? manual : null}
              showFit={fit}
              interval={showErr}
              visible={showSim}
            />
            <div className="scan-control">
              <button
                className="s-button"
                aria-label={playing ? '暂停扫描' : '播放扫描'}
                onClick={() => {
                  if (index === 12) pos(0)
                  play(!playing)
                }}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <input
                type="range"
                aria-label="选择扫描角度"
                min={0}
                max={360}
                step={30}
                value={item.x}
                onChange={(e) => select(+e.target.value / 30)}
              />
              <b>{item.x}°</b>
            </div>
            {editing ? (
              <div className="fit-edit">
                <div className="s-between wrap">
                  <b>c + A cos(φ − δ)</b>
                  <span>
                    残差 RMS{' '}
                    <strong>
                      <Num v={cost} d={4} />
                    </strong>
                  </span>
                  <button
                    className="s-link"
                    onClick={() => {
                      amplitude(80)
                      peak(0)
                      center(0)
                    }}
                  >
                    <RotateCcw size={13} />
                    重置
                  </button>
                </div>
                <label>
                  振幅 A
                  <input
                    type="range"
                    min={0}
                    max={100 - Math.abs(mean)}
                    value={amp}
                    onChange={(e) => amplitude(+e.target.value)}
                  />
                  <b>
                    <Num v={amp / 100} d={2} />
                  </b>
                </label>
                <label>
                  峰位 δ
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={angle}
                    onChange={(e) => peak(+e.target.value)}
                  />
                  <b>{angle}°</b>
                </label>
                <label>
                  中心 c
                  <input
                    type="range"
                    min={-(100 - amp)}
                    max={100 - amp}
                    value={mean}
                    onChange={(e) => center(+e.target.value)}
                  />
                  <b>
                    <Num v={mean / 100} d={2} />
                  </b>
                </label>
                <small>
                  先调峰位，再调振幅。试拟合遵守 |c| + A ≤ 1。点亮「真机拟合」，对照无约束最小二乘结果。
                </small>
              </div>
            ) : (
              <Numbers items={fitInfo(a)} />
            )}
          </div>
          <Sample
            ctx={ctx}
            focus={double ? [0, 3] : [0, 2]}
            x={record}
            title={item.x + '° · ' + (double ? 'XX 同值' : '右位为 0')}
          >
            <Segments
              label="当前点的数据来源"
              choices={[
                [fullLine, '真机'],
                [sim, '仿真'],
              ]}
              value={source}
              set={switchTo}
            />
            <div>
              <div className="r-reading">
                <strong>
                  <Num v={item.y} d={4} />
                </strong>
                <span>
                  理想 <Num v={expected} />
                </span>
              </div>
              <small>
                95% 区间　[
                <Num v={item.low} />, <Num v={item.high} />]
              </small>
              <small>
                {double ? '同值率' : '右位为 0 的频率'}　{pct((1 + item.y) / 2, 2)}
              </small>
            </div>
          </Sample>
        </div>
      </section>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>同一设备，两种干涉</h2>
          <Tag kind="gray">每个角度 512 次</Tag>
        </div>
        <div className="table-zone">
          <table className="s-table">
            <thead>
              <tr>
                <th>扫描</th>
                <th>真机振幅</th>
                <th>仿真振幅</th>
                <th>真机峰位</th>
                <th>首尾差</th>
              </tr>
            </thead>
            <tbody>
              {(['fringe', 'ramsey'] as const).map((name) => {
                const v = fringe(getBatch(fullLine, name))
                return (
                  <tr key={name}>
                    <th>
                      <button className="r-cell-link" onClick={() => choose(name)}>
                        {name === 'fringe' ? '双比特' : '单比特'}
                      </button>
                    </th>
                    <td>
                      <Num v={v.amplitude} d={4} />
                    </td>
                    <td>
                      <Num v={fringe(getBatch(sim, name)).amplitude} d={4} />
                    </td>
                    <td>
                      <Num v={v.peak} d={1} />°
                    </td>
                    <td>
                      <Num v={v.repeat} d={4} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p>
          两条理想曲线都是 cos
          φ。真机的单比特振荡接近预言，双比特振荡更浅，峰位也发生了移动。两条线路同时改变了门序、耦合和读出方式，这次比较还无法分离各自的影响。
        </p>
        <Form title="怎样从原始计数得到曲线？" info="拟合、区间与重复点">
          <p>
            右位在天衍 176 上对应 Q20，在全振幅仿真中对应 Q0。双比特测 XX，用 (n₀₀ + n₁₁ − n₀₁ − n₁₀) /
            N。单比特在两次相反的 Y 旋转中间加入 RZ(φ)，用 2(n₀₀ + n₁₀) / N −
            1。双比特线路将相位补偿折入最后的 RZ，180° 时省去该门。
          </p>
          <p>
            首个点为 0°，每次前进 30°。取前 12 点拟合 y = c + a cos φ + b sin φ，振幅为 √(a² + b²)，峰位为
            atan2(b,a)。残差 RMS 为这 12 个偏差平方的平均数开方。把 360° 单独留出，首尾差为 y(360°) −
            y(0°)。
          </p>
          <Help>
            误差棒是假定独立采样的逐点 95% Wilson 二项区间，经 y = 2p − 1
            变换。它不覆盖系统误差，也没有针对同时观察多个角度做校正。
          </Help>
        </Form>
        <Form title="展开全部 13 个角度" info="点击读数查看 QCIS">
          <div className="table-zone">
            <table className="s-table">
              <thead>
                <tr>
                  <th>相位</th>
                  <th>理想</th>
                  <th>真机</th>
                  <th>最小二乘</th>
                  <th>仿真</th>
                </tr>
              </thead>
              <tbody>
                {a.points.map((p, i) => (
                  <tr key={p.x}>
                    <th>
                      <button className="r-cell-link" onClick={() => select(i)}>
                        {p.x}°
                      </button>
                    </th>
                    <td>
                      <Num v={Math.cos(p.x * deg)} />
                    </td>
                    <td>
                      <button
                        className="r-cell-link"
                        onClick={() => ctx.show(condition(hardware, p.row))}
                      >
                        <Num v={p.y} />
                      </button>
                    </td>
                    <td>
                      <Num v={a.fit(p.x)} />
                    </td>
                    <td>
                      <button
                        className="r-cell-link"
                        onClick={() => ctx.show(condition(cloud, b.points[i].row))}
                      >
                        <Num v={b.points[i].y} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Form>
      </section>
    </>
  )
}
