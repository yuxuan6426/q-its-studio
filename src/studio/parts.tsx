import { explain, PersonalError } from '../ai/session.ts'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  Info,
  LoaderCircle,
  Send,
  X,
  TriangleAlert,
} from 'lucide-react'
import { AssistantIcon } from './icons.tsx'
import { Dialog } from '../components/Common.tsx'
import { type StudioState } from '../lab/workspace.ts'
import {
  axesName,
  axisName,
  labels,
  normalize,
  corr,
  ideal,
  pct,
  total,
  compile,
  wireOrder,
  parsePrep,
  nativeLine,
  design,
  type Cells,
  type Axis,
  type Axes,
  type Design,
  type Pair,
} from '../lab/engine.ts'
import { platforms } from '../lab/runs.ts'
import { actions, fallback, validQuestion, type Message, type Context } from '../lab/guide.ts'
import { countId, fromSource, pairName, type Source } from '../lab/evidence.ts'
export { Dialog }
export function download(name: string, value: string | ArrayBuffer, mime = 'text/plain') {
  const link = document.createElement('a'),
    url = URL.createObjectURL(
      new Blob([value], { type: typeof value === 'string' ? mime + ';charset=utf-8' : mime }),
    )
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}
export function Num({ v, d = 3 }: { v: number; d?: number }) {
  return <>{(Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d).replace('-', '−')}</>
}
export function Tag({ children, kind = '' }: { children: ReactNode; kind?: string }) {
  return <span className={'s-tag ' + kind}>{children}</span>
}
export function Heading({
  kicker,
  title,
  detail,
  children,
}: {
  kicker: string
  title: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <div className="s-heading">
      <div>
        <div className="s-kicker">{kicker}</div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </div>
  )
}
export function Help({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <div className={'s-help' + (alert ? ' caution' : '')}>
      {alert ? <TriangleAlert size={17} /> : <Info size={17} />}
      <div>{children}</div>
    </div>
  )
}
export function Segments<T extends string | number>({
  choices,
  value,
  set,
  label,
}: {
  choices: readonly (readonly [T, ReactNode])[]
  value: T
  set: (x: T) => void
  label: string
}) {
  return (
    <div className="s-segments" role="group" aria-label={label}>
      {choices.map(([k, n]) => (
        <button key={k} aria-pressed={k === value} onClick={() => set(k)}>
          {n}
        </button>
      ))}
    </div>
  )
}
export function AxisControl({ v, set }: { v: Axes; set: (v: Axes) => void }) {
  const [expanded, expand] = useState(false)
  function alter(i: number, x: Axis) {
    set(i === 0 ? [x, v[1]] : [v[0], x])
  }
  return (
    <div className="s-axes">
      <div className="s-between">
        <h3>测量方向</h3>
        <button className="s-link" onClick={() => expand(!expanded)} aria-expanded={expanded}>
          {expanded ? '收起角度' : '自定角度'} <ChevronDown size={14} />
        </button>
      </div>
      {[1, 0].map((i) => (
        <div className="axis-row" key={i}>
          <div className="axis-label">
            Q{1 - i}
            <small>{i ? '右位' : '左位'}</small>
          </div>
          <div className="axis-pills" role="group" aria-label={'Q' + (1 - i) + ' 测量基'}>
            {([0, 90, 'Y'] as Axis[]).map((x) => (
              <button
                key={String(x)}
                aria-label={'Q' + (1 - i) + ' 测 ' + axisName(x)}
                aria-pressed={x === v[i]}
                onClick={() => alter(i, x)}
              >
                {axisName(x)}
              </button>
            ))}
          </div>
          <strong>{axisName(v[i])}</strong>
          {expanded && (
            <label>
              <span>XZ 平面</span>
              <input
                type="range"
                min="-180"
                max="180"
                step="1"
                value={typeof v[i] === 'number' ? v[i] : 0}
                aria-label={'Q' + (1 - i) + ' 极角'}
                onChange={(e) => alter(i, +e.target.value)}
              />
              <span>{v[i] === 'Y' ? '轴外' : v[i] + '°'}</span>
            </label>
          )}
        </div>
      ))}
    </div>
  )
}
export function Bars({
  target,
  counts,
  label = '实测',
  compare,
}: {
  target: Cells
  counts?: Cells | null
  label?: string
  compare?: Cells | null
}) {
  const raw = counts ? normalize(counts) : null
  const other = compare ? normalize(compare) : null
  return (
    <div className={'dist' + (raw && other ? ' triple' : '')}>
      <div className="s-legend">
        <span>
          <i />
          理想概率
        </span>
        {other && (
          <span>
            <i className="amber" />
            含噪预期
          </span>
        )}
        {raw && (
          <span>
            <i className="aqua" />
            {label}
          </span>
        )}
      </div>
      <div className="dist-body">
        <div className="dist-scale" aria-hidden="true">
          {[100, 75, 50, 25, 0].map((n) => (
            <span style={{ bottom: n + '%' }} key={n}>
              {n}%
            </span>
          ))}
        </div>
        {labels.map((l, i) => (
          <div className="dist-col" key={l}>
            <div className="dist-bars">
              {[target, other, raw].map(
                (p, j) =>
                  p && (
                    <div
                      key={j}
                      className={'stem v' + j}
                      style={
                        {
                          '--rate': pct(p[i], 4),
                          '--ratio': Math.max(0, Math.min(1, p[i])),
                        } as CSSProperties
                      }
                      title={l + ' · ' + pct(p[i], 3)}
                    >
                      <span className="stem-fill" aria-hidden="true" />
                      <span className="stem-cap">
                        <b>{pct(p[i], Math.abs(p[i] * 100 - Math.round(p[i] * 100)) < 1e-7 ? 0 : 1)}</b>
                      </span>
                    </div>
                  ),
              )}
            </div>
            <span className="dist-bit">{l}</span>
            {counts && <span className="dist-count">{counts[i]} 次</span>}
          </div>
        ))}
      </div>
    </div>
  )
}
export function CountTable({ counts, target }: { counts: Cells; target: Cells }) {
  return (
    <table className="s-table">
      <thead>
        <tr>
          <th>读数</th>
          <th>次数</th>
          <th>频率</th>
          <th>理想概率</th>
          <th>偏差</th>
        </tr>
      </thead>
      <tbody>
        {labels.map((word, i) => (
          <tr key={word}>
            <th>{word}</th>
            <td>{counts[i]}</td>
            <td>{pct(counts[i] / total(counts), 2)}</td>
            <td>{pct(target[i], 2)}</td>
            <td>{pct(counts[i] / total(counts) - target[i], 2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
export function Code({ text, file = 'qits.qcis' }: { text: string; file?: string }) {
  const [status, change] = useState<'ready' | 'copied' | 'manual'>('ready')
  const code = useRef<HTMLPreElement>(null)
  useEffect(() => change('ready'), [text])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      if (code.current?.textContent === text) change('copied')
    } catch {
      const el = code.current
      if (!el || el.textContent !== text) return
      change('manual')
      el.focus({ preventScroll: true })
      const range = document.createRange()
      range.selectNodeContents(el)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
  }
  return (
    <div className="s-code">
      <div className="s-between">
        <span>QCIS</span>
        <div className="s-inline">
          <button onClick={copy}>
            {status === 'copied' ? <Check size={14} /> : <Copy size={14} />}{' '}
            {status === 'copied' ? '已复制' : status === 'manual' ? '重试复制' : '复制'}
          </button>
          <button onClick={() => download(file, text + '\n')}>
            <Download size={14} /> 下载
          </button>
        </div>
      </div>
      {status === 'manual' && (
        <div className="manual-copy" role="status">
          无法写入剪贴板，线路文字已选中。请使用系统复制或下载文件。
        </div>
      )}
      <pre ref={code} tabIndex={0} role="region" aria-label={file + ' · QCIS 指令，可滚动'}>
        {text}
      </pre>
    </div>
  )
}
export function TextEditor({
  d,
  pair = wireOrder,
  save,
  close,
}: {
  d: Design
  pair?: Pair
  save: (d: Design) => void
  close: () => void
}) {
  const [tab, change] = useState<'read' | 'edit'>('read')
  const [text, write] = useState(d.gates.map((g) => nativeLine(g)).join('\n'))
  const [error, warning] = useState('')
  return (
    <Dialog title="线路与原生门" onClose={close}>
      <div className="s-stack">
        <Segments
          label="线路文本"
          value={tab}
          set={change}
          choices={[
            ['read', '完整 QCIS'],
            ['edit', '编辑制备门'],
          ]}
        />
        {tab === 'read' ? (
          <>
            <p>
              物理映射 {pairName(pair)}。已加入 {axesName(d.axes)}{' '}
              基变换与测量。导出时空闲位会补一对相消门。
            </p>
            <Code text={compile(d, pair)} />
          </>
        ) : (
          <>
            <label className="s-field">
              制备部分 · 逻辑位 Q0 和 Q1
              <textarea
                spellCheck={false}
                value={text}
                rows={8}
                onChange={(e) => {
                  write(e.target.value)
                  warning('')
                }}
              />
            </label>
            <p>
              每行一个门。支持 Y2P、Y2M、X2P、X2M、CZ 和 RZ，RZ 输入弧度，如{' '}
              <code>RZ Q0 1.570796326795</code>。最多 24 个制备门，测量基单独设置。
            </p>
            {error && <Help alert>{error}</Help>}
            <button
              className="s-primary"
              onClick={() => {
                try {
                  save(design(parsePrep(text), d.axes))
                  close()
                } catch (e) {
                  warning((e as Error).message)
                }
              }}
            >
              应用到工坊 <ArrowRight size={17} />
            </button>
          </>
        )}
      </div>
    </Dialog>
  )
}
export function SourceDetails({
  e,
  studio,
  close,
}: {
  e: Source
  studio: StudioState
  close: () => void
}) {
  const { row, batch: b } = e
  return (
    <Dialog title="原始记录" onClose={close} wide>
      <div className="s-stack">
        <div className="s-inline wrap">
          <Tag kind={b.backend === 'tianyan176' ? 'teal' : ''}>{platforms[b.backend]}</Tag>
          <b>{row.key}</b>
          <span>
            {pairName(b.pair)} · {b.shots} 次
          </span>
        </div>
        <CountTable counts={row.counts} target={ideal(fromSource(e))} />
        <p>
          显示顺序为 Q{b.pair[1]}、Q{b.pair[0]}。读出矫正关闭。
          {b.readout && '仿真读出翻转 P(1|0)、P(0|1) 分别为 Q0 的 4%、12% 和 Q1 的 6%、16%。'}
        </p>
        <div className="s-duo">
          <div>
            <small>批次提交时间（UTC+8）</small>
            <b>{b.submitted.slice(0, 19).replace('T', ' ')}</b>
          </div>
          <div>
            <small>批次回读时间（UTC+8）</small>
            <b>{b.received.slice(0, 19).replace('T', ' ')}</b>
          </div>
        </div>
        <Code text={row.qcis} />
        <div className="s-between wrap">
          <button
            className="s-button"
            onClick={() =>
              download(
                'qits-row.json',
                JSON.stringify({ ...b, entries: [row] }, null, 2),
                'application/json',
              )
            }
          >
            <Download size={16} /> 记录 JSON
          </button>
          <button
            className="s-primary"
            onClick={() => {
              studio.load(fromSource(e), countId(e), { shots: b.shots })
              close()
            }}
          >
            载入工坊 <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </Dialog>
  )
}
export function Guide({ ctx, studio, close }: { ctx: Context; studio: StudioState; close: () => void }) {
  const [log, setLog] = useState<Array<{ user: string; msg: Message }>>([]),
    [text, write] = useState(''),
    [busy, setBusy] = useState(false),
    [alert, warn] = useState('')
  const control = useRef<AbortController | null>(null),
    end = useRef<HTMLDivElement>(null)
  useEffect(
    () => () => {
      control.current?.abort()
    },
    [],
  )
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [log, busy])
  const ask = async (question: string) => {
    if (busy) return
    if (!validQuestion(question)) {
      warn('请写 1 至 320 字的实验问题，去掉个人信息、链接、访问凭据或代码块。')
      return
    }
    warn('')
    write('')
    setBusy(true)
    const history = log.slice(-3).map((x) => x.user)
    const q = { ...ctx, question, history }
    const c = new AbortController()
    control.current = c
    let msg = fallback(q)
    try {
      if (studio.caps.model) {
        msg = (await explain(q, AbortSignal.any([c.signal, AbortSignal.timeout(25000)]))) ?? msg
      }
    } catch (error) {
      if (!c.signal.aborted && error instanceof PersonalError) warn(error.message + ' 本轮使用本地规则。')
    }
    if (studio.siteCaps.public && studio.modelChoice.mode === 'shared' && studio.caps.model)
      studio.refresh()
    if (!c.signal.aborted) setLog((list) => [...list, { user: question, msg }])
    setBusy(false)
  }
  const choices = actions(ctx.spec.d)
  return (
    <Dialog title="实验助教" onClose={close} wide>
      <div className="assistant-body s-stack">
        <div className="guide-facts">
          <div>
            <AssistantIcon size={18} />
            <b>当前线路 · {axesName(ctx.spec.d.axes)}</b>
          </div>
          <p>
            理想关联 <Num v={corr(ideal(ctx.spec.d))} />　
            {ctx.counts ? (
              <>
                {platforms[ctx.spec.backend]} {ctx.archiveId ? '归档 ' : ''} <Num v={corr(ctx.counts)} />
                （{total(ctx.counts)} 次）
              </>
            ) : (
              '暂未加载测量记录'
            )}
          </p>
        </div>
        {!log.length && (
          <>
            <p>你可以问具体的门序、采样偏差或下一步实验。每个建议都能载入工坊，先预览再决定是否运行。</p>
            <div className="s-inline wrap">
              {[
                ctx.counts ? '交换左右位能消除偏差吗？' : '这张图能证明纠缠吗？',
                '给我一条反例线路',
                '哪个门影响了相位？',
              ].map((q) => (
                <button className="s-button" key={q} disabled={busy} onClick={() => ask(q)}>
                  {q}
                </button>
              ))}
            </div>
          </>
        )}
        {log.map(({ user, msg }, i) => {
          const next = choices.find((x) => x.key === msg.action)
          return (
            <article className="turn" key={i}>
              <div className="user-msg">{user}</div>
              <Tag>{msg.source === 'model' ? '大模型 · 解释建议' : '本地 · 探究提示'}</Tag>
              <p>{msg.answer}</p>
              <p>{msg.question}</p>
              {next && (
                <div className="action-preview">
                  <div>
                    <b>{next.title}</b>
                    <small>
                      程序复算 · 理想关联 <Num v={corr(ideal(next.d))} />
                    </small>
                  </div>
                  <button
                    className="s-button"
                    onClick={() => {
                      studio.load(next.d)
                      close()
                    }}
                  >
                    载入对照 <ArrowRight size={15} />
                  </button>
                </div>
              )}
            </article>
          )
        })}
        {busy && (
          <div role="status" className="s-inline">
            <LoaderCircle className="spinning" size={17} /> 正在核对线路与计数…{' '}
            <button className="s-link" onClick={() => control.current?.abort()}>
              取消
            </button>
          </div>
        )}
        <div ref={end} />
        <form
          onSubmit={(e) => {
            e.preventDefault()
            ask(text.trim())
          }}
          className="ask-box"
        >
          <textarea
            rows={2}
            aria-label="实验问题"
            placeholder="输入关于这条线路的问题…"
            disabled={busy}
            maxLength={320}
            value={text}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(text.trim())
              }
            }}
          />
          <button className="s-primary" disabled={!text.trim() || busy} aria-label="发送问题">
            <Send size={18} />
          </button>
        </form>
        {alert && <Help alert>{alert}</Help>}
        <small>
          {studio.caps.model
            ? '提交会把本轮及最近三条问题、当前线路和可见计数发到当前选择的大模型开放平台。不要输入个人信息。回答可能有误，以复算为准。'
            : '当前使用离线提示，不会发出模型请求。'}{' '}
          关闭即清除对话。
        </small>
      </div>
    </Dialog>
  )
}
export function Dismiss({ children, close }: { children: ReactNode; close: () => void }) {
  return (
    <div className="s-inline s-dismiss" role="status">
      {children}
      <button aria-label="关闭提示" onClick={close}>
        <X size={16} />
      </button>
    </div>
  )
}
