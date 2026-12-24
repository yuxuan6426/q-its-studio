import { Download } from 'lucide-react'
import {
  basisKeys,
  condition,
  fullLine,
  getBatch,
  pauliTerms,
  physicalProjection,
  sim,
  tomography,
} from '../../lab/evidence.ts'
import { labels, type Vec } from '../../lab/engine.ts'
import { download, Help, Num, Segments, Tag } from '../parts.tsx'
import { Form, Hardware, Matrix, Numbers, Sample, useChoice, useIndex, type View } from './shared.tsx'

function Complex({ v: [x, y], precision = 5 }: { v: Vec; precision?: number }) {
  return (
    <>
      <Num v={x} d={precision} />
      {Math.abs(y) > 0.5 * 10 ** -precision && (
        <>
          {y < 0 ? ' − ' : ' + '}
          <Num v={Math.abs(y)} d={precision} />i
        </>
      )}
    </>
  )
}
function sources(t: string) {
  if (t === 'II') return []
  return basisKeys.filter((k) => (t[0] === 'I' || k[0] === t[0]) && (t[1] === 'I' || k[1] === t[1]))
}
function coefficient([x, y]: Vec) {
  return (x + y < 0 ? '−' : '+') + (y ? 'i' : '1')
}
export function Reconstruction({ ctx }: { ctx: View }) {
  const [id, pick] = useChoice('set', sim, [fullLine, sim])
  const [mode, change] = useChoice('rho', 'linear', ['linear', 'projected'] as const)
  const [side, toggle] = useChoice('part', 're', ['re', 'im'] as const)
  const [i, selectRow] = useIndex('bra', 4, 1),
    [j, selectCol] = useIndex('ket', 4, 1)
  const [sel, select] = useIndex('basis', 9, 8)
  const b = getBatch(id, 'pauli')
  const linear = tomography(b),
    projected = physicalProjection(linear.rho)
  const fixed = mode === 'projected',
    active = fixed ? projected : linear
  const terms = pauliTerms(linear.ev, i, j)
  const name = 'ρ[' + labels[i] + ', ' + labels[j] + ']'
  const t = basisKeys[sel]
  const entry = b.entries.find((e) => e.key === 'bell.0.' + t)!
  const ci = side === 're' ? 0 : 1
  const pickCell = (m: number, n: number) => {
    selectRow(m)
    selectCol(n)
  }
  const trace = active.rho.reduce((v, r, k) => v + r[k][0], 0)
  return (
    <>
      <section className="s-card r-card">
        <div className="surface-title">
          <Segments
            value={mode}
            set={change}
            label="重建方法"
            choices={[
              ['linear', '线性重建'],
              ['projected', '投影到物理态'],
            ]}
          />
          <Hardware value={id} set={pick} />
        </div>
        <div className="r-columns">
          <div className="r-pane">
            <div className="s-between wrap">
              <Segments
                label="矩阵分量"
                value={side}
                set={toggle}
                choices={[
                  ['re', '实部'],
                  ['im', '虚部'],
                ]}
              />
              <div className="matrix-hint">
                <i />
                负值
                <i />
                正值
              </div>
            </div>
            <Matrix
              label={'密度矩阵' + (ci ? '虚部' : '实部')}
              rows={labels}
              columns={labels}
              corner="ρ"
              color="blue"
              negative
              values={active.rho.map((row) => row.map((v) => v[ci]))}
              focus={[i, j]}
              choose={pickCell}
              range={ci ? 0.24 : 0.55}
            />
            <div className="s-between wrap">
              <b className="rho-reading">
                {name} = <Complex v={active.rho[i][j]} />
              </b>
              <button
                className="s-link"
                onClick={() => {
                  pickCell(i === 1 && j === 1 ? 0 : 1, i === 1 && j === 1 ? 3 : 1)
                  toggle('re')
                }}
              >
                {i === 1 && j === 1 ? '看 00 与 11 的相干项' : '检查 01 对角元'}
              </button>
            </div>
            <Numbers
              items={[
                [<>与 Φ⁺ 重叠</>, <Num v={active.overlap} d={4} />],
                ['迹', <Num v={trace} d={4} />],
                ['纯度估计', <Num v={active.purity} d={4} />],
                [
                  '最小特征值',
                  <Num v={active.eigen[0]} d={5} />,
                  active.eigen[0] < -1e-8 ? 'amber' : 'teal',
                ],
              ]}
            />
          </div>
          <div className="record-box s-stack">
            <div className="surface-title">
              <h3>四个特征值</h3>
              <Tag kind={fixed ? 'teal' : 'amber'}>{fixed ? '半正定' : '含负值'}</Tag>
            </div>
            <div className="eigen-list">
              {active.eigen.map((v, k) => (
                <div key={k} className={v < 0 ? 'negative' : ''}>
                  <span>λ{k + 1}</span>
                  <div>
                    <i style={{ width: Math.min(100, Math.abs(v) * 100) + '%' }} />
                  </div>
                  <b>
                    <Num v={v} d={5} />
                  </b>
                </div>
              ))}
            </div>
            {fixed ? (
              <p>
                投影后矩阵半正定且迹为 1。与线性矩阵的 Frobenius 距离为{' '}
                <Num v={projected.distance} d={5} />
                。这是带约束的估计，原始计数未变。
              </p>
            ) : (
              <p>
                {id === sim
                  ? '只看 XX、YY 和 ZZ 会得到重叠为 1。再点 01 对角格，却能读出负数。'
                  : '这组线性重建有负特征值。即使对角格都非负，也要检查全部特征值。'}{' '}
                负值表示重建结果不满足物理态条件。
              </p>
            )}
            <button
              className="s-button"
              onClick={() =>
                download(
                  'qits-tomography.json',
                  JSON.stringify(
                    {
                      basis: labels,
                      source: b,
                      method: 'linear inversion + Frobenius projection',
                      linear,
                      projected,
                    },
                    null,
                    2,
                  ),
                  'application/json',
                )
              }
            >
              <Download size={15} />
              导出两种重建
            </button>
          </div>
        </div>
        <Help alert={!fixed}>
          {fixed
            ? '保持特征向量不变，把四个特征值投影到总和为 1 的非负向量集合。投影使用整张矩阵，单个元素不再是下表四项的直接和。'
            : '每个基单独制备和测量。有限次采样、批次间差异与测量误差都可能让多组统计量拼不成物理态。这里检查的是原矩阵的半正定性。'}
        </Help>
      </section>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>追踪线性重建的一个元素</h2>
          <Tag>{name}</Tag>
        </div>
        <div className="r-columns">
          <div className="r-pane">
            <p>这格有四项贡献。点击测量基，检查原始计数。I 表示忽略该位，单侧均值由三种设置等权平均。</p>
            <div className="table-zone">
              <table className="s-table term-table">
                <thead>
                  <tr>
                    <th>项</th>
                    <th>均值</th>
                    <th>系数</th>
                    <th>来源</th>
                  </tr>
                </thead>
                <tbody>
                  {terms.map((r) => (
                    <tr key={r.key}>
                      <th>{r.key}</th>
                      <td>
                        <Num v={r.value} d={5} />
                      </td>
                      <td>{coefficient(r.factor)} / 4</td>
                      <td>
                        {r.key === 'II' ? (
                          '常数'
                        ) : (
                          <div className="term-source">
                            {sources(r.key).map((k) => (
                              <button
                                key={k}
                                aria-pressed={t === k}
                                onClick={() => select(basisKeys.indexOf(k))}
                              >
                                {k}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rho-reading">
              求和　
              <Complex v={linear.rho[i][j]} precision={6} />
            </div>
            <div className="condition-tabs bases" role="group" aria-label="九个测量基">
              {basisKeys.map((k, l) => (
                <button key={k} aria-pressed={t === k} onClick={() => select(l)}>
                  {k}
                </button>
              ))}
            </div>
          </div>
          <Sample x={condition(b, entry)} ctx={ctx} focus={[0, 3]} title="测量基">
            <div className="r-reading">
              <strong>
                <Num v={linear.ev[t]} d={5} />
              </strong>
              <span>双位关联</span>
            </div>
            <div className="s-between wrap">
              <div>
                <small>本基左位均值</small>
                <b>
                  <Num v={(2 * (entry.counts[0] + entry.counts[1])) / b.shots - 1} d={5} />
                </b>
              </div>
              <div>
                <small>本基右位均值</small>
                <b>
                  <Num v={(2 * (entry.counts[0] + entry.counts[2])) / b.shots - 1} d={5} />
                </b>
              </div>
            </div>
          </Sample>
        </div>
        <Form title="如何从九个基得到十六项？" info="Pauli 展开">
          <p>
            令 A 和 B 分别取 I、X、Y、Z。对每种组合取 E(A,B)，乘以 A ⊗ B 并除以 4
            后相加。九个双位关联来自九组计数，六个单侧均值分别合并三组边际频率，另有 E(I,I) = 1。
          </p>
          <p>
            目标为 Φ⁺ 时，重叠估计等于 (1 + Eₓₓ − Eᵧᵧ + Ezz) /
            4。线性重建不满足半正定时，即便重叠或纯度看起来合理，也不能直接把它作为物理态报告。
          </p>
          <p>
            例如 01 对角元是 (1 + Ezi − Eiz − Ezz) / 4。仿真 ZZ 中 01 的频率为 0，跨基平均后这个元素为
            −1/96。切到投影结果可以检查同一位置怎样改变。
          </p>
        </Form>
        <Form title="投影解决了什么？">
          <p>
            此处取 Frobenius
            距离最近的物理态。它没有为各项计数建立似然模型，没有估计置信区间，也不会自动消除设备的制备和测量偏差。保留两种结果，才能看出约束带来的变化。
          </p>
        </Form>
      </section>
    </>
  )
}
