import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, CirclePlus, ClipboardCopy, Download, Save, Trash2, Upload } from 'lucide-react'
import { projectFile, readProject, settingsFrom, type Settings } from '../../composer/project.ts'
import { mixes } from '../../composer/music.ts'
import type { RollState } from '../../composer/session.ts'
import { presets } from '../../composer/targets.ts'
import { qasm, readText, textScore } from '../../composer/text.ts'
import { asKey, counts, linked, validScore, type Score } from '../../composer/score.ts'
import { Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import { PocketButton } from '../PocketButton.tsx'
import { Form } from '../research/shared.tsx'
import { swatch } from './Stage.tsx'
type Props = { r: RollState; close: () => void }
export function nameOfScore(s: Score) {
  return presets.find((p) => asKey(p.make()) === asKey(s))?.name ?? '自由编排'
}
export function Thumb({ s }: { s: Score }) {
  const n = Math.max(...s.notes.map((t) => t.at + 1), 5)
  const y = (i: number) => 22 + (i - (s.n - 1) / 2) * Math.min(16, 33 / Math.max(s.n - 1, 1))
  return (
    <svg className="sheet-thumb" width="145" height="46" viewBox="0 0 145 46" aria-hidden="true">
      {s.axes.map((_, i) => (
        <path key={i} d={'M3 ' + y(i) + 'H142'} stroke="#c8d3e9" strokeWidth="1.3" />
      ))}
      {s.notes.map((g, i) => {
        const x = 10 + (g.at * 122) / n
        return (
          <g key={i} className={swatch(g.op)}>
            {linked(g.op) && g.to >= 0 ? (
              <>
                <path d={'M' + x + ' ' + y(g.q) + 'V' + y(g.to)} stroke="var(--key)" strokeWidth="2" />
                <circle cx={x} cy={y(g.q)} r={3} fill="var(--key)" />
                <circle cx={x} cy={y(g.to)} r={4} stroke="var(--key)" strokeWidth="2" fill="#fff" />
              </>
            ) : (
              <rect x={x - 5} y={y(g.q) - 5} width="10" height="10" rx="3" fill="var(--key)" />
            )}
          </g>
        )
      })}
    </svg>
  )
}
export function editName(r: RollState) {
  return (
    r.versions.find((v) => v.score.steps === r.data.score.steps && asKey(v.score) === asKey(r.data.score))
      ?.name ?? nameOfScore(r.data.score)
  )
}
export function Library({ r, close, init = 'examples' }: Props & { init?: string }) {
  const [tab, page] = useState(init),
    [name, title] = useState(editName(r))
  const [error, warn] = useState(''),
    [confirm, remove] = useState('')
  const historyFocus = useRef<HTMLButtonElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const shelf = useRef<HTMLDivElement>(null),
    saveHere = useRef<HTMLButtonElement>(null),
    field = useRef<HTMLInputElement>(null)
  const after = useRef<{ row: number; action: 'version' | 'edit' | 'cancel' | 'remove' } | null>(null)
  useLayoutEffect(() => {
    const target = after.current
    if (!target) return
    after.current = null
    if (target.action === 'edit') {
      field.current?.focus()
      field.current?.select()
      return
    }
    const row = shelf.current?.children[Math.max(0, Math.min(r.versions.length - 1, target.row))]
    const selector =
      target.action === 'cancel'
        ? '.version-cancel'
        : target.action === 'remove'
          ? '.version-remove'
          : '.version-open'
    const focus = row?.querySelector<HTMLButtonElement>(selector) ?? saveHere.current
    focus?.focus()
  }, [tab, r.versions, confirm])
  function use(s: Score, settings?: Settings) {
    r.cancel()
    r.adopt(s, settings, true)
    close()
  }
  function exportFile(s: Score, settings?: Settings) {
    download('qits-score.json', JSON.stringify(projectFile(s, settings), null, 2), 'application/json')
  }
  async function restore(blob: File) {
    try {
      if (blob.size > 36000) throw Error('文件过大，请使用编排台导出的谱面。')
      const text = await blob.text()
      if (!text.trim().startsWith('{')) {
        use(readText(text))
        return
      }
      const obj = readProject(JSON.parse(text))
      use(obj.score, obj.settings)
    } catch (e) {
      warn(e instanceof SyntaxError ? '文件不是有效的谱面。' : (e as Error).message)
    }
  }
  return (
    <Dialog title="选择谱面" wide onClose={close}>
      <div className="s-stack">
        {r.mission && tab !== 'save' && (
          <Help>闯关中载入预设、作品或文件，会记录为辅助完成。手动编辑门和代码仍可独立完成。</Help>
        )}
        <Segments
          value={tab}
          set={(v) => {
            remove('')
            warn('')
            page(v)
          }}
          label="谱面来源"
          choices={[
            ['examples', '起始谱面'],
            ['shelf', '作品架 · ' + r.versions.length],
            ['save', '保存与导出'],
          ]}
        />
        {tab === 'examples' ? (
          <div className="preset-album">
            {presets.map((item, i) => {
              const s = item.make()
              return (
                <button key={i} onClick={() => use(s)}>
                  <div>
                    <Thumb s={s} />
                    <small>{s.n} 轨</small>
                  </div>
                  <b>{item.name}</b>
                  <small>{item.detail}</small>
                </button>
              )
            })}
          </div>
        ) : tab === 'shelf' ? (
          <>
            {r.versions.length === 0 ? (
              <Help>
                还没有保存的作品。正在编辑的谱面会随修改保存在此浏览器，想保留多个版本时点击「保存」。
              </Help>
            ) : (
              <div ref={shelf} className="version-shelf">
                {r.versions.map((x, row) => (
                  <div className="s-between wrap" key={x.id}>
                    <button className="s-inline version-open" onClick={() => use(x.score, x.settings)}>
                      <Thumb s={x.score} />
                      <span>
                        <b>{x.name}</b>
                        <small>
                          {x.score.n} 轨 · {x.score.steps} 拍 · {x.score.notes.length} 个门
                          {x.settings
                            ? ` · ${x.settings.bpm} BPM · ${mixes[x.settings.mix]}${x.settings.objective ? ' · 有目标' : ''}`
                            : ''}
                          　{new Date(x.at).toLocaleString()}
                        </small>
                      </span>
                    </button>
                    <div className="s-inline">
                      {confirm === x.id ? (
                        <>
                          <button
                            className="s-link danger"
                            onClick={() => {
                              after.current = { row, action: 'version' }
                              r.update({ versions: r.versions.filter((v) => v.id !== x.id) })
                              remove('')
                            }}
                          >
                            确认删除
                          </button>
                          <button
                            className="s-link version-cancel"
                            onClick={() => {
                              after.current = { row, action: 'remove' }
                              remove('')
                            }}
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            aria-label={'导出 ' + x.name}
                            className="s-icon"
                            onClick={() => exportFile(x.score, x.settings)}
                          >
                            <Download size={16} />
                          </button>
                          <button
                            aria-label={'删除 ' + x.name}
                            className="s-icon version-remove"
                            onClick={() => {
                              after.current = { row, action: 'cancel' }
                              remove(x.id)
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                          <button className="s-link" onClick={() => use(x.score, x.settings)}>
                            载入 <ArrowRight size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {(r.data.history ?? []).length > 0 && (
              <details
                className="receipt-detail draft-restore"
                onToggle={(e) => {
                  if (!e.currentTarget.open && confirm === 'history') remove('')
                }}
              >
                <summary>载入前的草稿 · {r.data.history!.length}</summary>
                <p>
                  从别处载入谱面时，在本机保留最近 5
                  份自由原稿和当时的听谱、目标设置。与已命名作品分开存放。
                </p>
                <div className="restore-cards">
                  {r.data.history!.map((x, i) => (
                    <div className="s-between wrap" key={x.id}>
                      <button className="s-inline" onClick={() => use(x.score, x.settings)}>
                        <Thumb s={x.score} />
                        <span>
                          <b>{i ? '草稿 ' + (i + 1) : '上一次载入前'}</b>
                          <small>
                            {x.score.n} 轨 · {x.score.notes.length} 个门 · {x.settings.bpm} BPM
                            {x.settings.objective ? ' · 有目标' : ''}　{new Date(x.at).toLocaleString()}
                          </small>
                        </span>
                      </button>
                      <div className="s-inline">
                        <button
                          className="s-icon"
                          aria-label={'导出原稿 ' + (i + 1)}
                          onClick={() => exportFile(x.score, x.settings)}
                        >
                          <Download size={15} />
                        </button>
                        <button className="s-link" onClick={() => use(x.score, x.settings)}>
                          恢复草稿 {i + 1} <ArrowRight size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                {confirm === 'history' ? (
                  <div className="s-inline wrap">
                    <button
                      ref={historyFocus}
                      className="s-link"
                      onClick={() => {
                        remove('')
                        requestAnimationFrame(() => historyFocus.current?.focus())
                      }}
                    >
                      保留草稿
                    </button>
                    <button
                      className="s-link danger"
                      onClick={() => {
                        r.update({ history: [] })
                        remove('')
                        saveHere.current?.focus()
                      }}
                    >
                      确认清空载入前的草稿
                    </button>
                  </div>
                ) : (
                  <button
                    ref={historyFocus}
                    className="s-link danger"
                    onClick={() => {
                      remove('history')
                      requestAnimationFrame(() => historyFocus.current?.focus())
                    }}
                  >
                    清空载入前的草稿
                  </button>
                )}
              </details>
            )}
            <button
              ref={saveHere}
              className="s-button"
              onClick={() => {
                after.current = { row: 0, action: 'edit' }
                page('save')
              }}
            >
              <CirclePlus size={16} />
              保存当前谱面
            </button>
          </>
        ) : (
          <>
            <div className="s-inline">
              <Thumb s={r.data.score} />
              <Tag>
                {r.data.score.n} 轨 · {r.data.score.steps} 拍
              </Tag>
            </div>
            <label className="s-field">
              作品名称
              <input
                ref={field}
                type="text"
                value={name}
                maxLength={60}
                onChange={(e) => title(e.target.value)}
              />
            </label>
            <div className="s-between wrap">
              <button className="s-button" onClick={() => exportFile(r.data.score, settingsFrom(r.data))}>
                <Download size={15} />
                导出匿名谱面 JSON
              </button>
              <button
                className="s-primary"
                disabled={!name.trim()}
                onClick={() => {
                  if (r.pin(name)) {
                    after.current = { row: 0, action: 'version' }
                    page('shelf')
                  } else warn('最多保留 20 份作品，请先导出并移除一份。')
                }}
              >
                <Save size={16} />
                存入作品架
              </button>
            </div>
            {validScore(r.data.score) && (
              <div className="s-inline wrap">
                <PocketButton make={() => projectFile(r.data.score, settingsFrom(r.data))} />
                <small>双击 HTML 就能听谱、试关门和换基。只含这份谱面与创作目标。</small>
              </div>
            )}
            <Help>
              作品架只在此浏览器保留 20 份。导出的 JSON
              保留拍号、门序、测量基、速度、听谱模式与已固定的目标，不含标题、对话、运行结果或账号信息。
            </Help>
          </>
        )}
        <div className="s-between wrap">
          <input
            hidden
            type="file"
            ref={file}
            accept=".txt,.qasm,.json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void restore(f)
            }}
          />
          <button className="s-link" onClick={() => file.current?.click()}>
            <Upload size={15} />
            导入谱面或 QASM
          </button>
          <small>载入后可用撤销找回前一版。自由原稿也会留在作品架的「载入前的草稿」。</small>
        </div>
        {error && <Help alert>{error}</Help>}
      </div>
    </Dialog>
  )
}
export function CodeDialog({ r, close }: Props) {
  const s = r.data.score
  const [mode, set] = useState('score'),
    [a, edit] = useState(textScore(s)),
    [b, editB] = useState(validScore(s) ? qasm(s) : '')
  const [copied, copy] = useState(false),
    [err, warn] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const text = mode === 'score' ? a : b
  let next: Score | undefined,
    message = ''
  try {
    next = readText(text)
  } catch (e) {
    message = (e as Error).message
  }
  return (
    <Dialog title="编辑门序" wide onClose={close}>
      <div className="s-stack">
        <div className="s-between wrap">
          <Segments
            label="编辑语言"
            value={mode}
            set={(v) => {
              set(v)
              copy(false)
              warn('')
            }}
            choices={[
              ['score', '谱面指令'],
              ['qasm', 'OpenQASM 2'],
            ]}
          />
          <div className="s-inline">
            <button
              className="s-link"
              disabled={!text}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text)
                  if (field.current?.value === text) {
                    copy(true)
                    warn('')
                  }
                } catch {
                  if (field.current?.value === text) {
                    copy(false)
                    field.current.focus()
                    field.current.select()
                    warn('剪贴板不可用，已选中全文，可以手动复制。')
                  }
                }
              }}
            >
              <ClipboardCopy size={15} />
              {copied ? '已复制' : '复制'}
            </button>
            <button
              className="s-link"
              disabled={!text}
              onClick={() =>
                download(mode === 'score' ? 'qits-score.txt' : 'qits-circuit.qasm', text + '\n')
              }
            >
              <Download size={15} />
              下载
            </button>
          </div>
        </div>
        <textarea
          ref={field}
          value={text}
          aria-label="编排代码"
          className="score-text"
          spellCheck={false}
          rows={12}
          onChange={(e) => {
            ;(mode === 'score' ? edit : editB)(e.target.value)
            copy(false)
            warn('')
          }}
        />
        {message || err ? (
          <Help alert>{message || err}</Help>
        ) : (
          next && (
            <div className="s-inline wrap">
              <Thumb s={next} />
              <Tag kind="teal">
                {next.n} 轨 · {next.notes.length} 个门 · 深度 {counts(next).depth}
              </Tag>
            </div>
          )
        )}
        <Form title="支持哪些指令？" info="代码和网格双向编辑">
          <p>
            谱面第一行指定 WIRES 3。每行一个门，如 H Q0、CX Q0 Q2、RY Q1 30、CP Q1 Q2 45。用 @3 标记第 3
            拍。READ Q0 X 选择读出轴。角度默认为度，也接受 pi/2。最多 64 拍，64 个逻辑门。
          </p>
          <p>
            可读取 OpenQASM 2 的单寄存器 q、标准门子集及末尾 measure q → c。旋转参数用弧度。导出把 SWAP
            展开为三个
            CX，测量换基也写入代码。保留注释并且执行语句未变时，可还原原始拍号。两个标签分别编辑，点击应用只采用当前页。
          </p>
          <p>
            支持{' '}
            {[
              'H',
              'X',
              'Y',
              'Z',
              'S',
              'SDG',
              'T',
              'TDG',
              'SX',
              'SXDG',
              'RX',
              'RY',
              'RZ',
              'CX',
              'CZ',
              'SWAP',
              'CP',
            ].join('、')}
            。不执行外部脚本或自定义指令。
          </p>
        </Form>
        <div className="s-between wrap">
          <button className="s-button" onClick={close}>
            取消
          </button>
          <button
            className="s-primary"
            disabled={!next}
            onClick={() => {
              if (next) {
                r.edit(next)
                close()
              }
            }}
          >
            应用到谱面 <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </Dialog>
  )
}
