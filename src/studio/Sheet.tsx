import { useMemo, useState, type CSSProperties } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardCheck,
  CodeXml,
  Download,
  FilePenLine,
  FlaskConical,
  GitCompareArrows,
  ListFilter,
  ScanSearch,
  Printer,
  X,
} from 'lucide-react'
import {
  compare,
  labelsFor,
  mappingFor,
  noiseFor,
  orderFor,
  originOf,
  reportOf,
  sheetCSV,
  sheetMarkdown,
  shortAt,
  verifyAgain,
  type Sheet,
} from '../lab/notebook.ts'
import { pct, wilson } from '../lab/engine.ts'
import { word, type Score } from '../composer/score.ts'
import { PocketButton } from './PocketButton.tsx'
import { collectSheets } from '../pocket/file.ts'
import { Code, Dialog, Help, Num, Segments, Tag, download } from './parts.tsx'

export type SheetActions = {
  contrast: (a: Score, b: Score) => void
  load: (a: Sheet) => void
  record: (a: Sheet, note: string) => void
  notify: (s: string) => void
}
type Props = { a: Sheet; b?: Sheet; ops: SheetActions; clear: () => void }
function SourceTag({ a }: { a: Sheet }) {
  return (
    <Tag
      kind={
        a.imported
          ? 'amber'
          : a.source.backend === 'tianyan176'
            ? 'teal'
            : a.source.backend === 'local'
              ? 'gray'
              : ''
      }
    >
      {originOf(a)}
    </Tag>
  )
}
function ViewTitle({ a, side, ops }: { a: Sheet; side: string; ops: SheetActions }) {
  return (
    <div className="sheet-header">
      <div className="s-inline wrap">
        <b className={'letter ' + side}>{side}</b>
        <div className="sheet-origin">
          <h2>{a.name}</h2>
          <small>
            {a.imported ? '导入于 ' : ''}
            {shortAt(a.source.at)} · {a.axis} · {a.source.shots} 次 · {a.method}
          </small>
        </div>
      </div>
      <div className="s-inline wrap">
        <SourceTag a={a} />
        <button className="s-link" onClick={() => ops.load(a)}>
          {a.type === 'score' ? '回到谱面' : '回到工坊'} <ArrowRight size={14} />
        </button>
      </div>
    </div>
  )
}
function bins(a: Sheet, b: Sheet | undefined, all: boolean) {
  const list = labelsFor(a).map((bits, i) => ({
    bits,
    i,
    peak: Math.max(a.freq[i], a.expected[i], a.ideal[i], b?.freq[i] ?? 0, b?.expected[i] ?? 0),
  }))
  return all || list.length <= 8
    ? list
    : list
        .slice()
        .sort((x, y) => y.peak - x.peak || x.i - y.i)
        .slice(0, 8)
        .sort((x, y) => x.i - y.i)
}
function Visual({ a, b, all }: { a: Sheet; b?: Sheet; all: boolean }) {
  const rows = bins(a, b, all)
  const max = Math.max(...rows.map((x) => x.peak))
  const size = Math.min(1, Math.ceil(max * 8) / 8)
  const metric = (n: number) => pct(n / size, 6)
  return (
    <div className="sheet-graph">
      <div className="s-between wrap">
        <div className="s-legend">
          <span>
            <i />A 频率
          </span>
          {b && (
            <span>
              <i className="aqua" />B 频率
            </span>
          )}
          <span>
            <i className="sheet-mark" />
            各自预测
          </span>
        </div>
        <small>横轴上限 {pct(size, 1)} · 最右位 Q0</small>
      </div>
      <div className="sheet-hist">
        {rows.map(({ i, bits }) => (
          <div className="sheet-bin" key={bits}>
            <b>{bits}</b>
            <div>
              {(b ? [a, b] : [a]).map((v, k) => (
                <div key={k} className={'sheet-metric ' + (k ? 'B' : 'A')}>
                  <div
                    className="sheet-track"
                    style={
                      {
                        '--w': metric(v.freq[i]),
                        '--ratio': Math.max(0, Math.min(1, v.freq[i])),
                        '--expect': metric(v.expected[i]),
                      } as CSSProperties
                    }
                    title={
                      (k ? 'B' : 'A') +
                      ' · ' +
                      bits +
                      '　预测 ' +
                      pct(v.expected[i], 3) +
                      '　频率 ' +
                      pct(v.freq[i], 3)
                    }
                  >
                    <i />
                    <em />
                  </div>
                  <div>
                    <strong>{pct(v.freq[i], 2)}</strong>
                    <span>{v.logical[i]} 次</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
function Counts({ a, b, all }: { a: Sheet; b?: Sheet; all: boolean }) {
  const d = b && compare(a, b)
  return (
    <div className="table-zone" tabIndex={0} role="region" aria-label="测量计数，可左右滚动">
      <table className="s-table data-sheet">
        <thead>
          <tr>
            <th>读数</th>
            {b ? (
              <>
                <th>A 计数</th>
                <th>B 计数</th>
                <th>A 频率</th>
                <th>B 频率</th>
                <th>差 B − A</th>
                <th>同时 95% 界</th>
              </>
            ) : (
              <>
                <th>理想</th>
                <th>设置预测</th>
                <th>计数</th>
                <th>频率</th>
                <th>逐项 Wilson 95% 区间</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {bins(a, b, all).map(({ bits, i }) => (
            <tr key={bits}>
              <th>{bits}</th>
              {b && d ? (
                <>
                  <td>{a.logical[i]}</td>
                  <td>{b.logical[i]}</td>
                  <td>{pct(a.freq[i], 2)}</td>
                  <td>{pct(b.freq[i], 2)}</td>
                  <td>{pct(d.rows[i].diff, 2)}</td>
                  <td>{d.duplicate ? '—' : pct(d.rows[i].lo, 2) + ' 至 ' + pct(d.rows[i].hi, 2)}</td>
                </>
              ) : (
                <>
                  <td>{pct(a.ideal[i], 3)}</td>
                  <td>{pct(a.expected[i], 3)}</td>
                  <td>{a.logical[i]}</td>
                  <td>{pct(a.freq[i], 3)}</td>
                  <td>
                    {wilson(a.logical[i], a.source.shots)
                      .map((x) => pct(x, 2))
                      .join(' 至 ')}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Metadata({ a, side }: { a: Sheet; side: string }) {
  return (
    <details className="receipt-detail">
      <summary>
        <CodeXml size={16} /> {side} · 位序、编译指令和原始计数 <ChevronDown size={14} />
      </summary>
      <div className="s-stack">
        <div className="s-duo">
          <div>
            <small>计数从左到右</small>
            <b>{orderFor(a)}</b>
          </div>
          <div>
            <small>逻辑轨 → 编译末端位置</small>
            <b>{mappingFor(a)}</b>
          </div>
        </div>
        <p>
          {noiseFor(a)}。
          {a.source.seed !== null
            ? '本地采样使用逻辑线路，伪随机种子为 ' +
              a.source.seed +
              '。下方 QCIS 是编译产物，不参与本地抽样。'
            : '原始计数按设备测量位串升序排列，图表按末端映射还原逻辑位序。'}
        </p>
        <div>
          <h3>原始计数</h3>
          <div className="raw-bins">
            {a.physical.map((v, i) => (
              <span key={i}>
                <b>{word(i, a.n)}</b>
                {v}
              </span>
            ))}
          </div>
        </div>
        <div>
          <h3>
            {a.type === 'score' ? '编排文本' : '双比特制备'} · {a.axis} 读出
          </h3>
          <pre
            className="saved-score"
            tabIndex={0}
            role="region"
            aria-label={side + ' · 逻辑门序，可滚动'}
          >
            {a.code || '未添加制备门'}
          </pre>
        </div>
        <Code text={a.qcis} file={'qits-' + side + '.qcis'} />
      </div>
    </details>
  )
}
function Notes({ a, ops }: { a: Sheet; ops: SheetActions }) {
  const [note, write] = useState(a.note)
  return (
    <section className="s-card note-card s-stack compact">
      <div className="s-between wrap">
        <h2>
          <FilePenLine size={17} />
          实验手记
        </h2>
        <small>仅在当前浏览器保存 · {note.length} / 1800</small>
      </div>
      <textarea
        aria-label="实验手记"
        maxLength={1800}
        rows={4}
        placeholder="我改变了什么？哪个读数支持或反驳我的判断？下次只改哪一个条件？"
        value={note}
        onChange={(e) => write(e.target.value)}
        onBlur={() => {
          if (note !== a.note) ops.record(a, note)
        }}
      />
      <div className="s-between wrap">
        <small>
          {a.note === note ? '已与当前记录同步，匿名导出默认不含手记。' : '失焦后保存到当前记录。'}
        </small>
        <button
          className="s-button"
          onClick={() => {
            ops.record(a, note)
            ops.notify('手记已写入本页记录。')
          }}
        >
          <Check size={14} />
          保存手记
        </button>
      </div>
    </section>
  )
}
function Export({ a, b, close }: { a: Sheet; b?: Sheet; close: () => void }) {
  const [notes, include] = useState(false)
  return (
    <Dialog title="导出实验" onClose={close}>
      <div className="s-stack">
        <Help>
          JSON
          可在另一台设备导入复算，保留线路、映射、计数及本地随机种子。导出文件不含任务编号、运行时间、账号和助教对话。
        </Help>
        {(b ? [a, b] : [a]).map((v, i) => (
          <button
            key={i}
            className="s-button"
            onClick={() =>
              download(
                'qits-' + (i ? 'B' : 'A') + '.json',
                JSON.stringify(reportOf(v), null, 2),
                'application/json',
              )
            }
          >
            <Download size={15} /> {i ? 'B' : 'A'} · {v.n} 轨 {v.axis} · 可复算 JSON
          </button>
        ))}
        <button
          className="s-button"
          onClick={() => download('qits-counts.csv', '\uFEFF' + sheetCSV(a, b), 'text/csv')}
        >
          <Download size={15} />
          全部位串 · 计数 CSV
        </button>
        <small>表格软件打开 CSV 时，将首列作为文本导入以保留前导零。</small>
        <PocketButton
          make={() => collectSheets(a, b)}
          caption={b ? '导出离线对照页' : '导出离线实验页'}
        />
        <small>HTML 可脱机播放线路、改测量基、复核原始计数。不含手记或账号信息。</small>
        {(a.note || b?.note) && (
          <label className="s-inline">
            <input type="checkbox" checked={notes} onChange={(e) => include(e.target.checked)} />在
            Markdown 中附上手记，导出前请检查隐私。
          </label>
        )}
        <button
          className="s-primary"
          onClick={() => download('qits-experiment.md', sheetMarkdown(a, b, notes), 'text/markdown')}
        >
          <Download size={15} />
          {b ? '两次对照' : '实验记录'} · Markdown
        </button>
      </div>
    </Dialog>
  )
}
export function SheetPanel({ a, b, ops, clear }: Props) {
  const [mode, view] = useState('graph'),
    [expanded, expand] = useState(false),
    [writing, write] = useState(false)
  const [message, set] = useState('')
  const d = useMemo(() => b && compare(a, b), [a, b])
  const peak = a.logical.indexOf(Math.max(...a.logical))
  return (
    <div className="s-stack sheet-detail">
      <section className="s-card sheet-body s-stack">
        <ViewTitle a={a} side="A" ops={ops} />
        {b && <ViewTitle a={b} side="B" ops={ops} />}
        {(a.imported || b?.imported) && (
          <Help alert>
            文件已通过格式和复算检查，所写的设备名称由文件声明。无法从导入数据独立确认来源。
          </Help>
        )}
        <div className="sheet-numbers">
          {d ? (
            <>
              <div>
                <small>实测频率差 TV</small>
                <b>
                  <Num v={d.tv} d={4} />
                </b>
              </div>
              <div>
                <small>预测分布差 TV</small>
                <b>
                  <Num v={d.expected} d={4} />
                </b>
              </div>
              <div>
                <small>最大差 · {word(d.largest.i, a.n)}</small>
                <b>{pct(d.largest.diff, 2)}</b>
              </div>
            </>
          ) : (
            <>
              <div>
                <small>读数最多</small>
                <b>{word(peak, a.n)}</b>
              </div>
              <div>
                <small>观测频率</small>
                <b>{pct(a.freq[peak], 2)}</b>
              </div>
              <div>
                <small>距预测 TV</small>
                <b>
                  <Num v={a.difference} d={4} />
                </b>
              </div>
            </>
          )}
        </div>
        {b?.type === 'score' && a.type === 'score' && (
          <div>
            <button className="s-link" onClick={() => ops.contrast(a.source.score, b.source.score)}>
              <ScanSearch size={16} />
              选基对照 · 找出最能区分 A 和 B 的测量
            </button>
          </div>
        )}
        {d && d.issues.length > 0 && (
          <Help alert>{d.issues.join('，')}。仅对齐逻辑位串做描述性比较，不据此归因。</Help>
        )}
        {a.forecast !== null && (
          <p>
            运行前预测同值率 {a.forecast}%，观测为 {pct(a.freq[0] + a.freq[3], 2)}。
          </p>
        )}
        <div className="s-between wrap">
          <div className="s-inline wrap">
            <h2>
              {b ? (
                <>
                  <GitCompareArrows size={17} />
                  双记录对照
                </>
              ) : (
                <>
                  <FlaskConical size={17} />
                  读出分布
                </>
              )}
            </h2>
            {b && (
              <button className="s-link" onClick={clear}>
                <X size={14} />
                结束对照
              </button>
            )}
          </div>
          <Segments
            label="记录展示"
            value={mode}
            set={view}
            choices={[
              ['graph', '分布图'],
              ['data', '计数表'],
            ]}
          />
        </div>
        {mode === 'graph' ? <Visual a={a} b={b} all={expanded} /> : <Counts a={a} b={b} all={expanded} />}
        {a.n > 3 && (
          <button className="s-link" onClick={() => expand(!expanded)}>
            <ListFilter size={15} />
            {expanded
              ? '只看主要 8 项'
              : '按最大频率或预测显示了 8 项，展开全部 ' + a.logical.length + ' 项'}
          </button>
        )}
        <small>
          {b
            ? d?.duplicate
              ? '可能是复用种子或相同记录，隐藏独立采样的频率差区间。'
              : '表中的差为 B 减 A。假定独立采样，对各读数应用 Hoeffding 界和并集界，给出同时 95% 保守界。'
            : '预测按设定的读出噪声计算，真实设备与理想分布对照。TV 为各项频率差绝对值之和的一半。表中为独立采样假设下的逐项 95% 区间。'}
        </small>
        <Metadata a={a} side="A" />
        {b && <Metadata a={b} side="B" />}
        <div className="s-between wrap sheet-tools">
          <button
            className="s-button"
            onClick={() => {
              try {
                const ok = verifyAgain(a) && (!b || verifyAgain(b))
                set(
                  ok
                    ? '复算通过。已核对线路、计数与位序，本地记录同时按原种子重放。云数据只检查自洽性。'
                    : '复算未通过，请检查记录。',
                )
              } catch {
                set('复算未通过。保留了原始数据。')
              }
            }}
          >
            <ClipboardCheck size={15} />
            复算核对
          </button>
          <div className="s-inline wrap">
            <button className="s-button" onClick={() => window.print()}>
              <Printer size={15} />
              打印
            </button>
            <button className="s-primary" onClick={() => write(true)}>
              <Download size={15} />
              导出实验
            </button>
          </div>
        </div>
        {message && (
          <div role="status">
            <Help>{message}</Help>
          </div>
        )}
      </section>
      {!a.example && <Notes key={a.source.id} a={a} ops={ops} />}
      {writing && <Export a={a} b={b} close={() => write(false)} />}
    </div>
  )
}
