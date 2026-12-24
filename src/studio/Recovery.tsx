import { useMemo, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Download, FileSpreadsheet, FileUp, Trash2 } from 'lucide-react'
import { measured, permute } from '../composer/compiler.ts'
import { word } from '../composer/score.ts'
import { shotsList } from '../lab/engine.ts'
import {
  checkRequest,
  fromCompiled,
  hasOpenRequest,
  readReceipt,
  receipt,
  receiptInfo,
  recover,
  keepTickets,
  type Request,
  type Ticket,
  type Table,
} from '../lab/recovery.ts'
import { scoreSheet, pairSheet, sameObservation, orderFor, shortAt, type Sheet } from '../lab/notebook.ts'
import { Code, Dialog, Help, Tag, download } from './parts.tsx'
import type { RollState } from '../composer/session.ts'
import type { StudioState } from '../lab/workspace.ts'

type Props = {
  r: RollState
  s: StudioState
  close: () => void
  existing: Sheet[]
  locate: (x: Sheet) => void
  accept: (x: Sheet, ticket?: string) => void
}
type Origin = { request: Request; compiled?: unknown }
const label = (req: Request) =>
  ('score' in req ? '编排 · ' + req.score.n + ' 轨' : '双比特') + ' · ' + req.shots + ' 次'
