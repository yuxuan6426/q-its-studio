import { ReviewTrail, LiveReview } from './ReviewTrail.tsx'
import { ModelChip, ModelSettings } from '../ModelSettings.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  History,
  LoaderCircle,
  RotateCcw,
  ScanSearch,
  Settings2,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { AssistantIcon, CanvasPreviewIcon, OptimizeIcon, RailToggleIcon } from '../icons.tsx'
import { diffScores } from '../../composer/scoreDiff.ts'
import {
  asKey,
  axisName,
  counts,
  symbols,
  label,
  ordered,
  pending,
  rotary,
  validScore,
  type Score,
} from '../../composer/score.ts'
import type { RollState } from '../../composer/session.ts'
import { standard, type Limits } from '../../composer/targets.ts'
import { probabilityEntries, state } from '../../composer/wave.ts'
import { compilerName } from '../../composer/compiler.ts'
import { Dialog, Help, Num, Segments, Tag, download } from '../parts.tsx'
import { swatch } from './Stage.tsx'
import { duet } from '../../composer/duet.ts'
import { Audition } from './Audition.tsx'
import { estimate, type Observation } from '../../composer/observe.ts'
import { distance } from '../../composer/wave.ts'
import { asLogical, frequencies } from '../../composer/records.ts'
import { pct } from '../../lab/engine.ts'
import { branchesText, type Branches } from '../../composer/branches.ts'
import { percentText } from '../precision.ts'
import { shapeOf, weightsOf, type Sketch } from '../../composer/distribution.ts'
import { omitIntent } from '../../composer/omitIntent.ts'
import { sweepIntent, type SweepStart } from '../../composer/sweepIntent.ts'
import { requestOK } from '../../composer/copilot.ts'
function LimitFields({ r, close }: { r: RollState; close: () => void }) {
  const [limits, set] = useState(r.limits)
  return (
    <Dialog title="设定编排约束" onClose={close}>
      <div className="s-stack">
        <p>
          自然语言可以进一步收紧上限。约束按画布上的逻辑门检查，设备路由和原生门分解另列。未满足时保留你的谱面。
        </p>
        <label className="s-inline">
          <input
            type="checkbox"
            checked={limits.keep}
            onChange={(e) => set({ ...limits, keep: e.target.checked })}
          />
          锁定原线路的逻辑变换与读出方向
        </label>
        {(
          [
            ['maxGates', '总门数'],
            ['maxTwo', '双轨门数'],
            ['maxDepth', '逻辑深度'],
          ] as const
        ).map(([key, title]) => (
          <label key={key} className="r-slider">
            {title}
            <input
              type="range"
              min="0"
              max="64"
              value={limits[key]}
              onChange={(e) => set({ ...limits, [key]: +e.target.value })}
            />
            <b>≤ {limits[key]}</b>
          </label>
        ))}
        <div className="s-stack compact">
          <b>优先考虑的设备开销</b>
          <Segments<Limits['priority']>
            value={limits.priority}
            label="优先指标"
            set={(priority) => set({ ...limits, priority })}
            choices={[
              ['cz', '少用 CZ'],
              ['depth', '减小深度'],
              ['gates', '减少原生门'],
            ]}
          />
        </div>
        <Help>
          一键调优始终保持已完整线路的逻辑变换。未接完的控制门会先补全再复核。跨输入列检查共同相位，连同读出方向一起验证。
        </Help>
        <div className="s-between">
          <button className="s-link" onClick={() => set(standard)}>
            <RotateCcw size={14} />
            恢复默认
          </button>
          <button
            className="s-primary"
            onClick={() => {
              r.limit(limits)
              close()
            }}
          >
            应用到之后的请求
          </button>
        </div>
      </div>
    </Dialog>
  )
}
function MiniScore({ s }: { s: Score }) {
  return (
    <div className="mini-score">
      {!s.notes.length && <small>空线路</small>}
      {ordered(s.notes).map((g, i) => (
        <span key={i} className={swatch(g.op)}>
          {label(g)}
        </span>
      ))}
    </div>
  )
}
function Forecast({ s, head = s.steps }: { s: Score; head?: number }) {
  if (!validScore(s)) return <small>草稿待补全，暂无完整分布。</small>
  const entries = probabilityEntries(state(s, true, head))
    .filter((t) => t.p > 1e-9)
    .sort((a, b) => b.p - a.p || a.i - b.i)
  return (
    <div className="ai-distribution">
      {entries.slice(0, 4).map((t) => (
        <div key={t.i}>
          <b>{t.name}</b>
          <span>
            <i style={{ transform: 'scaleX(' + Math.max(0, Math.min(1, t.p)).toFixed(4) + ')' }} />
          </span>
          <b>{pct(t.p, 1)}</b>
        </div>
      ))}
      {entries.length > 4 && (
        <small>
          还有 {entries.length - 4} 项 · 合计 {pct(entries.slice(4).reduce((v, t) => v + t.p, 0))}
        </small>
      )}
    </div>
  )
}
type Turn = RollState['turns'][number]
function Changes({
  turn,
  r,
  apply,
  close,
}: {
  turn: Turn
  r: RollState
  apply: (turn: Turn) => void
  close: () => void
}) {
  const { answer: a, before } = turn
  const next = a.score!
  const [view, show] = useState<'both' | 'before' | 'next'>('both')
  const path = useMemo(() => duet(before, next), [before, next])
  const [head, move] = useState(path.steps)
  const eq = path.process
  return (
    <Dialog title="改动对照" onClose={close} wide>
      <div className="s-stack score-review">
        <p className="review-query">{turn.question}</p>
        <Audition
          d={path}
          head={head}
          move={move}
          bpm={r.data.bpm}
          mix={r.data.mix ?? 'blend'}
          muted={r.data.muted}
        />
        <div className="s-between wrap">
          <b>{head ? '第 ' + head + ' 拍后' : '起点'}的理想读数</b>
          <Segments
            label="要查看的谱面"
            value={view}
            set={show}
            choices={[
              ['both', '并排比较'],
              ['before', '原稿'],
              ['next', '新稿'],
            ]}
          />
        </div>
        <div className="split-scores">
          {[before, next].map((s, i) => {
            const m = counts(s)
            if ((i === 0 && view === 'next') || (i === 1 && view === 'before')) return null
            return (
              <section className="record-box s-stack" key={i}>
                <div className="s-between wrap">
                  <b>
                    {i ? '新稿' : '原稿'} · {s.n} 轨
                  </b>
                  <Tag>{axisName(s)}</Tag>
                </div>
                <div className="duet-notes">
                  {path.frames[head].gates[i].map(label).join('　') ||
                    (!head ? '全部从零开始' : head > s.steps ? '保持末态' : '空拍')}
                </div>
                <Forecast s={s} head={head} />
                <details className="review-list">
                  <summary>
                    全谱 {m.total} 个门 · 双轨 {m.two} · 深度 {m.depth}
                  </summary>
                  <MiniScore s={s} />
                  <small>轨道读出　{s.axes.map((x, q) => 'Q' + q + ' ' + x).join('　')}</small>
                </details>
                {i ? (
                  turn.run ? (
                    <button
                      className="s-primary"
                      onClick={() => {
                        if (asKey(r.data.score) !== asKey(next)) r.adopt(next)
                        close()
                      }}
                    >
                      {asKey(r.data.score) === asKey(next) ? '回到谱面' : '载入新稿'}
                    </button>
                  ) : (
                    <button
                      className="s-primary"
                      disabled={r.busy}
                      onClick={() => {
                        apply(turn)
                        close()
                      }}
                    >
                      采用并试跑
                    </button>
                  )
                ) : (
                  <button
                    className="s-button"
                    disabled={r.busy}
                    onClick={() => {
                      r.adopt(s)
                      close()
                    }}
                  >
                    恢复原稿
                  </button>
                )}
              </section>
            )
          })}
        </div>
        <small>
          从全零输入同步推进两版谱面。保真度只比较这一输入的制备态。先结束的一版保持末态，所有采样与采用操作都使用完整谱面。
        </small>
        {eq !== null && (
          <Help>
            完整变换的过程重合度为{' '}
            <b>
              <Num v={eq} d={7} />
            </b>
            。相同轨数与读出下，完全一致的变换为 1。若更改实验目标，重合度可以下降。
          </Help>
        )}
        {validScore(before) && before.n === next.n && !r.mission && (
          <div>
            <button
              className="s-button"
              onClick={() => {
                close()
                r.chooseContrast({ a: before, b: next, origin: 'assistant' })
              }}
            >
              <ScanSearch size={15} />
              找出两版最容易区分的读出方向
            </button>
          </div>
        )}
        <p>
          {a.certificate}。{a.changes.join(' ')}
        </p>
      </div>
    </Dialog>
  )
}
function Observed({
  r,
  obs,
  turn,
  book,
}: {
  r: RollState
  obs: Observation
  turn: Turn
  book: (id: string) => void
}) {
  const { before, checkId: id = '' } = turn
  const entry = r.data.rows.find((v) => v.r.id === id)?.r
  const score = { ...before, axes: obs.axes },
    tag = axisName(score)
  const data = entry ? estimate(obs, asLogical(entry)) : null
  const same = asKey(before) === asKey(r.data.score),
    switchBasis = axisName(before) !== tag
  const run = () => r.checkAnswer(turn.id)
  return (
    <section className="observation" aria-label="理想值与采样核验">
      <div className="s-between wrap">
        <b>{obs.title}</b>
        <Tag>{tag}</Tag>
      </div>
      <strong className={obs.value === null ? 'distribution' : ''}>{obs.summary}</strong>
      <small>理想推演 · {obs.detail}</small>
      {(!same || switchBasis) && (
        <small>
          {!same ? '使用提问时的谱面。' : ''}
          {switchBasis ? '本次单独按 ' + tag + ' 读出。' : ''}保留当前作品。
        </small>
      )}
      {entry && (
        <div className="obs-trial" role="status">
          <b>
            本地 {entry.shots} 次 ·{' '}
            {data ? data.text : '总变差距离 ' + pct(distance(obs.p, frequencies(entry)), 2)}
          </b>
          {data && (
            <small>
              {obs.kind === 'pauli'
                ? '乘积为正 ' + data.positive + ' 次，为负 ' + (data.total - data.positive) + ' 次。'
                : '其中符合条件 ' + data.positive + ' 次。'}
            </small>
          )}
        </div>
      )}
      <div className="s-between wrap">
        <button className="s-link" disabled={r.busy} onClick={run}>
          {entry ? '再测一轮' : '本地采样核验'} · {r.data.shots} 次
        </button>
        {entry && (
          <button className="s-link" onClick={() => book(id)}>
            核对记录
            <ArrowRight size={13} />
          </button>
        )}
      </div>
    </section>
  )
}
function TargetTable({ b }: { b: Branches }) {
  const [open, show] = useState(false)
  const norm = weightsOf(b.shape)
  const table = (all: boolean) => (
    <table className="branch-table" aria-label="制备目标表">
      <thead>
        <tr>
          <th>序号</th>
          <th>读数</th>
          {all && <th>权重</th>}
          <th>概率</th>
          <th>相位</th>
        </tr>
      </thead>
      <tbody>
        {b.order.slice(0, all ? 64 : 4).map((bits, i) => {
          const k = parseInt(bits, 2)
          return (
            <tr key={bits}>
              <th scope="row">{i + 1}</th>
              <td>
                <code>{bits}</code>
              </td>
              {all && <td>{Number(b.shape.weights[k].toPrecision(10))}</td>}
              <td>{percentText(norm[k], all ? 6 : 2)}</td>
              <td>{Number(b.shape.phases[k].toFixed(all ? 6 : 2))}°</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
  return (
    <div className="branch-summary">
      <div className="s-between wrap">
        <b>制备目标 · {b.order.length} 项</b>
        <button className="s-link" onClick={() => show(true)}>
          核对权重 <ArrowRight size={14} />
        </button>
      </div>
      {table(false)}
      {b.order.length > 4 && <small>还有 {b.order.length - 4} 项，打开「核对权重」查看全部。</small>}
      {open && (
        <Dialog title="按提问顺序核对目标" onClose={() => show(false)}>
          <div className="s-stack">
            <p>
              每项权重除以总权重得到制备概率，相位只看各项之间的差。改用其他基读出时，输出分布可能改变。
            </p>
            <div role="region" aria-label="完整目标，表格可滚动" tabIndex={0} className="branch-scroll">
              {table(true)}
            </div>
            <small>
              「追问这版」里的第一项、第二项沿用这里的顺序。可以说「把第二项改成 40%，第三项相位再加
              45°」。
            </small>
            <button className="s-button" onClick={() => download('qits-branches.txt', branchesText(b))}>
              导出权重与相位表
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
function restrictions(turn: Turn) {
  const { limits, allowed } = turn.answer
  const list = [
    limits.maxGates < 64 ? '总门 ≤ ' + limits.maxGates : '',
    limits.maxTwo < 64 ? '双轨 ≤ ' + limits.maxTwo : '',
    limits.maxDepth < 64 ? '深度 ≤ ' + limits.maxDepth : '',
    limits.keep && turn.answer.intent !== 'keep' ? '变换锁定' : '',
  ]
  if (allowed.length < symbols.length) {
    const banned = symbols.filter((op) => !allowed.includes(op))
    list.push(
      allowed.length === 0
        ? '不可用门'
        : allowed.length <= banned.length
          ? '仅用 ' + allowed.join('、')
          : '禁用 ' + banned.join('、'),
    )
  }
  return list.filter(Boolean).join(' · ')
}
const examples = [
  '只让 001 和 110 亮，概率 7 比 3',
  '把它改成只有一盏灯亮的 W 态',
  '做一对总是一起亮灭的双比特纠缠',
  '怎样用另一种测量检查相位？',
]
export function Assistant({
  r,
  connected,
  inspect,
  book,
  plan,
  propose,
  scan,
  omit,
  previewId,
  onTogglePreview,
  onHoverPreview,
  onCollapse,
}: {
  omit: (off: number[]) => void
  scan: (from: SweepStart) => void
  r: RollState
  plan: () => void
  propose: (goal: Sketch) => void
  connected: boolean
  inspect: () => void
  book: (id: string) => void
  previewId?: string | null
  onTogglePreview?: (id: string) => void
  onHoverPreview?: (id: string | null) => void
  onCollapse?: () => void
}) {
  const [mobile, toggle] = useState(false)
  const [text, write] = useState(''),
    [modal, open] = useState<'settings' | 'clear' | 'model' | Turn>()
  const [retry, setRetry] = useState(false)
  const [follow, focus] = useState<Turn>()
  useEffect(() => {
    setRetry(false)
    focus(undefined)
  }, [r.modelChoice.revision])
  const [helpTune, hint] = useState('')
  const rot = ordered(r.data.score.notes).find((g) => rotary(g.op))
  const adopted = useRef<string>('')
  const reveal = useRef(false)
  const small = () => matchMedia('(max-width:865px)').matches
  function showChat(keyboard: boolean) {
    if (!small()) return
    requestAnimationFrame(() => {
      const el = field.current
      if (!el || !el.offsetWidth) return
      el.closest('aside')?.scrollIntoView({ block: 'start', inline: 'nearest' })
      const needed = el.getBoundingClientRect().bottom - innerHeight + 24
      if (needed > 0) window.scrollBy({ top: needed })
      if (keyboard) el.focus({ preventScroll: true })
    })
  }
  function changeChat(keyboard: boolean) {
    if (!mobile) showChat(keyboard)
    toggle(!mobile)
  }
  function apply(turn: Turn) {
    focus(undefined)
    if (r.applyTurn(turn)) adopted.current = turn.id
  }
  const log = useRef<HTMLDivElement>(null),
    field = useRef<HTMLTextAreaElement>(null)
  const s = r.data.score,
    a = counts(s),
    waiting = s.notes.filter(pending)
  const active = JSON.stringify(r.limits) !== JSON.stringify(standard)
  const trial = r.candidates?.[0]
  function setFollow(turn?: Turn) {
    focus(turn)
    requestAnimationFrame(() => {
      const textarea = field.current
      textarea?.focus({ preventScroll: true })
      textarea?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }
  const send = (q = text, example = false) => {
    if (!q.trim() || r.busy) return
    const prompt = q.trim()
    hint('')
    if (!requestOK(prompt)) {
      r.warn('请输入有效的实验需求，请去掉身份信息、链接或凭据。')
      return
    }
    if (!r.mission) {
      const demo = !follow && omitIntent(s, prompt)
      if (demo) {
        if ('issue' in demo) {
          hint(demo.issue)
          return
        }
        r.warn('')
        if (!example) write('')
        omit(demo.off)
        return
      }
      const result = sweepIntent(follow?.answer.score ?? s, prompt)
      if (result) {
        if ('issue' in result) {
          hint(result.issue)
          return
        }
        r.warn('')
        if (!example) write('')
        focus(undefined)
        scan({
          ...result.open,
          draft: !!follow,
          prior: follow?.answer.limits,
          allowed: follow?.answer.allowed,
        })
        return
      }
    }
    if (
      !r.mission &&
      !follow &&
      r.data.objective &&
      /^(?:请|能不能|帮我)?(?:按(?:这个|当前|画板|创作)?目标)?(?:接着搭|继续搭|帮我接着搭|下一步怎么搭|顺着原稿搭|保留已有门继续)(?:下去|一下)?[。?？]?$/.test(
        prompt,
      )
    ) {
      if (!example) write('')
      plan()
      return
    }
    reveal.current = small()
    if (reveal.current && matchMedia('(pointer:coarse)').matches) field.current?.blur()
    if (!example) write('')
    void r.ask(prompt, 'draft', follow, retry)
    focus(undefined)
  }
  const tune = () => {
    hint('')
    toggle(true)
    focus(undefined)
    reveal.current = small()
    void r.ask('补全未连接的门，保持已有逻辑，调优并试跑。', 'tune')
  }
  useEffect(() => {
    const p = log.current
    if (!p) return
    if (adopted.current) {
      const turn = Array.from(p.querySelectorAll<HTMLElement>('.copilot-turn')).find(
        (t) => t.dataset.key === adopted.current,
      )
      const anchor = turn?.querySelector<HTMLButtonElement>('.turn-bar button')
      adopted.current = ''
      if (anchor) {
        anchor.focus({ preventScroll: true })
        anchor.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        return
      }
    }
    const tail = p.querySelector<HTMLElement>('.copilot-turn:last-of-type')
    const early = !!r.turns.at(-1)?.run && !r.turns.at(-1)?.proposals
    if (r.busy && !early) p.scrollTop = p.scrollHeight
    else if (tail) {
      const docTop = p.scrollTop - p.getBoundingClientRect().top
      let start = docTop + tail.getBoundingClientRect().top - 3
      const goal = tail.querySelector('.branch-summary') ?? tail.querySelector('.ai-distribution'),
        actions = tail.querySelector('.pending-draft')
      if (goal && actions) {
        const budget = p.clientHeight - actions.getBoundingClientRect().height - 10
        if (budget > goal.getBoundingClientRect().height)
          start = Math.max(start, docTop + goal.getBoundingClientRect().bottom - budget)
      }
      p.scrollTop = Math.max(0, start)
      if (reveal.current) {
        reveal.current = false
        if (small()) {
          const parent = p.closest('aside')?.getBoundingClientRect()
          if (
            parent &&
            parent.top < innerHeight &&
            parent.bottom > 0 &&
            !document.querySelector('dialog[open]')
          ) {
            const focused = document.activeElement
            const anchor = tail.querySelector<HTMLButtonElement>('.turn-result button')
            if (anchor && (!focused || focused === document.body || focused.closest('.ai-action')))
              anchor.focus({ preventScroll: true })
            p.scrollIntoView({ block: 'center', inline: 'nearest' })
          }
        }
      }
    }
  }, [r.turns, r.busy, r.progress])
  const changed = () => open(undefined)
  return (
    <aside className={'s-card copilot' + (mobile ? ' open-chat' : '')}>
      <button className="chat-toggle" aria-expanded={mobile} onClick={(e) => changeChat(e.detail === 0)}>
        <AssistantIcon size={16} />
        {mobile ? '收起对话' : '问助教'}
        <ChevronDown size={13} />
      </button>
      <div className="copilot-heading">
        <div className="copilot-title-group">
          <AssistantIcon size={16} />
          <h2>编排助教</h2>
          <ModelChip
            site={r.siteCaps}
            live={connected}
            open={() => {
              r.refresh()
              open('model')
            }}
          />
        </div>
        <div className="s-inline">
          {r.turns.length > 0 && (
            <button className="s-icon" aria-label="清除编排对话" onClick={() => open('clear')}>
              <Trash2 size={14} />
            </button>
          )}
          <button
            className={'s-icon ' + (active ? 'limited' : '')}
            aria-pressed={active}
            aria-label="设置编排约束"
            title="设置编排约束"
            onClick={() => open('settings')}
          >
            <Settings2 size={15} />
          </button>
          {onCollapse && (
            <button
              className="s-icon rail-collapse-btn"
              aria-label="收起助教栏"
              title="收起助教栏"
              onClick={onCollapse}
            >
              <RailToggleIcon size={15} />
            </button>
          )}
        </div>
      </div>
      <section className="assistant-facts">
        <div className="facts-top-row">
          <div className="scan-facts">
            <span>
              逻辑门 <b>{a.total}</b>
            </span>
            <span>
              双轨门 <b>{a.two}</b>
            </span>
            <span>
              深度 <b>{a.depth}</b>
            </span>
          </div>
          {(waiting.length > 0 || active) && (
            <button className="s-link" onClick={() => open('settings')}>
              {waiting.length ? waiting.length + ' 待连' : '已设约束'}
              <ChevronRight size={12} />
            </button>
          )}
        </div>
        {active && (
          <small>
            {r.limits.keep ? '变换锁定 · ' : ''}总门 ≤ {r.limits.maxGates}，双轨 ≤ {r.limits.maxTwo}，深度
            ≤ {r.limits.maxDepth}
          </small>
        )}
        {trial && (
          <button className="compiler-stamp" onClick={inspect}>
            <Check size={13} />
            {compilerName[trial.engine]} · {trial.size} 个原生门 <ChevronRight size={13} />
          </button>
        )}
        {!r.mission && r.data.objective && (
          <button className="s-link help-next" onClick={plan} disabled={r.busy}>
            沿着原稿接着搭 <ArrowRight size={14} />
          </button>
        )}
      </section>
      <button className="s-primary ai-action" onClick={tune} disabled={r.busy}>
        {r.busy ? (
          <>
            <LoaderCircle size={17} className="spinning" />
            正在核对线路…
          </>
        ) : (
          <>
            <OptimizeIcon size={16} />
            一键调优并试跑
          </>
        )}
      </button>
      <div className="copilot-log" ref={log} role="log" aria-label="编排对话">
        {!r.turns.length && !r.busy && (
          <>
            <p>
              {waiting.length
                ? '有联动门还没选另一端。点带问号的门，再为终点选一条轨道，我也可以补全后帮你试跑。'
                : a.total
                  ? '随意挪动几块，看看下方读数怎样变化。我可以帮你整理线路，或者按你的想法重编一版。'
                  : '先放一块 H，再点另一格。也可以告诉我你想看到的读数，我来搭出第一版。'}
            </p>
            <small>{connected ? '点击示例即发送给当前模型' : '点击示例，用本地规则试一试'}</small>
            <div className="prompt-examples">
              {(rot && !r.mission && !waiting.length
                ? [
                    ...examples.slice(0, 3),
                    '只调第 ' +
                      (rot.at + 1) +
                      ' 拍 Q' +
                      rot.q +
                      ' 的 ' +
                      rot.op +
                      '，让 Q' +
                      rot.q +
                      ' 读到 1 的概率达到 75%',
                  ]
                : examples
              ).map((q) => (
                <button
                  key={q}
                  onClick={() => {
                    send(q, true)
                  }}
                >
                  {q} <ArrowRight size={14} />
                </button>
              ))}
            </div>
          </>
        )}
        {r.turns.map((v) => {
          const ans = v.answer
          const canPreview = !!(ans.score && !v.run)
          const diff = ans.score ? diffScores(v.before, ans.score) : null
          const isPreviewing = previewId === v.id
          return (
            <article
              className={'copilot-turn' + (isPreviewing ? ' is-previewing' : '')}
              key={v.id}
              data-key={v.id}
              onMouseEnter={() => {
                if (canPreview) onHoverPreview?.(v.id)
              }}
              onMouseLeave={() => {
                if (canPreview) onHoverPreview?.(null)
              }}
            >
              <div className="user-msg">{v.question}</div>
              <div className="s-inline wrap">
                <Tag kind={ans.source === 'model' ? '' : 'gray'}>
                  {ans.source === 'model' ? '大模型建议' : '本地方案'}
                </Tag>
                {v.run ? (
                  <Tag kind="teal">已本地试跑 {v.run.shots} 次</Tag>
                ) : (
                  ans.score && <Tag kind="gray">草稿待采用</Tag>
                )}
              </div>
              <ReviewTrail turn={v} />
              {v.run && ans.score && (
                <section className="turn-result">
                  <div className="s-between wrap">
                    <b>
                      逻辑门 {v.before.notes.length} → {ans.score.notes.length}
                    </b>
                    {r.data.rows.some((row) => row.r.id === v.run!.id) && (
                      <button className="s-link" onClick={() => book(v.run!.id)}>
                        查看这次采样 <ArrowRight size={13} />
                      </button>
                    )}
                  </div>
                  <div className="turn-bar">
                    <button className="s-link" onClick={() => open(v)}>
                      <History size={14} />
                      改动对照
                    </button>
                    {asKey(ans.score) !== asKey(s) ? (
                      <button className="s-link" onClick={() => r.adopt(ans.score!)}>
                        载入新稿
                      </button>
                    ) : (
                      <button className="s-link" onClick={() => r.adopt(v.before)}>
                        恢复原稿
                      </button>
                    )}
                  </div>
                </section>
              )}
              {v.notice && <small className="suggest-note">{v.notice}</small>}
              <p>{ans.reply}</p>
              {restrictions(v) && <small className="turn-constraints">{restrictions(v)}</small>}
              {!r.mission &&
                !ans.score &&
                !ans.observation &&
                /相位|换基|区分|分辨|测量方向/.test(v.question) &&
                validScore(v.before) && (
                  <button
                    className="s-link launch-compare"
                    onClick={() => r.chooseContrast({ a: v.before, origin: 'score' })}
                  >
                    <ScanSearch size={15} />
                    用这版做选基对照
                  </button>
                )}
              {ans.observation && <Observed r={r} obs={ans.observation} turn={v} book={book} />}
              {ans.branches && <TargetTable b={ans.branches} />}
              {ans.reason && <Help alert>{ans.reason}</Help>}
              {ans.branches && !ans.score && !r.mission && (
                <button
                  className="s-link goal-from-draft"
                  onClick={() => {
                    focus(undefined)
                    propose(ans.branches!.shape)
                  }}
                >
                  取这张表作创作目标 <ArrowRight size={14} />
                </button>
              )}
              {ans.score && (
                <div className="reply-changes">
                  <small>
                    <Check size={14} />
                    {ans.certificate}
                  </small>
                  {diff && diff.chips.length > 0 && (
                    <div className="diff-chips" role="group" aria-label="门序改动摘要">
                      {diff.chips.slice(0, 6).map((c, idx) => (
                        <span key={idx} className={'diff-chip ' + c.kind}>
                          {c.text}
                        </span>
                      ))}
                      {diff.chips.length > 6 && (
                        <span className="diff-chip more">+{diff.chips.length - 6}</span>
                      )}
                    </div>
                  )}
                  {ans.branches && ans.changes.map((t) => <small key={t}>{t}</small>)}
                  {(ans.intent === 'target' || (ans.intent === 'circuit' && ans.target)) && (
                    <>
                      <b>{ans.changes[0]}</b>
                      {ans.changes.slice(1).map((t) => (
                        <small key={t}>{t}</small>
                      ))}
                    </>
                  )}
                  {!v.run && (
                    <>
                      <div className="s-between">
                        <b>
                          {ans.score.n} 轨 · {counts(ans.score).total} 个门
                        </b>
                        <Tag>{axisName(ans.score)}</Tag>
                      </div>
                      <Forecast s={ans.score} />
                      {!r.mission &&
                        (ans.score.notes.some((g) => rotary(g.op)) || ans.intent !== 'keep') && (
                          <details className="draft-more">
                            <summary>更多玩法</summary>
                            <div className="draft-more-body">
                              {ans.score.notes.some((g) => rotary(g.op)) && (
                                <button
                                  className="s-link"
                                  disabled={r.busy}
                                  onClick={() => {
                                    focus(undefined)
                                    scan({
                                      source: ans.score!,
                                      draft: true,
                                      prior: ans.limits,
                                      allowed: ans.allowed,
                                    })
                                  }}
                                >
                                  调一调这版的角度 <ArrowRight size={14} />
                                </button>
                              )}
                              {ans.intent !== 'keep' && (
                                <button
                                  className="s-link goal-from-draft"
                                  disabled={r.busy}
                                  onClick={() => {
                                    focus(undefined)
                                    propose(ans.branches?.shape ?? shapeOf(ans.score!))
                                  }}
                                >
                                  取制备态作目标，我来搭
                                </button>
                              )}
                            </div>
                          </details>
                        )}
                    </>
                  )}
                  {ans.intent === 'keep' &&
                    ans.changes.slice(0, 3).map((t, j) => <small key={j}>{t}</small>)}
                </div>
              )}
              {ans.score && !v.run && (
                <div className="turn-bar pending-draft">
                  {onTogglePreview && (
                    <button
                      className={'s-link preview-btn' + (isPreviewing ? ' active' : '')}
                      aria-pressed={isPreviewing}
                      onClick={() => onTogglePreview(v.id)}
                    >
                      <CanvasPreviewIcon size={14} />
                      {isPreviewing ? '退出预览' : '画布预览'}
                    </button>
                  )}
                  <button className="s-link" onClick={() => open(v)}>
                    <History size={14} />
                    改动对照
                  </button>
                  <button className="s-link" disabled={r.busy} onClick={() => setFollow(v)}>
                    追问这版
                  </button>
                  <button className="s-primary accept-score" disabled={r.busy} onClick={() => apply(v)}>
                    采用并试跑 <ArrowRight size={15} />
                  </button>
                </div>
              )}
            </article>
          )
        })}
        {r.busy && <LiveReview rounds={r.progress} />}
        {r.busy && (
          <div className="s-between thinking">
            <span>
              <LoaderCircle className="spinning" size={15} /> {connected ? '核对目标和门序' : '正在复算'}
            </span>
            <button className="s-link" onClick={r.cancel}>
              <Square size={11} />
              停止
            </button>
          </div>
        )}
      </div>
      <div className="copilot-bottom">
        {follow && (
          <div className="follow-base">
            <span>
              基于草稿 · {follow.question}
              {restrictions(follow) && ' · ' + restrictions(follow)}
            </span>
            <button aria-label="取消追问草稿" onClick={() => setFollow()}>
              <X size={14} />
            </button>
          </div>
        )}
        {helpTune && (
          <div role="alert">
            <Help alert>{helpTune}</Help>
          </div>
        )}
        {connected && (r.modelChoice.mode === 'personal' || r.siteCaps.public) && (
          <label className="repair-choice">
            <input
              type="checkbox"
              checked={retry}
              disabled={r.busy}
              onChange={(e) => setRetry(e.target.checked)}
            />
            校验失败时，允许再用一次模型额度修正
          </label>
        )}
        <form
          className="copilot-input"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <textarea
            aria-label="告诉助教你的目标"
            ref={field}
            value={text}
            maxLength={480}
            onChange={(e) => {
              hint('')
              write(e.target.value)
            }}
            placeholder={follow ? '这份草稿还要改哪里？' : '想实现什么？说说你的要求…'}
            rows={2}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
            }}
          />
          <button className="s-primary" aria-label="发送编排需求" disabled={r.busy || !text.trim()}>
            <ArrowUp size={17} />
          </button>
        </form>
        <details>
          <summary>
            <Cloud size={13} />
            试跑仅使用本地算力 · 数据说明
          </summary>
          <small>
            {connected
              ? '向大模型开放平台发送谱面、预测、约束、需求和最多三条相关对话。自动修正会附上候选门序和复算偏差。本机共享模式最多请求三次。请勿输入个人信息。'
              : '当前使用本地规则，可处理预设目标和等价优化。'}{' '}
            对话只留在本页，建议可能有误。一键调优会直接本地试跑。对话生成的草稿经你采用后再试跑。提交天衍需另行选择，助教不会扣用真机机时。
          </small>
        </details>
      </div>
      {modal === 'model' && <ModelSettings site={r.siteCaps} close={() => open(undefined)} />}
      {modal === 'settings' && <LimitFields r={r} close={changed} />}
      {modal === 'clear' && (
        <Dialog title="清除本页对话？" onClose={changed}>
          <div className="s-stack">
            <p>保留谱面、作品和运行记录。将清除文字需求和本次助教的改动对照。</p>
            <button
              className="s-button danger"
              onClick={() => {
                r.forget()
                focus(undefined)
                changed()
              }}
            >
              清除对话
            </button>
          </div>
        </Dialog>
      )}
      {typeof modal === 'object' && (
        <Changes
          turn={r.turns.find((v) => v.id === modal.id) ?? modal}
          apply={apply}
          r={r}
          close={changed}
        />
      )}
    </aside>
  )
}
