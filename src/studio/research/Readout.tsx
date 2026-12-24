import { useState } from 'react'
import { ArrowRight, ChevronDown, Network, RotateCcw } from 'lucide-react'
import { labels, normalize, pct, wireOrder, wilson, type Pair } from '../../lab/engine.ts'
import {
  condition,
  controls,
  data,
  findBatch,
  fullLine,
  line,
  pairId,
  pairName,
  screening,
  station,
  status,
  type Batch,
} from '../../lab/evidence.ts'
import { Tag, Help, Segments } from '../parts.tsx'
import {
  Form,
  Matrix,
  Numbers,
  PickRow,
  Sample,
  useChoice,
  useIndex,
  usePlotWidth,
  type View,
} from './shared.tsx'
const pairs = station.edges as Pair[]
const short = ([a, b]: Pair) => 'Q' + a + ' / ' + b
const tested = new Map(controls.map((b) => [line(b), b]))
const t = (v: string) => v.slice(0, 19).replace('T', ' ')
const col = (b: Batch) =>
  status(b) === '已完成对照' ? 'teal' : status(b) === '关联运行失败' ? 'gray' : 'amber'
const coords = (q: number, vertical = false) => {
  const i = Math.floor(q / 6),
    j = (q % 6) + ((i + 1) % 2) / 2
  return vertical ? [22 + j * 50, 22 + 42 * i] : [22 + 52 * i, 22 + 48 * j]
}
function Device({ pair, choose }: { pair: Pair; choose: (pair: Pair) => void }) {
  const { ref, width } = usePlotWidth()
  const vertical = width < 414
  const [display, setDisplay] = useState<'active' | 'gate' | 'read0'>('active')
  const [lead, first] = useState<number | null>(null)
  const selected = pairId(pair)
  const edgesFor = (q: number) => pairs.filter((e) => e.includes(q))
  function pick(q: number) {
    const both = lead === null ? undefined : edgesFor(q).find((v) => v.includes(lead) && lead !== q)
    if (both) {
      choose(both)
      first(null)
    } else first(lead === q ? null : q)
  }
  return (
    <div className="r-pane">
      <Segments
        label="拓扑着色"
        choices={[
          ['active', '筛查进度'],
          ['gate', '单门误差'],
          ['read0', '读 0 表现'],
        ]}
        value={display}
        set={setDisplay}
      />
      <div className="chip-map" ref={ref}>
        <svg
          viewBox={vertical ? '0 0 319 464' : '0 0 564 308'}
          aria-label="天衍 176 的可用位拓扑示意。粗线表示实测，环表示选中。下方选择框可操作所有边。"
          role="img"
        >
          {[...pairs]
            .sort(
              (a, b) =>
                Number(tested.has(pairId(a))) - Number(tested.has(pairId(b))) ||
                Number(pairId(a) === selected) - Number(pairId(b) === selected),
            )
            .map((p) => {
              const [u, v] = p,
                [x, y] = coords(u, vertical),
                [ex, ey] = coords(v, vertical)
              const b = tested.get(pairId(p)),
                active = selected === pairId(p),
                adj = lead !== null && p.includes(lead)
              const mark = b ? col(b) : ''
              const stroke = active
                ? '#1554b8'
                : adj
                  ? '#60a5fa'
                  : display === 'active' && b
                    ? mark === 'teal'
                      ? '#0b756b'
                      : mark === 'amber'
                        ? '#b45309'
                        : '#536d8c'
                    : '#cbd5e1'
              return (
                <g
                  key={p.join()}
                  onClick={() => {
                    choose(p)
                    first(null)
                  }}
                  className="chip-edge"
                >
                  <title>
                    {pairName(p)} · {b ? status(b) : '未实测'}
                  </title>
                  <line
                    x1={x}
                    y1={y}
                    x2={ex}
                    y2={ey}
                    stroke={stroke}
                    strokeWidth={active ? 8 : adj ? 6 : b && display === 'active' ? 5 : 2.5}
                    strokeDasharray={mark === 'gray' && !active ? '4 2' : ''}
                  />
                  <line
                    x1={x}
                    y1={y}
                    x2={ex}
                    y2={ey}
                    stroke="transparent"
                    className="hit-line"
                    strokeWidth={17}
                  />
                </g>
              )
            })}
          {station.gate.map((error, q) => {
            const [x, y] = coords(q, vertical)
            const focus = pair.includes(q),
              adjacent = lead !== null && edgesFor(q).some((p) => p.includes(lead))
            const strength =
              display === 'active'
                ? 0
                : display === 'gate'
                  ? Math.min((error - 0.06) / 0.34, 1)
                  : Math.min((1 - station.read0[q]) / 0.06, 1)
            const fill =
              display === 'active'
                ? focus
                  ? '#1554b8'
                  : '#ffffff'
                : strength < 0.2
                  ? '#eff5fd'
                  : strength < 0.5
                    ? '#c7dcf9'
                    : strength < 0.75
                      ? '#7fb0ef'
                      : strength < 0.999
                        ? '#2b6fd3'
                        : '#0e4399'
            return (
              <g
                key={q}
                className="chip-node"
                onClick={() => pick(q)}
                transform={'translate(' + x + ' ' + y + ')'}
              >
                <title>
                  Q{q} · 单门误差 {error}% · 读 0 {pct(station.read0[q], 2)} · {edgesFor(q).length} 条边
                </title>
                {(focus || lead === q) && (
                  <circle
                    r="19"
                    stroke={lead === q ? '#0b756b' : '#2563eb'}
                    fill="none"
                    strokeWidth="1.8"
                  />
                )}
                <circle
                  className="node-dot"
                  r="15"
                  fill={lead === q ? '#0b756b' : fill}
                  strokeWidth="1.5"
                  stroke={focus ? '#1554b8' : adjacent ? '#60a5fa' : '#cbd5e1'}
                />
                <text
                  y="4.6"
                  fontWeight={focus ? 700 : 550}
                  fontSize="13.5"
                  fill={
                    lead === q || (display === 'active' ? focus : strength >= 0.999) ? 'white' : '#122242'
                  }
                  textAnchor="middle"
                >
                  {q}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
      {lead !== null ? (
        <div className="s-between wrap">
          <small>
            Q{lead} {edgesFor(lead).length ? '可选相邻位' : '暂无开放边'}
          </small>
          <div className="s-inline wrap">
            {edgesFor(lead).map((p) => {
              const adj = p.find((v) => v !== lead)!
              return (
                <button className="s-button" key={adj} onClick={() => pick(adj)}>
                  Q{adj}
                </button>
              )
            })}
            <button className="s-link" onClick={() => first(null)}>
              取消
            </button>
          </div>
        </div>
      ) : display === 'active' ? (
        <div className="map-key">
          <span>已选</span>
          <span>完成对照</span>
          <span>未通过</span>
          <span>批次失败</span>
          <small>点击连线或相邻两位</small>
        </div>
      ) : (
        <div className="map-key">
          <small>浅 → 深</small>
          <b className="gradient-key" />
          <small>{display === 'gate' ? '≤ 0.13% → ≥ 0.40% 误差' : '≤ 1.2% → ≥ 6% 读 0 误差'}</small>
        </div>
      )}
    </div>
  )
}
function Control({ ctx, b }: { ctx: View; b: Batch }) {
  const pass = screening(b)
  const hardest = pass.rows.find((r) => r.interval[0] === pass.floor)!
  const [i, pos] = useIndex('input', 4, hardest.j)
  const [j, out] = useIndex('output', 4, hardest.j)
  const [threshold, setThreshold] = useState(80)
  const basis = findBatch(line(b), 'basis')
  const row = b.entries[i]
  const freq = row.counts[j] / b.shots
  const ci = wilson(row.counts[j], b.shots)
  const survivors = controls.filter((ctrl) =>
    screening(ctrl).rows.every(
      (r) => r.interval[0] > threshold / 100 && r.row.counts.every((x, k) => r.j === k || x < r.n),
    ),
  )
  return (
    <>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>已知输入的读出矩阵</h2>
          <Tag>{pairName(b.pair)}</Tag>
        </div>
        <div className="r-columns">
          <div className="r-pane">
            <p>沿行选择输入，沿列看实际读数。对角线是读对的频率，其他格显示读到了哪个不同结果。</p>
            <Matrix
              label="已知计算基输入与读数"
              rows={labels}
              columns={labels}
              corner="入/出"
              focus={[i, j]}
              values={b.entries.map((e) => [...normalize(e.counts)])}
              choose={(n, m) => {
                pos(n)
                out(m)
              }}
              format={(v) => pct(v, 1)}
            />
            <Numbers
              items={[
                [<>最弱输入</>, '|' + labels[hardest.j] + '⟩'],
                ['命中次数', hardest.n + ' / ' + b.shots],
                ['区间下限', pct(pass.floor, 2), pass.pass ? 'teal' : 'amber'],
              ]}
            />
            <Help alert={!pass.pass}>
              每条输入都须把目标读数作为唯一众数，且其 95% Wilson 区间下限严格超过 80%。在 256
              次采样里，217 次读对还不够，218 次才达标。
            </Help>
          </div>
          <Sample
            ctx={ctx}
            x={condition(b, row)}
            focus={[j]}
            title={'输入 ' + labels[i] + ' → 读到 ' + labels[j]}
          >
            <div>
              <div className="r-reading">
                <strong>{pct(freq, 2)}</strong>
                <span>
                  {row.counts[j]} / {b.shots}
                </span>
              </div>
              <small>
                95% 区间　{pct(ci[0])} 至 {pct(ci[1])}
              </small>
            </div>
            <p>
              {i === j
                ? '这是这条线路的命中格。'
                : '这格是偏离目标的读数。制备、演化与读出都可能影响频率。'}
            </p>
          </Sample>
        </div>
        <Form title="如果改变筛查线呢？" info="试着将下限降至 75%">
          <label className="r-slider">
            下限需高于
            <input
              type="range"
              min="50"
              max="99"
              step={1}
              value={threshold}
              onChange={(e) => setThreshold(+e.target.value)}
            />
            <b>{threshold}%</b>
          </label>
          <div className="s-inline wrap">
            <b>
              {survivors.length} / {controls.length} 对通过
            </b>
            {survivors.map((e) => (
              <Tag key={line(e)}>{pairName(e.pair)}</Tag>
            ))}
            <button className="s-link" onClick={() => setThreshold(80)}>
              <RotateCcw size={14} />
              恢复 80%
            </button>
          </div>
          <small>
            这里只模拟第一轮决策。下限越宽松，越可能接受偏差较大的位对。这里的改动不会改写归档中实际执行的批次。
          </small>
        </Form>
        {basis && (
          <Form title="换到 X 基后还能读出已知输入吗？" info="第二轮筛查">
            <div className="table-zone">
              <table className="s-table">
                <thead>
                  <tr>
                    <th>输入</th>
                    <th>目标</th>
                    <th>命中</th>
                    <th>下限</th>
                    <th>筛查</th>
                  </tr>
                </thead>
                <tbody>
                  {screening(basis).rows.map((x) => (
                    <tr key={x.row.key}>
                      <th>
                        <PickRow ctx={ctx} b={basis} row={x.row}>
                          {x.row.key.slice(4, 6)}
                        </PickRow>
                      </th>
                      <td>{labels[x.j]}</td>
                      <td>
                        {x.n} / {basis.shots}
                      </td>
                      <td>{pct(x.interval[0])}</td>
                      <td>{x.ok ? '通过' : '未通过'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>制备 |++⟩、|+−⟩ 后在两位上测 X。相同规则只检验这两种设置，仍未使用 CZ 门。</p>
          </Form>
        )}
      </section>
    </>
  )
}
export function Readout({ ctx }: { ctx: View }) {
  const [id, setId] = useChoice('edge', fullLine, pairs.map(pairId))
  const b = tested.get(id)
  const pair = pairs.find((p) => pairId(p) === id) ?? wireOrder
  function choose(p: Pair) {
    if (pairId(p) === id) return
    const [hash, z] = location.hash.split('?')
    const params = new URLSearchParams(z)
    params.delete('input')
    params.delete('output')
    history.replaceState(null, '', hash + '?' + params.toString())
    setId(pairId(p))
  }
  return (
    <>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>
            <Network size={18} />
            天衍 176 可用耦合图
          </h2>
          <Tag kind="gray">
            实测 {controls.length} / {station.edges.length} 条边
          </Tag>
        </div>
        <div className="r-columns">
          <Device pair={pair} choose={choose} />
          <section className="record-box s-stack">
            <label className="s-select-line">
              <b>物理位对</b>
              <select
                aria-label="查看物理位对"
                value={id}
                onChange={(e) => choose(pairs.find((p) => pairId(p) === e.target.value)!)}
              >
                {pairs.map((p) => (
                  <option value={pairId(p)} key={pairId(p)}>
                    {pairName(p)}
                    {tested.has(pairId(p)) ? ' · 实测' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <Tag kind={b ? col(b) : 'gray'}>{b ? status(b) : '本次未实测'}</Tag>
            </div>
            <table className="s-table metric-table">
              <thead>
                <tr>
                  <th>校准</th>
                  <th>单门误差</th>
                  <th>读 0</th>
                </tr>
              </thead>
              <tbody>
                {pair.map((q) => (
                  <tr key={q}>
                    <th>Q{q}</th>
                    <td>{station.gate[q].toFixed(2)}%</td>
                    <td>{pct(station.read0[q], 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {b ? (
              <div>
                <small>最弱输入的 95% 下限</small>
                <div className="r-reading">
                  <strong>{pct(screening(b).floor, 2)}</strong>
                </div>
                <p>
                  {data.failed.some((x) => pairId(x.pair) === id)
                    ? '两轮筛查均通过，后续四条关联线路运行失败。没有可用的关联计数。'
                    : screening(b).pass
                      ? '读出和换基控制通过，已有两种相位符号的关联数据。'
                      : '首轮至少一项未通过，没有继续提交关联实验。'}
                </p>
              </div>
            ) : (
              <p>这里有拓扑与校准记录，没有本次筛查数据。可将位对带入工坊，使用你自己的线路验证。</p>
            )}
            <button
              className="s-button"
              onClick={() => {
                ctx.s.mapPair(pair)
                ctx.s.go('studio')
                ctx.s.notify('已为天衍 176 预选 ' + pairName(pair) + '，尚未提交任务。')
              }}
            >
              在工坊预选此位对 <ArrowRight size={15} />
            </button>
          </section>
        </div>
        <div className="edge-buttons" role="group" aria-label="切换已实测的位对">
          {controls.map((ctrl) => (
            <button
              key={line(ctrl)}
              aria-pressed={id === line(ctrl)}
              className={col(ctrl)}
              onClick={() => choose(ctrl.pair)}
            >
              <span>{short(ctrl.pair)}</span>
              <b>{pct(screening(ctrl).floor)}</b>
              <small>{status(ctrl)}</small>
            </button>
          ))}
        </div>
        <Form title="拓扑和校准的来源" info="三个快照的时间不同">
          <p>
            图按平台提供的可用耦合边绘制，位置是示意布局。筛查在一次教学实验中选了七条边，不能从七对外推整机性能。每张卡的百分比是四条已知输入中最小的
            95% 下限。
          </p>
          <p>
            可用边采集于 {t(station.collected)}。单门误差快照为 {t(station.gateAt)}，读 0 保真度为{' '}
            {t(station.readAt)}。CZ 误差快照为 {t(station.czPercent.time)}，整组中位数{' '}
            {station.czPercent.median}%（范围 {station.czPercent.min}% 至 {station.czPercent.max}
            %），没有将其当成每条边的误差。以上时间均为北京时间。
          </p>
          <p>
            单门误差和读 0 保真度无法直接预测两位的四种制备结果。尝试选择 Q31 / Q37，检查输入 11
            时的计数和置信下限。
          </p>
        </Form>
      </section>
      {b ? (
        <Control key={id} ctx={ctx} b={b} />
      ) : (
        <section className="s-card r-card">
          <div className="s-between wrap">
            <p>要查看完整的读出矩阵，请选择一组已实测的位对。</p>
            <button className="s-link" onClick={() => choose([31, 37])}>
              检查 Q31 / Q37 <ChevronDown size={15} />
            </button>
          </div>
        </section>
      )}
    </>
  )
}
