import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpenCheck,
  ChevronRight,
  CircleAlert,
  CloudDownload,
  FileSpreadsheet,
  FileUp,
  FlaskConical,
  GitCompareArrows,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import collection from '../content/premieres.json' with { type: 'json' }
import { LoadGuard } from '../components/LoadGuard.tsx'
import { parseRun } from '../composer/records.ts'
import type { RollState } from '../composer/session.ts'
import type { StudioState } from '../lab/workspace.ts'
import { type Platform, platforms } from '../lab/runs.ts'
import { originOf, pairSheet, readEntry, scoreSheet, shortAt, type Sheet } from '../lab/notebook.ts'
import { Dialog, Help, Num, Segments, Tag } from './parts.tsx'
import { SheetPanel, type SheetActions } from './Sheet.tsx'

const Recovery = lazy(() => import('./Recovery.tsx'))
const samples = collection.entries.map(({ title, report, stamp }) =>
  scoreSheet({ r: { ...parseRun(report), at: stamp }, note: '', imported: false }, title),
)
// Only anonymous public samples are addressable. The application creates
// a fresh local id when it replays a record. Keep ids, queries and notes out
// of the address bar and derive stable links from the published timestamps.
const sampleSlug = (x: Sheet) => Date.parse(x.source.at).toString(36)
const recentPair = 'qits.book.pair.1'
function restoreSelection(runs: Sheet[], focus: string): { left?: Sheet; right?: Sheet } {
  if (location.hash === '#book/scores' && !focus) {
    try {
      const ids = JSON.parse(sessionStorage.getItem(recentPair) ?? 'null')
      if (Array.isArray(ids) && ids.length === 2 && ids[0] !== ids[1]) {
        const left = runs.find((s) => s.source.id === ids[0])
        const right = runs.find((s) => s.source.id === ids[1])
        if (left && right && left.n === right.n) return { left, right }
      }
    } catch {
      /* The notebook also works in memory-only contexts. */
    }
  }
  const parts = location.hash.split('/')
  if (parts[0] !== '#book' || parts[1] !== 'samples' || parts.length !== 3) return {}
  const [a, b] = parts[2].split('~')
  const left = samples.find((x) => sampleSlug(x) === a)
  const right = samples.find((x) => sampleSlug(x) === b && x !== left && x.n === left?.n)
  return { left, right }
}
const defaults = samples.find((a) => a.name === '虚拟交换 · 001') ?? samples[0]
type Props = { s: StudioState; r: RollState }
type Tab = 'scores' | 'pairs' | 'samples'
function Missing() {
  return (
    <details className="sample-fail">
      <summary>
        <CircleAlert size={16} /> 未得到计数的尝试 · {collection.failed.length}
      </summary>
      <div className="s-stack compact">
        <p>
          失败记录单列，没有把回读缺失填成零。带噪仿真规则重复的那次停在 SDK
          检查，已改成逐轨不同的参数并重新验证。
        </p>
        {collection.failed.map((row, i) => (
          <div key={i}>
            <strong>{row.title}</strong>
            <small>
              {shortAt(row.stamp)} · {row.path.map((n) => 'Q' + n).join('/')} · 申请 {row.shots} 次
            </small>
            <small>
              {row.reason === 'device'
                ? '设备参数不匹配，未提交'
                : row.reason === 'rejected'
                  ? '平台报告运行失败'
                  : '回执未能通过一致性检查'}
            </small>
          </div>
        ))}
      </div>
    </details>
  )
}
// Each comparison binds a question to two specific, archived observations.
// Never carry the explanation over to an imported or manually substituted record.
const examples = [
  [
    '助教改出的 75%',
    '两轮改稿 · 1 比 3',
    '两轮改稿 · 1 比 3',
    'tianyan_sw',
    'tianyan176',
    '两次改稿后，真机读到 1 的频率也会是 75% 吗？',
    '先告诉助教「只用一轨，只让 0 和 1 亮，概率 3 比 7，最后测 Z。」再追问「把这两项的比例改成 1 比 3，相位不变。」两次独立编排得到同一条 RY 120°。仿真读到 1 有 382 / 512，Q20 有 358 / 512。比较各自的区间，再看编译后的指令。',
    '#research/rotation',
    '去看角度扫描',
  ],
  [
    '真机上的调优',
    '三轨合奏原稿',
    '三轨合奏调优稿',
    'tianyan176',
    'tianyan176',
    '画布上少两个门，真机就少做两步吗？',
    '点开两份 QCIS。原稿和调优稿都编成了相同的 8 个原生门，物理位也相同。命中 000 或 111 的次数分别是 117 和 107，各测 512 次。两份计数的差异不能解释成删门的效果。',
  ],
  [
    '同概率，不同相位',
    '三轨不等重',
    '画目标 · 7 比 3',
    'tianyan_sw',
    'tianyan_sw',
    '两张直方图连计数都一样，还有办法分开吗？',
    '这里两批碰巧都得到 344 次 001 和 168 次 110。相对相位分别为 +90° 和 −90°。在下方选基对照中点自动选基，再比较理想判对率与硬件表现。',
    '#research/decision',
    '查看硬件判别实验',
  ],
  [
    '调优前后',
    '三轨合奏原稿',
    '三轨合奏调优稿',
    'tianyan_sw',
    'tianyan_sw',
    '同一个理想分布，两次仿真会给出完全相同的次数吗？',
    '两版在 000 和 111 上的理想概率各半。512 次里，000 分别出现 266、248 次。再看原生门序，辨认哪两次逻辑翻转已被消掉。',
  ],
  [
    '只换一个物理位',
    '交换前的 Q32',
    '虚拟交换 · Q33',
    'tianyan176',
    'tianyan176',
    '把三轨末端从 Q32 换到 Q33，会看到什么？',
    '两次都想读到 001，同样的逻辑门序分别命中 11 / 256 和 232 / 256。沿着末布局找到最后承载逻辑 Q0 的物理位。两次执行的时间也不同，不能单独归因于比特。',
  ],
  [
    '对齐虚拟交换',
    '虚拟交换 · 001',
    '交换前的 Q32',
    'tianyan_sw',
    'tianyan176',
    '线路最后交换两轨，应该在哪个物理位找逻辑 Q0？',
    '看末布局和原始位序。真机这条线路的 Q0 在 Q32。编译器可以通过改变末布局实现末尾的交换。先还原逻辑顺序，再和仿真比较。',
  ],
  [
    '检验六轨噪声',
    '六轨跨线 · 010110',
    '六轨跨线 · 010110',
    'tianyan_sw',
    'tianyan_swn',
    '为什么六轨里一个错误都没有的机会变小了？',
    '全振幅 128 次都读到 010110。带噪仿真在 1024 次中命中 507 次。这里给每轨设置了读出翻转，只有每一位都读对，整串才正确。两批采样数不同，要按比例比。',
  ],
  [
    '对照单轨 Y 读出',
    '单轨 Y 读出',
    '单轨 Y 读出',
    'tianyan_sw',
    'tianyan176',
    '为什么 H 后多一个 S，测 Y 就能稳定读到 0？',
    'H 让两项等权，S 给第二项加四分之一圈的相位。现在是 Y 的正本征态。仿真 128 次都读到 0，Q20 读到 125 次。回到谱面，改测 Z 再试。',
  ],
  [
    '只联动两轨',
    '三轨合奏原稿',
    '仅联动 Q20、Q26',
    'tianyan_sw',
    'tianyan176',
    '少一次联动，预测中哪一位不再跟着翻转？',
    'B 只联动最右两位，最左位理想上保持 0。选基对照会用同一个模拟器重算两份逻辑稿。原记录还换了设备和物理映射，直接比较实测值混合了多种差别。',
  ],
  [
    '7 比 3 加噪',
    '画目标 · 7 比 3',
    '画目标 · 7 比 3',
    'tianyan_sw',
    'tianyan_swn',
    '为什么带噪仿真中，另六个读数也亮了？',
    '制备目标只有 001 和 110。B 在读出时按位施加了翻转噪声。观察六个新读数各离哪个峰更近，再比较 B 的含噪预测和实际频率。',
  ],
].map(([label, x, y, source, dest, question, answer, href, next]) => {
  const a = samples.find((v) => v.name === x && v.source.backend === source)
  const b = samples.find((v) => v.name === y && v.source.backend === dest)
  if (!a || !b || a === b || a.n !== b.n) throw Error('找不到天衍样例的配对记录。')
  return { label, a, b, question, answer, href, next }
})
function ReplayExamples({ pick, active }: { pick: (a: Sheet, b: Sheet) => void; active?: string }) {
  return (
    <div className="replay-examples">
      <div className="s-inline">
        <CloudDownload size={17} />
        <b>天衍编排实测</b>
      </div>
      {examples.map(({ label, a, b }) => (
        <button className="s-link" key={label} aria-pressed={active === label} onClick={() => pick(a, b)}>
          {label}
          <ChevronRight size={14} />
        </button>
      ))}
    </div>
  )
}
export function Notebook({ s, r }: Props) {
  const runs = useMemo(() => r.data.rows.map((x) => scoreSheet(x)), [r.data.rows])
  const trials = useMemo(() => s.w.rows.map(pairSheet), [s.w.rows])
  const sheets = [...runs, ...trials, ...samples]
  const which: Tab =
    s.route === 'scores' || s.route === 'pairs' || s.route === 'samples'
      ? s.route
      : runs.length || trials.length
        ? (runs[0]?.source.at ?? '') > (trials[0]?.source.at ?? '')
          ? 'scores'
          : 'pairs'
        : 'samples'
  const entries = which === 'scores' ? runs : which === 'pairs' ? trials : samples
  const file = useRef<HTMLInputElement>(null),
    panel = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [start] = useState(() => restoreSelection(runs, r.focus))
  const [chosen, choose] = useState<string>(
    which === 'scores'
      ? r.focus || start.left?.source.id || ''
      : which === 'pairs'
        ? s.pairFocus || s.trial?.t.id || ''
        : (start.left?.source.id ?? defaults?.source.id ?? ''),
  )
  const [other, second] = useState(start.right?.source.id ?? ''),
    [comparing, toggle] = useState(!!start.right)
  const [filter, search] = useState(''),
    [kind, by] = useState<Platform | ''>('')
  const [issue, warn] = useState(''),
    [remove, confirm] = useState<Sheet>()
  const [draft, preview] = useState<Sheet>()
  const [recover, restore] = useState(false)
  const missing = (s.w.tickets?.length ?? 0) + (r.data.tickets?.length ?? 0)
  const visible = entries.filter((x) => {
    const text = [x.name, x.axis, x.note, x.n + ' 轨', x.code, x.qcis, originOf(x)]
      .join(' ')
      .toLowerCase()
    return (!kind || x.source.backend === kind) && text.includes(filter.trim().toLowerCase())
  })
  const current = visible.find((x) => x.source.id === chosen) ?? visible[0]
  const possible = current
    ? sheets.filter((x) => x.source.id !== current.source.id && x.n === current.n)
    : []
  const ref = possible.find((x) => x.source.id === other)
  // Reveal linked samples inside the scroller only. Do not move page focus
  // away from a search field, the chosen experiment, or the selected guide.
  useLayoutEffect(() => {
    const deck = list.current
    const row = deck?.querySelector<HTMLButtonElement>('.sheet-choice[aria-pressed="true"]')
    if (!deck || !row) return
    const item = row.getBoundingClientRect(),
      box = deck.getBoundingClientRect()
    if (item.left < box.left || item.right > box.right)
      deck.scrollLeft += item.left - box.left - (box.width - item.width) / 2
    if (item.top < box.top || item.bottom > box.bottom)
      deck.scrollTop += item.top - box.top - (box.height - item.height) / 2
  }, [current?.source.id, which, filter, kind, visible.length])
  const active =
    which === 'samples' && comparing
      ? examples.find((pair) => pair.a === current && pair.b === ref)
      : undefined
  // Keep the comparison durable as soon as both cards are visible, even on a fast reload.
  useLayoutEffect(() => {
    try {
      if (which === 'scores' && comparing && current && ref && !ref.example && ref.type === 'score') {
        sessionStorage.setItem(recentPair, JSON.stringify([current.source.id, ref.source.id]))
      } else if (which === 'scores' && !r.paired) sessionStorage.removeItem(recentPair)
    } catch {
      /* Optional, isolated per browser tab. */
    }
  }, [comparing, current, ref, which, r.paired])
  useEffect(() => {
    if (which !== 'samples' || !current?.example || !location.hash.startsWith('#book/samples')) return
    const suffix = ref?.example ? '~' + sampleSlug(ref) : ''
    const url = '#book/samples/' + sampleSlug(current) + suffix
    if (location.hash !== url) history.replaceState(null, '', url)
  }, [which, current, ref])
  const show = () => {
    if (window.innerWidth < 850)
      requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'start' }))
  }
  function navigate(t: Tab, id = '') {
    if (t === 'pairs') s.focusPair(id)
    r.showPair(undefined)
    search('')
    by('')
    choose(id)
    second('')
    toggle(false)
    warn('')
    s.go('book', t)
  }
  function record(x: Sheet, note: string) {
    if (x.example) return
    if (x.type === 'score')
      r.update({ rows: r.data.rows.map((q) => (q.r.id === x.source.id ? { ...q, note } : q)) })
    else s.update((w) => ({ rows: w.rows.map((q) => (q.t.id === x.source.id ? { ...q, note } : q)) }))
  }
  useLayoutEffect(() => {
    if (!r.paired || which !== 'scores') return
    search('')
    by('')
    choose(r.paired[0])
    second(r.paired[1])
    toggle(true)
    show()
  }, [which, r.paired])
  const ops: SheetActions = {
    contrast: (a, b) => r.chooseContrast({ a, b, origin: 'book' }),
    notify: s.notify,
    record,
    load: (x) => {
      if (x.type === 'pair') {
        const t = x.source
        if (t.backend === 'tianyan176') s.mapPair(t.pair)
        s.load(t.d, t.id, { shots: t.shots, noise: t.backend === 'local' ? t.noise : [0, 0] })
      } else {
        r.loadFree(x.source.score)
        r.update({ shots: x.source.shots })
        r.highlight(x.example ? '' : x.source.id)
        if (x.example && !r.mission) s.notify('已载入样例。作品架可找回载入前的草稿。')
      }
    },
  }
  async function open(blob: File) {
    warn('')
    try {
      if (blob.size > 240000) throw Error('请选择 240 KB 以内的单条实验 JSON 文件。')
      const entry = readEntry(JSON.parse(await blob.text()))
      preview(
        'raw' in entry
          ? scoreSheet({ r: entry, imported: true, note: '' })
          : pairSheet({ t: entry, forecast: null, imported: true, note: '' }),
      )
    } catch (e) {
      warn(e instanceof SyntaxError ? '文件不是有效 JSON。' : (e as Error).message)
    }
  }
  function accept(x: Sheet, ticket?: string) {
    if (x.type === 'score') {
      r.add(x.source, true, ticket)
      r.inspect(x.source.id)
      navigate('scores', x.source.id)
    } else {
      s.add(x.source, true, null, ticket)
      navigate('pairs', x.source.id)
    }
    preview(undefined)
    show()
  }
  function forget(v: Sheet) {
    const id = v.source.id
    if (v.type === 'score') r.update({ rows: r.data.rows.filter((q) => q.r.id !== id) })
    else
      s.update((w) => ({ rows: w.rows.filter((q) => q.t.id !== id), seen: w.seen === id ? '' : w.seen }))
    confirm(undefined)
    requestAnimationFrame(() => {
      const target = panel.current?.querySelector<HTMLElement>('.empty-sheets button')
      if (target) target.focus()
      else document.querySelector<HTMLElement>('.sheet-choice[aria-pressed=true]')?.focus()
    })
  }
  return (
    <div className="notebook">
      <div className="book-bar">
        <div className="s-inline book-bar-start">
          <h1>实验簿</h1>
          <Segments<Tab>
            label="实验簿分类"
            value={which}
            set={(t) => navigate(t)}
            choices={[
              ['scores', '编排运行 ' + runs.length],
              ['pairs', '双比特 ' + trials.length],
              ['samples', '天衍样例 ' + samples.length],
            ]}
          />
        </div>
        <div className="s-inline wrap book-bar-tools">
          <button className="s-button" onClick={() => restore(true)}>
            <FileSpreadsheet size={15} />
            天衍补录{missing > 0 ? ' · ' + missing : ''}
          </button>
          <button className="s-button" onClick={() => file.current?.click()}>
            <FileUp size={15} />
            导入记录
          </button>
          <input
            hidden
            type="file"
            accept=".json,application/json"
            ref={file}
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              if (f) void open(f)
              e.currentTarget.value = ''
            }}
          />
          <button
            className="s-primary"
            disabled={!current}
            onClick={() => {
              r.showPair(undefined)
              toggle(!comparing)
              second('')
            }}
          >
            <GitCompareArrows size={15} />
            {comparing ? '结束对照' : '选择对照'}
          </button>
        </div>
      </div>
      {issue && (
        <div className="s-notice book-notice" role="alert">
          <Help alert>{issue}</Help>
        </div>
      )}
      {which === 'samples' && (
        <ReplayExamples
          active={active?.label}
          pick={(a, b) => {
            by('')
            search('')
            choose(a.source.id)
            second(b.source.id)
            toggle(true)
            if (location.hash === '#book') history.replaceState(null, '', '#book/samples')
            show()
          }}
        />
      )}
      <div className="book-layout">
        <aside className="s-stack book-aside">
          <section className="s-card book-list">
            <div className="book-filters">
              <label className="book-search">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="查找实验"
                  placeholder="门、位号或手记"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <select
                aria-label="筛选运行后端"
                value={kind}
                onChange={(e) => by(e.target.value as Platform | '')}
              >
                <option value="">全部后端</option>
                {Object.entries(platforms).map(([id, name]) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div ref={list} className="sheet-list" role="group" aria-label="实验记录">
              {visible.map((x) => (
                <button
                  key={x.source.id}
                  aria-pressed={current === x}
                  className="sheet-choice"
                  onClick={() => {
                    r.showPair(undefined)
                    choose(x.source.id)
                    if (ref === x) second('')
                    show()
                  }}
                >
                  <span className="s-between">
                    <strong>{x.name}</strong>
                    <span className="sheet-width">{x.n} 轨</span>
                  </span>
                  <small>
                    {originOf(x)} · {x.axis} · {x.source.shots} 次
                  </small>
                  <span className="s-between">
                    <small>{shortAt(x.source.at)}</small>
                    <span>
                      TV <Num v={x.difference} />
                    </span>
                  </span>
                </button>
              ))}
              {!visible.length && <p>{entries.length ? '没有记录符合条件。' : '还没有个人运行记录。'}</p>}
            </div>
          </section>
          {which === 'samples' && <Missing />}
          {current && !current.example && (
            <button className="s-link danger book-remove-btn" onClick={() => confirm(current)}>
              <Trash2 size={14} />
              移除选中的 A 记录
            </button>
          )}
          <small className="book-retention">
            {which === 'samples'
              ? '已移除账号和任务编号，保留原始计数。'
              : '仅保存在当前浏览器，保留最近 ' + (which === 'scores' ? 40 : 80) + ' 条。请及时导出。'}
          </small>
        </aside>
        <div className="s-stack book-panel" ref={panel}>
          {active && (
            <details className="sample-question" key={active.label}>
              <summary>
                <span>{active.question}</span>
                <small>看思路</small>
              </summary>
              <p>{active.answer}</p>
              {active.href && (
                <a className="s-link" href={active.href}>
                  {active.next} <ChevronRight size={15} />
                </a>
              )}
            </details>
          )}
          {current && comparing && (
            <section className="s-card compare-menu">
              <div className="s-between">
                <b>选择 B · {current.n} 轨</b>
                <button
                  className="s-icon"
                  aria-label="取消选择对照"
                  onClick={() => {
                    r.showPair(undefined)
                    toggle(false)
                    second('')
                  }}
                >
                  <X size={16} />
                </button>
              </div>
              {possible.length ? (
                <select
                  aria-label="选择第二条记录"
                  value={ref?.source.id ?? ''}
                  onChange={(e) => {
                    r.showPair(undefined)
                    second(e.target.value)
                  }}
                >
                  <option value="">从同轨数的记录中选择…</option>
                  {possible.map((t) => (
                    <option key={t.source.id} value={t.source.id}>
                      {t.name} · {t.axis} · {originOf(t)} · {shortAt(t.source.at)}
                    </option>
                  ))}
                </select>
              ) : (
                <p>尚无其他 {current.n} 轨的结果。载入这份谱面，再改一项条件运行。</p>
              )}
            </section>
          )}
          {current ? (
            <SheetPanel
              key={current.source.id + (ref?.source.id ?? '')}
              a={current}
              b={ref}
              ops={ops}
              clear={() => {
                r.showPair(undefined)
                second('')
                toggle(false)
              }}
            />
          ) : (
            <div className="s-card empty-sheets">
              <BookOpenCheck size={34} />
              <h2>{entries.length ? '换个关键词试试' : '先留下第一次实验'}</h2>
              <p>运行后，在这里检查完整位序、采样区间和预测差异。还可以从天衍样例开始对照。</p>
              <div className="s-inline wrap">
                {entries.length ? (
                  <button
                    className="s-button"
                    onClick={() => {
                      by('')
                      search('')
                    }}
                  >
                    清除筛选
                  </button>
                ) : (
                  <button
                    className="s-primary"
                    onClick={() => s.go(which === 'pairs' ? 'studio' : 'play')}
                  >
                    <FlaskConical size={15} />
                    去实验
                  </button>
                )}
                <button className="s-button" onClick={() => navigate('samples')}>
                  查看天衍样例
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {recover && (
        <LoadGuard close={() => restore(false)}>
          <Suspense fallback={<div role="status">正在载入补录工具…</div>}>
            <Recovery
              r={r}
              s={s}
              existing={[...runs, ...trials]}
              locate={(x) => {
                if (x.type === 'score') r.inspect(x.source.id)
                navigate(x.type === 'score' ? 'scores' : 'pairs', x.source.id)
                show()
              }}
              accept={accept}
              close={() => restore(false)}
            />
          </Suspense>
        </LoadGuard>
      )}
      {draft && (
        <Dialog title="核对导入的实验" onClose={() => preview(undefined)}>
          <div className="s-stack">
            <div className="s-inline wrap">
              <Tag>
                {draft.n} 轨 · {draft.axis}
              </Tag>
              <Tag>{draft.source.shots} 次</Tag>
              <Tag kind="amber">{originOf(draft)}</Tag>
            </div>
            <p>
              {draft.name} · 与预测的 TV 为 <Num v={draft.difference} d={4} />
              。已检查计数、位序和线路。导入不会向设备发送请求。
            </p>
            <Help alert>文件只能证明记录内部一致。导入后会标记为外部记录，时间为本机导入时间。</Help>
            <button className="s-primary" onClick={() => accept(draft)}>
              加入实验簿
            </button>
          </div>
        </Dialog>
      )}
      {remove && (
        <Dialog title="移除这条本地记录？" onClose={() => confirm(undefined)}>
          <div className="s-stack">
            <p>
              {remove.name} · {shortAt(remove.source.at)}
              。本次计数及手记将从当前列表移除。平台任务不受影响。
            </p>
            <div className="s-between">
              <button className="s-button" onClick={() => confirm(undefined)}>
                取消
              </button>
              <button className="s-button danger" onClick={() => forget(remove)}>
                确认移除本地记录
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
