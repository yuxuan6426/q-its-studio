import { useState } from 'react'
import { ArrowRight, ArrowLeft, Download, Plus, RotateCcw, Search, X } from 'lucide-react'
import { compile, corr, ideal, labels, normalize, pct, tv } from '../../lab/engine.ts'
import {
  analysisNames,
  countId,
  data,
  fromSource,
  line,
  noisy,
  pairName,
  rawCSV,
  sim,
  volume,
  type Source,
  type StageName,
} from '../../lab/evidence.ts'
import { platforms } from '../../lab/runs.ts'
import { libraryRows, periods, since } from '../../lab/stability.ts'
import { download, Help, Num, Tag } from '../parts.tsx'
import { about, Form, Numbers, useChoice, type View } from './shared.tsx'
const distance = ({ row, batch }: Source) => tv(ideal(fromSource({ row, batch })), normalize(row.counts))
const compare = (a: Source, b: Source) => tv(normalize(a.row.counts), normalize(b.row.counts))
const devices = ['all', 'tianyan176', ...new Set(libraryRows.map((e) => line(e.batch)))]
const types = ['all', ...Object.keys(analysisNames)]
const size = 10
const matches = (x: Source, q: string) => {
  const { batch: b, row: r } = x
  const text = [
    line(b),
    b.stage,
    b.backend,
    analysisNames[b.stage],
    pairName(b.pair),
    platforms[b.backend],
    r.key,
    r.qcis,
    b.submitted,
    r.counts.join(','),
  ]
    .join(' ')
    .toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((token) => text.includes(token))
}
function Comparison({ ctx, slots, remove }: { ctx: View; slots: Source[]; remove: (r: Source) => void }) {
  if (!slots.length) return null
  const [a, b] = slots
  const raw = b && a.row.qcis === b.row.qcis,
    logical = b && compile(fromSource(a)) === compile(fromSource(b))
  return (
    <section className="comparison-box" aria-label="归档对比">
      <div className="s-between wrap">
        <b>比较两份原始读数</b>
        {b && (
          <Tag kind={raw ? 'teal' : 'gray'}>
            {raw ? 'QCIS 完全相同' : logical ? '逻辑门序相同' : '逻辑门序不同'}
          </Tag>
        )}
      </div>
      <div className="compare-picks">
        {slots.map((r, i) => (
          <div key={countId(r)}>
            <b>{i ? 'B' : 'A'}</b>
            <button onClick={() => ctx.show(r)}>
              <b>
                {r.row.key} · {analysisNames[r.batch.stage]}
              </b>
              <small>
                {about(r.batch)} · {since(r.batch.submitted)}
              </small>
            </button>
            <button
              aria-label={'移除对比 ' + (i ? 'B' : 'A')}
              className="s-icon"
              onClick={() => remove(r)}
            >
              <X size={16} />
            </button>
          </div>
        ))}
        {!b && <small>从下表加入第二份记录。切换筛选条件会保留已选项。</small>}
      </div>
      {b && (
        <>
          <div className="table-zone">
            <table className="s-table">
              <thead>
                <tr>
                  <th>频率</th>
                  {labels.map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                  <th>关联</th>
                </tr>
              </thead>
              <tbody>
                {slots.map((r, i) => (
                  <tr key={i}>
                    <th>{i ? 'B' : 'A'}</th>
                    {normalize(r.row.counts).map((v, j) => (
                      <td key={j}>{pct(v, 1)}</td>
                    ))}
                    <td>
                      <Num v={corr(r.row.counts)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Numbers
            items={[
              ['两份频率的距离', <Num v={compare(a, b)} d={4} />, 'teal'],
              ['A 到理想', <Num v={distance(a)} d={4} />],
              ['B 到理想', <Num v={distance(b)} d={4} />],
            ]}
          />
          <small>
            这里使用总变差距离。
            {logical
              ? '比较前仍要核对设备、物理位、噪声与批次。'
              : '制备或测量不同，频率差会包含线路本身的影响。'}{' '}
            频率差不能单独说明故障原因。
          </small>
        </>
      )}
    </section>
  )
}
export function Catalogue({ ctx }: { ctx: View }) {
  const [id, pick] = useChoice('device', 'all', devices)
  const [stage, choose] = useChoice('stage', 'all', types)
  const [order, sort] = useChoice('sort', 'new', ['new', 'old', 'tv', 'shots'])
  const [search, query] = useState('')
  const [slots, save] = useState<Source[]>([])
  const [start, set] = useState(0)
  const list = libraryRows.filter(
    (x) =>
      (id === 'all' || line(x.batch) === id || x.batch.backend === id) &&
      (stage === 'all' || stage === x.batch.stage) &&
      matches(x, search),
  )
  list.sort((a, b) =>
    order === 'tv'
      ? distance(b) - distance(a)
      : order === 'shots'
        ? b.batch.shots - a.batch.shots
        : (order === 'new' ? -1 : 1) * a.batch.submitted.localeCompare(b.batch.submitted),
  )
  const pages = Math.max(1, Math.ceil(list.length / size))
  const page = Math.min(pages - 1, start)
  function toggle(r: Source) {
    if (slots.includes(r)) save(slots.filter((t) => t !== r))
    else if (slots.length < 2) save([...slots, r])
  }
  const fetched = list.slice(page * size, (page + 1) * size)
  const reset = () => {
    pick('all')
    choose('all')
    sort('new')
    query('')
    set(0)
  }
  const unconfirmed = periods.filter((x) => !x.received)
  const failures = data.failed.reduce((n, b) => n + b.keys.length, 0)
  const bench = (device: string) =>
    device === 'all'
      ? '所有设备'
      : device === 'tianyan176'
        ? '天衍 176 · 所有位对'
        : device === sim || device === noisy
          ? platforms[device]
          : 'Q' + device.replace('-', ' / Q')
  return (
    <>
      <section className="s-card r-card">
        <div className="s-inline wrap">
          <span>其他实验的原始计数与导出</span>
          <a className="r-cell-link" href="#research/rotation">
            单轨调参 <ArrowRight size={15} />
          </a>
          <a className="r-cell-link" href="#research/truth">
            受控翻转 <ArrowRight size={15} />
          </a>
          <a className="r-cell-link" href="#research/decision">
            三轨判别 <ArrowRight size={15} />
          </a>
          <a className="r-cell-link" href="#book/samples">
            编排样例 <ArrowRight size={15} />
          </a>
        </div>
        <div className="catalogue-filter">
          <label>
            <span>设备与位对</span>
            <select
              value={id}
              onChange={(e) => {
                pick(e.target.value)
                set(0)
              }}
            >
              {devices.map((v) => (
                <option key={v} value={v}>
                  {bench(v)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>实验类型</span>
            <select
              value={stage}
              onChange={(e) => {
                choose(e.target.value)
                set(0)
              }}
            >
              {types.map((v) => (
                <option key={v} value={v}>
                  {v === 'all' ? '所有双比特实验' : analysisNames[v as StageName]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>排序</span>
            <select
              value={order}
              onChange={(e) => {
                sort(e.target.value as typeof order)
                set(0)
              }}
            >
              <option value="new">最新提交</option>
              <option value="old">最早提交</option>
              <option value="tv">偏差最大</option>
              <option value="shots">采样最多</option>
            </select>
          </label>
          <label className="catalogue-query">
            <span>搜索线路或原生门</span>
            <div>
              <Search size={15} />
              <input
                value={search}
                type="search"
                maxLength={90}
                onChange={(e) => {
                  query(e.target.value)
                  set(0)
                }}
                placeholder="试试 bell.0.XX、CZ 或 Q20"
              />
            </div>
          </label>
        </div>
        <div className="s-between wrap">
          <div className="s-inline wrap">
            <b aria-live="polite">
              {list.length} / {libraryRows.length} 条
            </b>
            <small>{volume(list).toLocaleString()} 次采样</small>
            <button className="s-link" onClick={reset}>
              <RotateCcw size={14} />
              重置筛选
            </button>
          </div>
          <div className="s-inline wrap">
            <button
              className="s-button"
              disabled={!list.length}
              onClick={() => download('qits-readouts.csv', rawCSV(list), 'text/csv')}
            >
              <Download size={15} />
              筛选 CSV
            </button>
            <button
              className="s-button"
              disabled={!list.length}
              onClick={() =>
                download(
                  'qits-readouts.json',
                  JSON.stringify(
                    list.map(({ batch, row }) => ({ ...batch, entries: [row] })),
                    null,
                    2,
                  ),
                  'application/json',
                )
              }
            >
              <Download size={15} />
              筛选 JSON
            </button>
          </div>
        </div>
        <Comparison slots={slots} remove={toggle} ctx={ctx} />
        {list.length ? (
          <>
            <div className="table-zone catalogue-zone">
              <table className="s-table catalogue">
                <thead>
                  <tr>
                    <th>实验 / 线路</th>
                    <th>设备 / 提交</th>
                    <th>采样</th>
                    {labels.map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                    <th>偏差</th>
                    <th>对比</th>
                  </tr>
                </thead>
                <tbody>
                  {fetched.map((x) => {
                    const { row, batch } = x
                    const pos = slots.indexOf(x)
                    return (
                      <tr key={countId(x)} className={pos >= 0 ? 'r-selected' : ''}>
                        <th>
                          <button className="r-cell-link" onClick={() => ctx.show(x)}>
                            {row.key}
                          </button>
                          <small>{analysisNames[batch.stage]}</small>
                        </th>
                        <td>
                          <b>
                            {batch.backend === 'tianyan176'
                              ? pairName(batch.pair)
                              : batch.backend === sim
                                ? '全振幅'
                                : '带噪仿真'}
                          </b>
                          <small>{since(batch.submitted)}</small>
                        </td>
                        <td>{batch.shots}</td>
                        {row.counts.map((v, i) => (
                          <td key={i}>{v}</td>
                        ))}
                        <td>
                          <Num v={distance(x)} d={4} />
                        </td>
                        <td>
                          <button
                            className="compare-add"
                            aria-label={
                              (pos === -1 ? '对比 ' : '移除 ') + row.key + ' ' + batch.submitted
                            }
                            aria-pressed={pos >= 0}
                            disabled={pos < 0 && slots.length === 2}
                            onClick={() => toggle(x)}
                          >
                            {pos < 0 ? <Plus size={15} /> : pos === 0 ? 'A' : 'B'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="s-between wrap">
              <small>点线路看 QCIS。偏差为频率到理想概率的总变差距离。</small>
              <div className="s-inline">
                <button
                  className="s-button"
                  disabled={page === 0}
                  aria-label="上一页"
                  onClick={() => set(page - 1)}
                >
                  <ArrowLeft size={15} />
                </button>
                <span>
                  {page + 1} / {pages}
                </span>
                <button
                  className="s-button"
                  disabled={page + 1 === pages}
                  aria-label="下一页"
                  onClick={() => set(page + 1)}
                >
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <Help>未找到同时符合条件的记录。可以先重置筛选，再搜索 XX、ramsey 或 20-26。</Help>
        )}
        <Form
          title={
            '没有计数的任务 · ' +
            failures +
            ' 条执行失败' +
            (unconfirmed.length ? '，另有 ' + unconfirmed.length + ' 批待核对' : '')
          }
        >
          {data.failed.map((b) => (
            <div key={b.submitted}>
              <b>
                {pairName(b.pair)} · {analysisNames[b.stage]} · {since(b.submitted)}
              </b>
              <p>
                {b.keys.join('、')}。计划每条采样 {b.shots} 次，运行失败。未将缺失结果填为零。
              </p>
            </div>
          ))}
          {unconfirmed.map((b) => (
            <p key={b.index}>
              跨时段复测第 {b.index + 1} 批 · {since(b.submitted)}。暂未验证计数，未纳入上表。
            </p>
          ))}
          <small>筛选导出只包含有计数的记录。失败条目保存在主实验归档，跨时段进度见复测数据。</small>
        </Form>
      </section>
      <section className="s-card r-card">
        <div className="s-between wrap">
          <div>
            <h2>要找更多轨道的样例？</h2>
            <p>这里收录双比特主实验和跨时段复测。编排台的编译程序与回读在实验簿中单列。</p>
          </div>
          <a className="r-cell-link" href="#book/samples">
            查看编排样例 <ArrowRight size={15} />
          </a>
        </div>
      </section>
    </>
  )
}
