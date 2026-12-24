import { useState, type PointerEvent } from 'react'
import { ArrowRight, RotateCcw } from 'lucide-react'
import { bell } from '../../lab/engine.ts'
import { chsh, condition, fullLine, getBatch, sim } from '../../lab/evidence.ts'
import { chshSetup, angleSettings } from '../../lab/observables.ts'
import { Help, Num, Tag } from '../parts.tsx'
import { Form, Hardware, Numbers, Sample, useChoice, useIndex, type View } from './shared.tsx'

const colors = ['#1554b8', '#0369a1', '#0b756b', '#0d8a80']
const names = ['A', 'A′', 'B', 'B′']
const symbols = ['AB', 'AB′', 'A′B', 'A′B′']
const rad = Math.PI / 180
function Dial({
  values,
  index,
  setIndex,
  tune,
}: {
  values: number[]
  index: number
  setIndex: (i: number) => void
  tune: (i: number, v: number) => void
}) {
  function move(e: PointerEvent<SVGSVGElement>) {
    const { width, height, left, top } = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - left - width / 2,
      dy = e.clientY - top - height / 2
    if (Math.hypot(dx, dy) > width * 0.07) tune(index, Math.round(Math.atan2(dx, -dy) / rad))
  }
  const cx = (v: number, r: number) => r * Math.sin(v * rad),
    cy = (v: number, r: number) => -r * Math.cos(v * rad)
  return (
    <div className="angle-dial">
      <svg
        viewBox="-130 -130 260 260"
        role="img"
        aria-label={'测量方向从正 Z 轴向正 X 轴量取，当前调整 ' + names[index] + '。也可用旁边的滑块。'}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          move(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
        }}
      >
        <circle r="99" fill="#f6f8ff" stroke="#d5dbed" />
        {[-1, 1].map((sign) => (
          <path key={sign} d={`M0 ${sign * 108} V0 H${sign * 108}`} stroke="#adbad3" fill="none" />
        ))}
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            d={`M${cx(i * 15, 99)} ${cy(i * 15, 99)} L${cx(i * 15, i % 3 ? 95 : 91)} ${cy(i * 15, i % 3 ? 95 : 91)}`}
            stroke="#8d9fc2"
          />
        ))}
        <g fontSize={13} fill="#4b6081" textAnchor="middle">
          <text y="-114">Z</text>
          <text x="117" y="5">
            X
          </text>
          <text y="122">−Z</text>
          <text x="-117" y="5">
            −X
          </text>
        </g>
        {values
          .map((v, i) => ({ v, i }))
          .sort((a, b) => Number(a.i === index) - Number(b.i === index))
          .map(({ v, i }) => (
            <g key={i}>
              <path
                d={`M0 0 L${cx(v, 99)} ${cy(v, 99)}`}
                stroke={colors[i]}
                strokeWidth={i === index ? 4 : 2.8}
                strokeDasharray={i % 2 ? '6 3' : ''}
              />
              <circle
                cx={cx(v, 99)}
                cy={cy(v, 99)}
                r={i === index ? 7 : 4.6}
                fill={colors[i]}
                stroke="white"
                strokeWidth="1.5"
              />
            </g>
          ))}
        <circle r={4} fill="#142144" />
      </svg>
      <small>
        点圆盘调整 {names[index]} · {values[index]}°
      </small>
      <div className="axis-switch">
        {names.map((n, i) => (
          <button
            key={i}
            style={{ color: colors[i] }}
            onClick={() => setIndex(i)}
            aria-pressed={i === index}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  )
}
export function Angles({ ctx }: { ctx: View }) {
  const [id, pick] = useChoice('set', fullLine, [fullLine, sim])
  const [which, select] = useIndex('angle', 4)
  const [values, set] = useState<number[]>([...chshSetup]),
    [index, setIndex] = useState(0)
  const tune = (i: number, v: number) => set((old) => old.map((q, j) => (i === j ? v : q)))
  const { pairs, es, sum } = angleSettings(values)
  const fixed = angleSettings(chshSetup)
  const isDefault = values.every((v, i) => v === chshSetup[i])
  const box = getBatch(id, 'angles')
  const observed = chsh(box)
  const record = condition(box, box.entries[which])
  const same = record.row.counts[0] + record.row.counts[3]
  const [a, b] = fixed.pairs[which]
  return (
    <>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>旋转四个测量方向</h2>
          <button
            className="s-link"
            onClick={() => {
              set([...chshSetup])
              setIndex(0)
            }}
          >
            <RotateCcw size={15} />
            恢复标准角度
          </button>
        </div>
        <div className="angle-layout">
          <Dial values={values} index={index} setIndex={setIndex} tune={tune} />
          <div className="r-pane">
            <div className="s-between wrap">
              <b>理想 Φ⁺</b>
              <Tag kind="gray">从 Z 转向 X</Tag>
            </div>
            {values.map((v, i) => (
              <label
                className={'r-slider angle-slider' + (index === i ? ' active' : '')}
                style={{ color: colors[i] }}
                key={i}
              >
                <b>{names[i]}</b>
                <input
                  aria-label={names[i] + ' 测量角度'}
                  type="range"
                  min={-180}
                  max={180}
                  value={v}
                  onChange={(e) => tune(i, +e.target.value)}
                  onFocus={() => setIndex(i)}
                />
                <b>{v}°</b>
              </label>
            ))}
            <div className="s-inline wrap">
              <button className="s-button" onClick={() => set([0, 0, 0, 0])}>
                四轴重合
              </button>
              <button className="s-button" onClick={() => set([-135, 135, 0, 90])}>
                检查负号
              </button>
            </div>
          </div>
          <div className="record-box s-stack">
            <div>
              <small>理论 S 值</small>
              <div className="r-reading" aria-live="polite">
                <strong>
                  <Num v={sum} d={4} />
                </strong>
              </div>
              <small>{Math.abs(sum) > 2 + 1e-8 ? '越过局域上界 2' : '在局域范围内'} · 量子上界 2√2</small>
            </div>
            <div className="angle-terms">
              {es.map((e, i) => (
                <button
                  key={i}
                  title={'在工坊载入 ' + pairs[i][0] + '°, ' + pairs[i][1] + '°'}
                  onClick={() => ctx.s.load(bell(0, pairs[i]))}
                >
                  <span>
                    {i === 3 ? '−' : '+'} {symbols[i]}
                  </span>
                  <b>
                    <Num v={e} d={4} />
                  </b>
                  <ArrowRight size={14} />
                </button>
              ))}
            </div>
            <p>点一项，带着当前方向到工坊试跑。前三项相加，减去末项。</p>
          </div>
        </div>
        <Form title="2 与 2√2 各是什么意思？" info="局域模型与理想量子预言">
          <p>
            若 A、A′、B、B′ 都有预设的 ±1 值，A(B+B′) + A′(B−B′) 只会取
            ±2。在测量设置与隐变量独立等前提下，局域隐变量模型给出 |S| ≤ 2。
          </p>
          <p>
            方向 θ 对应 Z cos θ + X sin θ。在 Φ⁺ 和 XZ 平面上，关联为 cos(a−b)。左、右两侧分别选择 A 或
            A′、B 或 B′。调到 45°、−45°、0°、90° 时达到量子期望上界
            2√2。这里对每组方向用线路的理想概率复算。
          </p>
        </Form>
      </section>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>固定角度的回读</h2>
          <Hardware value={id} set={pick} />
        </div>
        <div className="r-columns">
          <div className="r-pane">
            <p>
              {isDefault ? '四组方向与上方圆盘一致。' : '圆盘已改变。下面保留提交时的四组固定角度。'}{' '}
              读数相同记为 +1，不同记为 −1。
            </p>
            <div className="table-zone">
              <table className="s-table">
                <thead>
                  <tr>
                    <th>符号</th>
                    <th>左 / 右</th>
                    <th>理想 E</th>
                    <th>实测 E</th>
                  </tr>
                </thead>
                <tbody>
                  {fixed.pairs.map(([x, y], i) => (
                    <tr className={which === i ? 'r-selected' : ''} key={i}>
                      <th>
                        <button
                          className="r-cell-link"
                          aria-pressed={i === which}
                          onClick={() => select(i)}
                        >
                          {i === 3 ? '−' : '+'} {symbols[i]}
                        </button>
                      </th>
                      <td>
                        {x}° / {y}°
                      </td>
                      <td>
                        <Num v={fixed.es[i]} d={4} />
                      </td>
                      <td>
                        <Num v={observed.values[i]} d={4} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Numbers
              items={[
                [<>实测 S</>, <Num v={observed.S} d={4} />, 'teal'],
                ['理想 S', <Num v={fixed.sum} d={4} />],
                [
                  '95% 误差界',
                  <>
                    ± <Num v={observed.margin} d={4} />
                  </>,
                ],
              ]}
            />
            <Help>
              {id === sim
                ? '全振幅的样本估计略高于 2√2。差额落在采样误差范围内。仿真可核对程序，不能用来完成物理上的贝尔检验。'
                : '这批真机结果没有显示违反局域上界。这里没有空间分隔或无漏洞检验的设计，也无法仅凭这个结果判断量子态可分。'}
            </Help>
          </div>
          <Sample
            x={record}
            ctx={ctx}
            title={symbols[which] + ' · ' + a + '° / ' + b + '°'}
            focus={[0, 3]}
          >
            <div>
              <div className="r-reading">
                <strong>
                  <Num v={observed.values[which]} d={4} />
                </strong>
                <span>关联 E</span>
              </div>
              <small>
                2 × {same} / {box.shots} − 1
              </small>
            </div>
            <p>
              {which === 3 ? '保留关联量本身的符号，求和时再减去它。' : '选中表格的符号，逐项检查计数。'}
            </p>
          </Sample>
        </div>
        <Form title="如果采样再多一点呢？" info="保守误差界">
          <p>
            每组内假设独立同分布。给四组各分配 0.05 / 4 的双侧误差概率，将 Hoeffding 误差界 √(2 ln 160 /
            N) 相加。若采样数都增加四倍，误差界减半，系统偏差依旧可能存在。
          </p>
          <small>
            两条仿真线路恰好返回了相同四格。这里没有据此假设组间独立，也没有把一条记录扩充成多条。
          </small>
        </Form>
      </section>
    </>
  )
}