const stamp = (item: Ticket) => shortAt(item.savedAt) + ' · ' + label(item.request)
function TablePreview({ sheet }: { sheet: Sheet }) {
  const order = measured(sheet.path)
  const positions = sheet.mapping.map((q) => order.indexOf(q))
  const data = sheet.logical.map((v, i) => ({ v, i, k: permute(i, positions) })).filter((x) => x.v !== 0)
  return (
    <div className="s-stack compact">
      <div className="s-inline wrap">
        <Tag kind="teal">
          <CheckCircle2 size={14} /> 已核对列号和行数
        </Tag>
        <Tag>{sheet.axis}</Tag>
        <Tag kind="amber">导入声明</Tag>
      </div>
      <small>物理位从左至右为 {orderFor(sheet)}，逻辑位最右端为 Q0。只列出非零项。</small>
      <div className="recovery-scroll" role="region" aria-label="物理位与逻辑位逐项对应" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>物理读数</th>
              <th>逻辑读数</th>
              <th>次数</th>
            </tr>
          </thead>
          <tbody>
            {data.map(({ k, v, i }) => (
              <tr key={i}>
                <td>{word(k, sheet.n)}</td>
                <td>{word(i, sheet.n)}</td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function Recovery({ s, r, close, accept, existing, locate }: Props) {
  const tickets = useMemo<Ticket[]>(
    () =>
      [...(s.w.tickets ?? []), ...(r.data.tickets ?? [])].sort((a, b) =>
        b.savedAt.localeCompare(a.savedAt),
      ),
    [s.w.tickets, r.data.tickets],
  )
  const [source, choose] = useState<Origin | undefined>(() =>
    tickets.length ? { request: tickets[0].request } : undefined,
  )
  const [table, show] = useState<Table>()
  const [error, warn] = useState(''),
    [busy, wait] = useState(false),
    [checked, check] = useState(false)
  const [drop, confirm] = useState(false)
  const [repeat, allow] = useState('')
  const draft = useRef<HTMLInputElement>(null),
    file = useRef<HTMLInputElement>(null)
  const task = source?.request
  const info = useMemo(() => (task && checkRequest(task) ? receiptInfo(task) : null), [task])
  const local = tickets.find((v) => v.request.id === task?.id)
  const record = useMemo(() => {
    if (!task || !table) return null
    try {
      const row = recover(task, table)
      const sheet =
        'raw' in row
          ? scoreSheet({ r: row, note: '', imported: true })
          : pairSheet({ t: row, imported: true, note: '', forecast: null })
      return { sheet }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [task, table])
  function clear(item?: Origin) {
    choose(item)
    show(undefined)
    warn('')
    confirm(false)
    check(false)
  }
  function remove() {
    if (!local) return
    const id = local.request.id
    if ('score' in local.request)
      r.update({ tickets: r.data.tickets?.filter((t) => t.request.id !== id) })
    else s.update({ tickets: s.w.tickets?.filter((t) => t.request.id !== id) })
    const next = tickets.find((t) => t.request.id !== id)
    clear(next ? { request: next.request } : undefined)
  }
  async function input(f: File, kind: 'program' | 'xlsx') {
    if (busy) return
    wait(true)
    warn('')
    check(false)
    show(undefined)
    confirm(false)
    try {
      if (kind === 'program') {
        choose(undefined)
        if (f.size > 240000) throw Error('请选择 240 KB 以内的编译 JSON 或底稿 JSON。')
        const data = JSON.parse(await f.text())
        if (data?.format === 'qits.compiled.1') {
          choose({ request: fromCompiled(data, 512), compiled: data })
        } else choose({ request: readReceipt(data) })
      } else {
        const { readWorkbook } = await import('../lab/tianyanXlsx.ts')
        show(await readWorkbook(f))
      }
    } catch (e) {
      warn(e instanceof SyntaxError ? '底稿文件不是有效的 JSON。' : (e as Error).message)
    } finally {
      wait(false)
    }
  }
  function save() {
    if (!checked || !record?.sheet || busy || !unique || waiting || locked) return
    accept(record.sheet, local?.request.id)
    close()
  }
  const sheet = record?.sheet
  const same = sheet ? existing.find((x) => sameObservation(x, sheet)) : undefined
  const unique = !same || repeat === sheet?.source.id
  const waiting = !!task && hasOpenRequest(task, [s.w.pending?.request, r.data.pending])
  const locked = task && ('score' in task ? r.blocked : s.blocked)
  return (
    <Dialog wide title="天衍 176 · 补录真机结果" onClose={close}>
      <div className="s-stack recover">
        <p>任务已在平台完成，但浏览器没收到结果时，在这里补回计数。文件留在浏览器，不发起提交或结算。</p>
        <section className="recovery-step s-stack compact">
          <h3>
            <span>1</span> 核对当时提交的线路
          </h3>
          {tickets.length > 0 && (
            <label className="s-field">
              等待核对的底稿
              <select
                disabled={busy}
                value={local?.request.id ?? ''}
                onChange={(e) => {
                  const item = tickets.find((t) => t.request.id === e.target.value)
                  clear(item ? { request: item.request } : undefined)
                }}
              >
                <option value="">选用外部底稿</option>
                {tickets.map((t) => (
                  <option value={t.request.id} key={t.request.id}>
                    {stamp(t)}
                  </option>
                ))}
              </select>
              <small>
                显示转入补录的本机时间。编排台和双比特各保留最近 {keepTickets} 份。底稿不代表已执行。
              </small>
            </label>
          )}
          <div className="s-inline wrap">
            <button className="s-button" disabled={busy} onClick={() => draft.current?.click()}>
              <FileUp size={16} />
              读取线路 JSON
            </button>
            <input
              ref={draft}
              hidden
              type="file"
              aria-label="补录线路 JSON"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void input(f, 'program')
                e.target.value = ''
              }}
            />
            {task && info && (
              <button
                className="s-link"
                onClick={() =>
                  download(
                    'qits-submission.json',
                    JSON.stringify(receipt(task), null, 2),
                    'application/json',
                  )
                }
              >
                <Download size={15} />
                导出底稿
              </button>
            )}
            {local && !drop && (
              <button className="s-link danger" disabled={busy || locked} onClick={() => confirm(true)}>
                <Trash2 size={14} />
                移除底稿
              </button>
            )}
          </div>
          {drop && (
            <div className="s-between wrap">
              <p>只移除当前本机底稿。平台任务不受影响。</p>
              <div className="s-inline">
                <button className="s-button" onClick={() => confirm(false)}>
                  保留
                </button>
                <button className="s-link danger" disabled={busy || locked} onClick={remove}>
                  确认移除底稿
                </button>
              </div>
            </div>
          )}
          {!task ? (
            <small>可选择「编译检查 → 176 真机 → 展开 QCIS → 含映射 JSON」，或从这里导出的底稿。</small>
          ) : !info ? (
            <Help alert>底稿未通过线路复算。请重新选择有效的底稿文件。</Help>
          ) : (
            <>
              <div className="s-between wrap">
                <b>{label(task)}</b>
                {!!source?.compiled && (
                  <label>
                    原采样数{' '}
                    <select
                      value={task.shots}
                      disabled={busy}
                      onChange={(e) => {
                        const request = fromCompiled(source.compiled, +e.target.value)
                        choose({ request, compiled: source.compiled })
                        check(false)
                      }}
                    >
                      {shotsList.map((n) => (
                        <option key={n} value={n}>
                          {n} 次
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <small>逻辑输出　{info?.readout.map((q, i) => 'Q' + i + ' → Q' + q).join('，')}</small>
              <details className="receipt-detail">
                <summary>查看原生门与测量指令</summary>
                <Code text={info!.qcis} />
              </details>
            </>
          )}
        </section>
        <section className="recovery-step s-stack compact">
          <h3>
            <span>2</span> 从原始工作簿恢复计数
          </h3>
          <p>
            在天衍任务详情下载 XLSX。只读第一张 statusResult 的逐次 0 和 1，忽略校正后概率。文件上限 2
            MB。
          </p>
          <div className="s-inline wrap">
            <button className="s-button" disabled={busy || !info} onClick={() => file.current?.click()}>
              <FileSpreadsheet size={16} />
              读取原始 XLSX
            </button>
            <input
              ref={file}
              hidden
              type="file"
              aria-label="天衍原始 XLSX"
              accept=".xlsx"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void input(f, 'xlsx')
                e.target.value = ''
              }}
            />
            {table && (
              <small>
                原始列 {table.columns.map((q) => 'Q' + q).join(' · ')}　{table.shots} 行
              </small>
            )}
            {busy && <small role="status">正在本机核对…</small>}
          </div>
          {(error || record?.error) && (
            <div role="alert">
              <Help alert>{error || record?.error}</Help>
            </div>
          )}
          {sheet && <TablePreview sheet={sheet} />}
        </section>
        {waiting && (
          <Help alert>
            本机正在回读相同线路、输出映射和采样数的真机任务。现在只能预览，请等回读结束。成功后计数会自动加入实验簿。
          </Help>
        )}
        {sheet && !waiting && (
          <div className="s-stack compact">
            <Help alert>
              工作簿不含完整线路。不同任务可能使用相同的物理位和采样数。请在平台核对指令、时间与下载来源。本机仅能复算格式、位序和计数。
            </Help>
            {same && (
              <div className="s-stack compact">
                <Help alert>
                  实验簿里已有相同 QCIS、输出映射和原始计数的记录。重复导入会让同一份数据被使用两次。
                </Help>
                <button
                  className="s-link"
                  onClick={() => {
                    locate(same)
                    close()
                  }}
                >
                  查看已有记录 · {shortAt(same.source.at)} <ArrowRight size={14} />
                </button>
                <label className="recovery-confirm">
                  <input
                    type="checkbox"
                    checked={unique}
                    onChange={(e) => allow(e.target.checked ? sheet.source.id : '')}
                  />
                  来自独立执行的另一次任务，仍要保存。
                </label>
              </div>
            )}
            <label className="recovery-confirm">
              <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />
              我已核对平台任务，确认这份工作簿来自上面的线路。
            </label>
            {locked && <Help alert>当前浏览器存档不可写。请先导出实验记录。</Help>}
          </div>
        )}
        <div className="s-between wrap">
          <button className="s-button" onClick={close}>
            返回实验簿
          </button>
          <button
            className="s-primary"
            disabled={!sheet || !checked || busy || locked || !unique || waiting}
            onClick={save}
          >
            作为导入记录保存 <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </Dialog>
  )
}
