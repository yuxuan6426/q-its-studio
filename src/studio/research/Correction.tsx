import { RotateCcw } from 'lucide-react'
import { condition, fullLine, getBatch, noisy } from '../../lab/evidence.ts'
import { labels, normalize, pct, type Cells } from '../../lab/engine.ts'
import { conditionalOne, corrections } from '../../lab/observables.ts'
import { Help, Num, Segments, Tag } from '../parts.tsx'
import { Form, Matrix, Numbers, PickRow, Sample, useChoice, useIndex, type View } from './shared.tsx'

const titles = ['输入 00', '输入 01', '输入 10', '输入 11', 'Φ⁻ · ZZ', 'Φ⁺ · XX']
const time = (s: string) => s.slice(11, 19)
function Distribution({ raw, estimate, target }: { raw: Cells; estimate: Cells; target: Cells }) {
  return (
    <div className="mitigation">
      <div className="plot-key">
        <span>
          <i className="rect" />
          原始频率
        </span>
        <span>
          <i className="line" />
          当前估计
        </span>
        <span>
          <i className="dotted" />
          理想概率
        </span>
      </div>
      {labels.map((key, i) => (
        <div key={key} className="estimate-row">
          <b>{key}</b>
          <div className="estimate-bars" aria-hidden="true">
            <div style={{ width: pct(raw[i], 6) }} />
            <div style={{ width: pct(estimate[i], 6) }} />
            <i style={{ left: pct(target[i], 3) }} />
          </div>
          <div>
            <b>{pct(raw[i], 2)}</b>
            <b>{pct(estimate[i], 2)}</b>
          </div>
          <small>理想 {pct(target[i], 0)}</small>
        </div>
      ))}
    </div>
  )
}
export function Correction({ ctx }: { ctx: View }) {
  const [id, pick] = useChoice('set', fullLine, [fullLine, noisy])
  const [i, select] = useIndex('record', 6, 5)
  const [power, set] = useIndex('mix', 101, 100)
  const [input, setIn] = useIndex('input', 4, 1),
    [output, setOut] = useIndex('output', 4, 1)
  const control = getBatch(id, 'control'),
    held = getBatch(id, 'held')
  const rows = corrections(control, held, power / 100)
  const item = rows[i],
    change = item.error - item.before
  const mat = labels.map((_, k) => control.entries.map((r) => normalize(r.counts)[k]))
  return (
    <>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>校正前后的分布</h2>
          <Segments
            value={id}
            set={pick}
            label="校正数据来源"
            choices={[
              [fullLine, '天衍 176'],
              [noisy, '带噪仿真'],
            ]}
          />
        </div>
        <div className="r-columns">
          <div className="r-pane">
            <div className="condition-tabs" role="group" aria-label="独立留出线路">
              {titles.map((name, j) => (
                <button key={name} onClick={() => select(j)} aria-pressed={j === i}>
                  {name}
                </button>
              ))}
            </div>
            <Distribution raw={item.raw} estimate={item.estimate} target={item.target} />
            <label className="r-slider">
              校正占比
              <input
                type="range"
                min={0}
                max={100}
                value={power}
                onChange={(e) => set(+e.target.value)}
              />
              <b>{power}%</b>
            </label>
            <div className="s-between wrap">
              <small>0% 保留原始频率，100% 使用约束解。</small>
              <button className="s-link" onClick={() => set(100)}>
                <RotateCcw size={13} />
                恢复 100%
              </button>
            </div>
            <Numbers
              items={[
                ['原始距离', <Num v={item.before} d={4} />],
                ['当前距离', <Num v={item.error} d={4} />, change > 1e-8 ? 'amber' : 'teal'],
                ['完整校正距离', <Num v={item.after} d={4} />],
              ]}
            />
          </div>
          <Sample x={condition(held, item.row)} ctx={ctx} title={'留出 · ' + titles[i]}>
            <Tag kind={change > 1e-8 ? 'amber' : 'teal'}>
              {power === 0
                ? '保留原始频率'
                : Math.abs(change) < 1e-8
                  ? '距离不变'
                  : change > 0
                    ? '离目标更远'
                    : '更接近目标'}
            </Tag>
            <div>
              <div className="r-reading">
                <strong>
                  <Num v={change} d={4} />
                </strong>
                <span>距离变化</span>
              </div>
              <p>把每格与理想概率的绝对差加起来再除以 2，得到总变差距离。越小越接近目标。</p>
            </div>
            <small>下方是留出任务的原始计数，调整占比不会修改它们。</small>
          </Sample>
        </div>
        <Help alert={rows[5].after > rows[5].before}>
          {id === fullLine
            ? '在同一副标定矩阵下，Φ⁻ 测 ZZ 略有改善，Φ⁺ 测 XX 却更远。即使数值求解收敛，偏差也可能增加。'
            : '这组带噪仿真的六条留出记录都得到改善。试着切换到天衍 176，再检查 Φ⁺ 测 XX。'}
        </Help>
        <Form title="对照全部六条留出线路" info="每条 512 次">
          <div className="table-zone">
            <table className="s-table">
              <thead>
                <tr>
                  <th>留出</th>
                  <th>原始</th>
                  <th>当前</th>
                  <th>完整校正</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, j) => (
                  <tr key={r.row.key} className={j === i ? 'r-selected' : ''}>
                    <th>
                      <button className="r-cell-link" onClick={() => select(j)}>
                        {titles[j]}
                      </button>
                    </th>
                    <td>
                      <Num v={r.before} d={4} />
                    </td>
                    <td>
                      <Num v={r.error} d={4} />
                    </td>
                    <td>
                      <Num v={r.after} d={4} />
                    </td>
                    <td>
                      <PickRow ctx={ctx} b={held} row={r.row}>
                        计数
                      </PickRow>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            理想目标仅用于计算距离。可用滑块探索线性混合的效果。看过留出结果再挑最佳比例，相当于用过这批评估数据，仍需新样本独立验证。
          </small>
        </Form>
      </section>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>从四条独立线路估计读出矩阵</h2>
          <Tag kind="gray">每列 {control.shots} 次</Tag>
        </div>
        <div className="r-columns">
          <div className="r-pane">
            <p>选一列检查已知输入。每列合计为 1。这里按列排列输入，是拓扑筛查页矩阵的转置。</p>
            <Matrix
              label="读出矩阵，列为输入"
              corner="出/入"
              columns={labels}
              rows={labels}
              values={mat}
              focus={[output, input]}
              choose={(m, n) => {
                setIn(n)
                setOut(m)
              }}
              format={(v) => pct(v, 1)}
              color="blue"
            />
            <small>
              北京时间 · 标定提交于 {time(control.submitted)}，留出提交于 {time(held.submitted)}
              。两批按各自的采样数归一化。
            </small>
          </div>
          <Sample
            ctx={ctx}
            x={condition(control, control.entries[input])}
            title={'标定 · 制备 ' + labels[input]}
            focus={[output]}
          >
            <div>
              <div className="r-reading">
                <strong>{pct(mat[output][input], 2)}</strong>
              </div>
              <small>
                读到 {labels[output]} 的频率，{control.entries[input].counts[output]} / {control.shots}
              </small>
            </div>
            <p>制备和读出都会影响这个分布。把它移用到新线路，需要检验映射是否稳定。</p>
          </Sample>
        </div>
        <Form title="两批输入 1 时，读到 0 的频率相近吗？" info="按物理位分开比较">
          <div className="table-zone">
            <table className="s-table">
              <thead>
                <tr>
                  <th>物理位</th>
                  <th>标定</th>
                  <th>留出</th>
                  <th>差值</th>
                </tr>
              </thead>
              <tbody>
                {[true, false].map((left) => {
                  const a = conditionalOne(control, left),
                    b = conditionalOne(held, left)
                  return (
                    <tr key={String(left)}>
                      <th>Q{held.pair[left ? 1 : 0]}</th>
                      <td>{pct(a.probability, 2)}</td>
                      <td>{pct(b.probability, 2)}</td>
                      <td>
                        <Num v={(b.probability - a.probability) * 100} d={2} /> 个百分点
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p>
            只取已知输入。目标位制备 1，另一位分别制备 0 和
            1，合计两行的目标位读零次数，再除以两行总采样数。制备、读出和批次变化都可能带来偏差。
          </p>
        </Form>
        <Form title="怎样得到一组合法的概率？" info="带约束的最小二乘">
          <p>
            矩阵 M 的每一列是一条已知输入的输出频率。设 r 为留出线路的观测频率，寻找概率向量 p 让 ‖Mp −
            r‖² 最小。每步梯度更新后，把结果投影到非负且总和为 1 的概率单纯形。
          </p>
          <p>
            把带噪仿真的「输入 01」直接代入线性方程，得到约 (−0.0601, 1.0941, 0.0036,
            −0.0376)。加上约束后解为 (0, 1, 0, 0)。这个估计与理想重合，原本读错的 67 次依然存在。
          </p>
          <small>
            每步使用矩阵元素平方和的倒数作为步长，目标函数带 1/2 因子。相邻两步的总变差距离降至 10⁻¹⁰
            或迭代满 2000 次时停止。当前六条线路
            {rows.every((x) => x.converged) ? '均已达到收敛条件。' : '存在未收敛的情况。'}
          </small>
        </Form>
      </section>
    </>
  )
}
