import { useState } from 'react'
import { Download } from 'lucide-react'
import { type Sheet, compare, mappingFor, noiseFor, reportOf, sheetCSV } from '../lab/notebook.ts'
import { platforms } from '../lab/runs.ts'
import { wilson } from '../lab/engine.ts'
import { type State, probabilities, argument, distance } from '../composer/wave.ts'
import { type Score, axisName, word } from '../composer/score.ts'
import { precision, percentText } from '../studio/precision.ts'

export function save(name: string, data: unknown) {
  const a = document.createElement('a')
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
  const type = name.endsWith('.json')
    ? 'application/json'
    : name.endsWith('.csv')
      ? 'text/csv'
      : 'text/plain'
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }))
  a.href = url
  a.download = 'qits-' + name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
const percent = (x: number) => percentText(x < 1e-13 ? 0 : x > 1 - 1e-13 ? 1 : x, 1)
const angle = (x: number) => Number((((x + 540) % 360) - 180).toFixed(2)) + '°'
const side = (i: number) => (i ? 'B' : 'A')
function phase(v: State) {
  const p = probabilities(v)
  const base = argument(
    v,
    p.findIndex((x) => x > 1e-10),
  )
  return (i: number) => (p[i] > 1e-10 ? angle(argument(v, i) - base) : '—')
}
type BarsProps = { s: Score; v: State; reference?: State; legend: string; record?: Sheet; head: number }
export function Bars({ s, v, reference, legend, record, head }: BarsProps) {
  const [expand, show] = useState(false),
    [angles, toggle] = useState(false)
  const p = probabilities(v)
  const q = record?.freq ?? (reference ? probabilities(reference) : null)
  const peak = Math.max(...p, ...(q ?? []))
  const first = phase(v),
    second = reference ? phase(reference) : undefined
  const ranked = p
    .map((x, i) => ({ x, i, y: q?.[i], peak: Math.max(x, q?.[i] ?? 0) }))
    .sort((a, b) => Math.round((b.peak - a.peak) * 1e12) || a.i - b.i)
  const list = expand ? ranked : ranked.slice(0, 8)
  return (
    <section className="panel graph">
      <div className="between">
        <h2>
          {head === s.steps ? '完整谱面' : head ? '第 ' + head + ' 拍' : '起点'}{' '}
          <span>{axisName(s)}</span>
        </h2>
        <button className="minor" aria-pressed={angles} onClick={() => toggle(!angles)}>
          相位
        </button>
      </div>
      <div className="legends row">
        <span>理想概率</span>
        {q && <span>{record ? '记录频率' : legend}</span>}
      </div>
      <div className="bars">
        {list
          .sort((a, b) => a.i - b.i)
          .map(({ x, y, i }) => (
            <div className="entry" key={i}>
              <b>{word(i, s.n)}</b>
              <div className="rail" aria-hidden="true">
                <i style={{ width: (100 * x) / peak + '%' }} />
                {y !== undefined && <i style={{ width: (100 * y) / peak + '%' }} />}
              </div>
              <div className="values">
                <strong>
                  <span className="sr-only">理想概率 </span>
                  {percent(x)}
                  {angles && ' · ' + first(i)}
                </strong>
                {y !== undefined && (
                  <strong>
                    <span className="sr-only">{record ? '记录频率' : legend}</span>
                    {percent(y)}
                    {record
                      ? ' · ' + record.logical[i] + ' 次'
                      : angles && second
                        ? ' · ' + second(i)
                        : ''}
                  </strong>
                )}
              </div>
            </div>
          ))}
      </div>
      <div className="between">
        <small>{q ? '总变差距离 ' + precision(distance(p, q)) : '最右位为 Q0'}</small>
        {ranked.length > 8 && (
          <button className="minor" aria-expanded={expand} onClick={() => show(!expand)}>
            {expand ? '收起' : '查看全部 ' + ranked.length + ' 项'}
          </button>
        )}
      </div>
      <small>
        {ranked.length > 8 && !expand ? '仅显示峰值最高的八项。' : ''}色条以当前最大值为满格。
        {angles && '相位以各自首个有效分量为零点，采样计数不包含相位。'}
      </small>
    </section>
  )
}

export function Archive({ sheets }: { sheets: Sheet[] }) {
  const [a, b] = sheets
  const result = b ? compare(a, b) : undefined
  const cell = (item: Sheet, i: number) => (
    <td>
      {item.logical[i]} · {percent(item.freq[i])}
    </td>
  )
  return (
    <section className="panel archive">
      <div className="between">
        <h2>原实验记录</h2>
        <button className="minor" onClick={() => save('counts.csv', '\uFEFF' + sheetCSV(a, b))}>
          <Download size={15} />
          计数 CSV
        </button>
      </div>
      <p>
        {sheets
          .map(
            (v, i) =>
              side(i) +
              ' · ' +
              platforms[v.source.backend] +
              ' · ' +
              v.axis +
              ' · ' +
              v.source.shots +
              ' 次',
          )
          .join('　/　')}
      </p>
      {result && (
        <>
          <div className="stats">
            <div>
              <small>A、B 频率距离</small>
              <b>{precision(result.tv)}</b>
            </div>
            <div>
              <small>预测分布距离</small>
              <b>{precision(result.expected)}</b>
            </div>
            <div>
              <small>差异最大 · {word(result.largest.i, a.n)}</small>
              <b>{percent(Math.abs(result.largest.diff))}</b>
            </div>
          </div>
          {!!result.issues.length && <p>{result.issues.join('，')}。只描述这组观察，不据此归因。</p>}
        </>
      )}
      <details>
        <summary>展开所有位串与计数</summary>
        <div className="scroll" role="region" aria-label="查看原实验计数" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>读数</th>
                <th>A 预测</th>
                <th>A 计数与频率</th>
                {b ? (
                  <>
                    <th>B 预测</th>
                    <th>B 计数与频率</th>
                  </>
                ) : (
                  <th>逐项 95% 区间</th>
                )}
              </tr>
            </thead>
            <tbody>
              {a.logical.map((x, i) => (
                <tr key={i}>
                  <th>{word(i, a.n)}</th>
                  <td>{percent(a.expected[i])}</td>
                  {cell(a, i)}
                  {b ? (
                    <>
                      <td>{percent(b.expected[i])}</td>
                      {cell(b, i)}
                    </>
                  ) : (
                    <td>{wilson(x, a.source.shots).map(percent).join(' – ')}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>预测计入已设置的读出噪声，真机与理想值比较。逐项区间采用二项 Wilson 法。</small>
      </details>
      {sheets.map((item, i) => (
        <details key={i}>
          <summary>{side(i)} · 映射与 QCIS</summary>
          <p>
            {item.source.backend === 'local'
              ? '按逻辑线路在本机采样，QCIS 仅用于说明原生分解。'
              : '逻辑位到物理位　' + mappingFor(item) + '。'}
            {noiseFor(item)}。
          </p>
          <pre>{item.qcis}</pre>
          <button className="minor" onClick={() => save('record-' + side(i) + '.json', reportOf(item))}>
            <Download size={15} />
            下载记录 {side(i)} JSON
          </button>
        </details>
      ))}
      <small>
        这是随文件带来的记录，已复算门序、位序和数据一致性。设备来源仅为文件声明，无法在离线页验证。修改上方的理想线路不会改变历史记录。
      </small>
    </section>
  )
}
