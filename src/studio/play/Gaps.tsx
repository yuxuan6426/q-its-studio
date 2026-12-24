import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  FileUp,
  Headphones,
  Lightbulb,
  Music2,
  Plus,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react'
import { OptimizeIcon } from '../icons.tsx'
import type { StudioState } from '../../lab/workspace.ts'
import type { RollState } from '../../composer/session.ts'
import { integer, pct, randomSeed } from '../../lab/engine.ts'
import { rounds, exampleDeck } from '../../composer/gapExamples.ts'
import {
  axisName,
  gateInfo,
  label,
  linked,
  ordered,
  rotary,
  showGate,
  validScore,
  word,
  type Note,
} from '../../composer/score.ts'
import { argument, state, probabilities } from '../../composer/wave.ts'
import { circular, goalVector } from '../../composer/distribution.ts'
import { chord, rateHz } from '../../composer/music.ts'
import {
  compareGaps,
  createDeck,
  emptyPicks,
  grade,
  openDeck,
  possibilities,
  randomDeck,
  selectableGaps,
  solutionReport,
  type Card,
  type Deck,
  type Picks,
} from '../../composer/gaps.ts'
import { PocketButton } from '../PocketButton.tsx'
import { Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import '../../assets/gaps.css'

type Session = {
  deck: Deck
  selected: number
  picks: Picks
  hint: 0 | 1 | 2
  steps: number
  assisted: boolean
}
type Store = { card: Card; selected: number; picks: Picks; steps: number; assisted: boolean }
const key = 'qits.gaps.round.1'
function initial(deck: Deck): Session {
  return { deck, selected: 0, picks: emptyPicks(deck.card), hint: 0, steps: 0, assisted: false }
}
function example(i: number) {
  return initial(exampleDeck(i))
}
function read(): Session {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw || raw.length > 45000) return example(0)
    const { card, selected, picks, steps, assisted } = JSON.parse(raw) as Store
    const deck = openDeck(card)
    if (
      !integer(steps, 0, 100000) ||
      typeof assisted !== 'boolean' ||
      !integer(selected, 0, card.slots.length - 1)
    )
      return example(0)
    grade(deck, picks)
    return { deck, selected, picks, hint: 0, steps, assisted }
  } catch {
    return example(0)
  }
}
const roundOf = (card: Card) =>
  rounds.findIndex(
    (v, i) =>
      v.s.n === card.base.n &&
      v.hide.length === card.slots.length &&
      JSON.stringify(example(i).deck.card) === JSON.stringify(card),
  )
const output = (name: string, report: unknown) =>
  download('qits-' + name + '.json', JSON.stringify(report, null, 2), 'application/json')
const slotName = (g: Note) =>
  '第 ' +
  (g.at + 1) +
  ' 拍 · ' +
  (g.to === -1 ? 'Q' + g.q : 'Q' + Math.min(g.q, g.to) + ' 与 Q' + Math.max(g.q, g.to))
const gateName = (g: Note) => showGate(g.op) + (rotary(g.op) ? ' ' + Number(g.deg.toFixed(5)) + '°' : '')
const details = (g: Note) => 'Q' + g.q + (g.to >= 0 ? ' → Q' + g.to : '')
const art = (g: Note) =>
  linked(g.op)
    ? 'pair'
    : rotary(g.op)
      ? 'spin'
      : ['S', 'SDG', 'T', 'TDG', 'Z'].includes(g.op)
        ? 'phase'
        : 'plain'
const hole = (v: number) => String.fromCharCode(65 + v)
const area = (g: Note, col: number): CSSProperties => {
  const other = g.to < 0 ? g.q : g.to
  return {
    gridColumn: col + 2,
    gridRow: Math.min(g.q, other) + 2 + ' / span ' + (Math.abs(g.q - other) + 1),
  }
}

function Grid({ session, pick }: { session: Session; pick: (i: number) => void }) {
  const {
    deck: {
      card: { base, slots },
    },
    selected,
    picks,
  } = session
  const times = Array.from(new Set([...base.notes, ...slots.map((t) => t[0])].map((t) => t.at))).sort(
    (x, y) => x - y,
  )
  const board = useRef<HTMLDivElement>(null)
  function reveal(active: HTMLElement | null | undefined) {
    const view = board.current
    if (view && active) {
      const x = active.getBoundingClientRect().left - view.getBoundingClientRect().left
      if (x < 45 || x + active.offsetWidth > view.clientWidth - 15)
        view.scrollLeft += x - (view.clientWidth - active.offsetWidth) / 2
    }
  }
  function centerSelection() {
    reveal(board.current?.querySelector<HTMLElement>('button[aria-pressed=true]'))
  }
  useLayoutEffect(centerSelection, [session])
  useLayoutEffect(() => {
    const view = board.current
    if (!view) return
    const observer = new ResizeObserver(centerSelection)
    observer.observe(view)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      className="gap-viewport"
      ref={board}
      role="region"
      aria-label="待补全的谱面，可左右滚动"
      tabIndex={0}
    >
      <div
        className="gap-grid"
        style={{
          gridTemplateColumns:
            'var(--label,34px) repeat(' + times.length + ',minmax(var(--col,76px),1fr))',
        }}
      >
        <span className="gap-origin">拍</span>
        {times.map((v, i) => (
          <span key={v} style={{ gridRow: 1, gridColumn: i + 2 }} className="gap-time">
            {String(v + 1).padStart(2, '0')}
          </span>
        ))}
        {base.axes.map((_, i) => (
          <div key={i} className="gap-track" style={{ gridRow: i + 2, gridColumn: '1 / -1' }}>
            <b>Q{i}</b>
            <span />
          </div>
        ))}
        {base.notes.map((g) => (
          <div
            key={label(g) + g.at}
            className={'gap-gate ' + art(g)}
            style={area(g, times.indexOf(g.at))}
            title={label(g)}
          >
            <span className="sr-only">
              第 {g.at + 1} 拍 {g.to < 0 ? 'Q' + g.q : ''}{' '}
            </span>
            <b>{showGate(g.op)}</b>
            {g.to >= 0 && <small>{details(g)}</small>}
            {rotary(g.op) && <small>{Number(g.deg.toFixed(3))}°</small>}
          </div>
        ))}
        {slots.map((t, i) => {
          const g = t[picks[i]]
          return (
            <button
              key={i}
              className={'gap-cell ' + (g ? 'filled ' + art(g) : '')}
              style={area(t[0], times.indexOf(t[0].at))}
              aria-pressed={i === selected}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) reveal(e.currentTarget)
              }}
              onClick={(e) => {
                pick(i)
                reveal(e.currentTarget)
              }}
            >
              <span className="sr-only">位置 </span>
              <b>{hole(i)}</b>
              {g ? (
                <>
                  <strong>{showGate(g.op)}</strong>
                  {g.to >= 0 && <small>{details(g)}</small>}
                  {rotary(g.op) && <small>{Number(g.deg.toFixed(3))}°</small>}
                </>
              ) : (
                <strong aria-hidden="true">?</strong>
              )}
              <span className="sr-only">{' ' + slotName(t[0]) + (g ? ' 已放置' : ' 未填')}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

type MakeProps = { r: RollState; close: () => void; ready: (d: Deck) => void }
function Create({ r, close, ready }: MakeProps) {
  const choices = [
    { name: '编排台当前谱面', score: r.data.score },
    ...r.versions.map((v) => ({ name: '作品 · ' + v.name, score: v.score })),
    ...rounds.map((t) => ({ name: '示例 · ' + t.name, score: t.s })),
  ]
  const [from, choose] = useState(0),
    [hidden, hide] = useState<number[]>([]),
    [error, warn] = useState('')
  const source = choices[from]?.score ?? r.data.score
  const notes = ordered(source.notes)
  const usable = useMemo(() => (validScore(source) ? selectableGaps(source) : []), [source])
  function make(auto: boolean, save: boolean) {
    try {
      const plan = auto ? randomDeck(source, 3, randomSeed()) : createDeck(source, hidden, randomSeed())
      if (save) {
        output('gaps', plan.card)
        return
      }
      ready(plan)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <Dialog title="用谱面出一道题" onClose={close}>
      <div className="s-stack make-gap">
        <label className="s-field">
          出题原稿
          <select
            value={from}
            onChange={(e) => {
              choose(+e.target.value)
              hide([])
              warn('')
            }}
          >
            {choices.map((x, i) => (
              <option key={i} value={i}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <p>
          选择要藏起来的门。程序会为每个空位配四个选项，逐一验证所有组合。找到其他能制备同一目标态的解法也算过关。
        </p>
        {!validScore(source) ? (
          <Help alert>这份原稿还有联动门没接完。请先补全连线，或换一份谱面。</Help>
        ) : !usable.length ? (
          <Help>没有适合隐藏的门。先改变一个读数或相位，或换一份谱面。</Help>
        ) : (
          <>
            <div className="s-between wrap">
              <b>
                {source.n} 轨 · {axisName(source)}
              </b>
              <Tag>已藏 {hidden.length} / 4</Tag>
            </div>
            <div className="hide-keys" role="region" tabIndex={0} aria-label="选择要隐藏的门">
              {notes.map((g, i) => (
                <button
                  key={i}
                  aria-pressed={hidden.includes(i)}
                  disabled={!usable.includes(i) || (hidden.length >= 4 && !hidden.includes(i))}
                  onClick={() => hide((a) => (a.includes(i) ? a.filter((x) => x !== i) : [...a, i]))}
                >
                  <small>第 {g.at + 1} 拍</small>
                  <b>{label(g)}</b>
                  {hidden.includes(i) && <Check size={16} />}
                </button>
              ))}
            </div>
            <small>
              对于当前备选门没有可见影响的位置会停用。生成后，原稿保持不变，当前解题进度由新题替换。
            </small>
            <div className="s-between wrap">
              <button className="s-link" onClick={() => make(true, false)}>
                <OptimizeIcon size={15} />
                自动藏最多 3 块
              </button>
              <div className="s-inline wrap">
                <button disabled={!hidden.length} className="s-button" onClick={() => make(false, true)}>
                  <Download size={15} />
                  只导出题目
                </button>
                <button
                  disabled={!hidden.length}
                  className="s-primary"
                  onClick={() => make(false, false)}
                >
                  开始解题 <ArrowRight size={15} />
                </button>
              </div>
            </div>
            <small>
              题目包含未隐藏的线路、门选项、测量基和完整目标态。不会附带标题、解答顺序、对话或设备记录。
            </small>
          </>
        )}
        {error && <Help alert>{error}</Help>}
      </div>
    </Dialog>
  )
}

function Audition({ target, current }: { target: Float64Array; current: Float64Array }) {
  const audio = useRef<AudioContext | null>(null),
    source = useRef<AudioBufferSourceNode | null>(null)
  const [name, now] = useState(''),
    [issue, flag] = useState(false)
  useEffect(
    () => () => {
      source.current?.stop()
      source.current = null
      void audio.current?.close()
      audio.current = null
    },
    [],
  )
  async function listen(v: Float64Array, next: string) {
    try {
      const context = (audio.current ??= new AudioContext())
      source.current?.stop()
      const node = context.createBufferSource()
      source.current = node
      await context.resume()
      if (source.current !== node) return
      const { left, right } = chord(v)
      const buffer = context.createBuffer(2, left.length, rateHz)
      buffer.copyToChannel(left, 0)
      buffer.copyToChannel(right, 1)
      node.buffer = buffer
      node.onended = () => {
        if (source.current === node) {
          source.current = null
          now('')
        }
      }
      node.connect(context.destination)
      node.start()
      now(next)
    } catch {
      flag(true)
    }
  }
  return (
    <div className="s-inline wrap hear-gap">
      <button className="s-link" onClick={() => listen(target, 'target')}>
        <Headphones size={15} />
        {name === 'target' ? '目标播放中' : '听目标'}
      </button>
      <button className="s-link" onClick={() => listen(current, 'current')}>
        <Music2 size={15} />
        {name === 'current' ? '当前播放中' : '听当前'}
      </button>
      {issue && <small role="status">当前无法试听，可以按下方数值对照。</small>}
    </div>
  )
}
function GapResult({ session }: { session: Session }) {
  const { deck, picks } = session
  const result = useMemo(() => grade(deck, picks), [deck, picks])
  const [mode, change] = useState<'z' | 'original' | 'best'>('z')
  const needBest = mode === 'best' || (mode === 'z' && result.phaseOnly)
  const comparison = useMemo(() => compareGaps(deck, picks, needBest), [deck, picks, needBest])
  const target = useMemo(() => goalVector(deck.card.target), [deck])
  const current = useMemo(() => state(result.current, false), [result])
  const [all, expand] = useState(false)
  const { p, q, tv, basis } = comparison[mode]
  const order = p.map((_, i) => i).sort((a, b) => Math.max(q[b], p[b]) - Math.max(q[a], p[a]) || a - b)
  const shown = all ? order : order.slice(0, 8)
  const visible = mode === 'z' && result.phaseOnly
  const region = useRef<HTMLDivElement>(null)
  const phases = (v: Float64Array) => {
    const levels = probabilities(v),
      anchor = argument(
        v,
        levels.findIndex((v) => v > 1e-10),
      )
    return levels.map((p, i) =>
      p > 1e-10 ? Number(circular(argument(v, i) - anchor).toFixed(2)) + '°' : '—',
    )
  }
  const a = phases(current),
    b = phases(target)
  const modes = [
    ['z', '全 Z'],
    ...(comparison.original.basis !== comparison.z.basis ? [['original', '原读出']] : []),
    ['best', '放大差异'],
  ] as ['z' | 'original' | 'best', string][]
  return (
    <section className="s-card gap-result s-stack compact">
      <div className="s-between wrap">
        <h2>目标对照</h2>
        <Audition target={target} current={current} />
      </div>
      <div className="gap-meter">
        <div className="s-between">
          <b>制备态保真度</b>
          <strong>
            {!result.match && result.overlap > 0.99995 ? '接近 100%' : pct(result.overlap, 2)}
          </strong>
        </div>
        <span>
          <i style={{ width: pct(result.overlap, 4) }} />
        </span>
        <small>
          {result.pass
            ? '完整谱面与目标态相符'
            : result.match
              ? '当前已经接近目标，还需要填完所有空位'
              : visible
                ? '概率吻合，相对相位仍不同'
                : result.tv < 1e-8
                  ? 'Z 概率很接近，制备态仍有差异'
                  : '空位视为不操作，目标为 100%'}
        </small>
      </div>
      <div className="s-between wrap gap-toggle" ref={region}>
        <Segments value={mode} set={change} choices={modes} label="比较读出的方式" />
        <b>{basis}</b>
      </div>
      {visible && (
        <button
          className="s-link"
          onClick={() => {
            change('best')
            requestAnimationFrame(() =>
              region.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus(),
            )
          }}
        >
          换到 {comparison.best.basis} 让相位显现 <ArrowRight size={14} />
        </button>
      )}
      <div className="gap-legend">
        <span>读数</span>
        <span>概率</span>
        <b>当前</b>
        <b>目标</b>
      </div>
      <div className="gap-list" tabIndex={0} role="region" aria-label="按最大概率排列的目标和当前读数">
        {shown.map((i) => (
          <div key={i} className="gap-out">
            <span>{word(i, result.current.n)}</span>
            <span className="gap-bars" aria-hidden="true">
              <i style={{ width: pct(p[i], 5) }} />
              <i style={{ width: pct(q[i], 5) }} />
            </span>
            <span>
              <span className="sr-only">当前概率 </span>
              {pct(p[i], 1)}
              {mode === 'z' && (
                <small>
                  <span className="sr-only">，相位 </span>
                  {a[i]}
                </small>
              )}
            </span>
            <span>
              <span className="sr-only">目标概率 </span>
              {pct(q[i], 1)}
              {mode === 'z' && (
                <small>
                  <span className="sr-only">，相位 </span>
                  {b[i]}
                </small>
              )}
            </span>
          </div>
        ))}
      </div>
      <div className="s-between wrap">
        <small>概率距离 TV　{tv && tv < 1e-5 ? tv.toExponential(3) : pct(tv, 3)}</small>
        {p.length > 8 && (
          <button className="s-link" onClick={() => expand(!all)}>
            {all ? '只看前八项' : '展开 ' + p.length + ' 项'}
          </button>
        )}
      </div>
      <small>
        {mode === 'z'
          ? '角度相对各自第一个有振幅的读数，横线表示相位未定义。'
          : mode === 'best'
            ? '在逐轨 X、Y、Z 读出中选择概率差异最大的一组。'
            : '两份制备同时按原谱的读出方向比较。'}
        换读出不会改题目。试听按测量前的振幅合成，最多八个声音。
      </small>
    </section>
  )
}

type Props = { r: RollState; s: StudioState }
export default function Gaps({ r, s }: Props) {
  const [game, play] = useState(read)
  const { deck, selected, picks, hint, steps } = game
  const { card } = deck
  const [past, stack] = useState<Session[]>([])
  const [revision, advance] = useState(0)
  const [making, open] = useState(false)
  const [issue, warn] = useState('')
  const [lost, flag] = useState(false)
  const [confirm, reset] = useState(false)
  const file = useRef<HTMLInputElement>(null),
    first = useRef<HTMLHeadingElement>(null)
  const round = useMemo(() => roundOf(card), [card])
  const turn = rounds[round]
  const current = grade(deck, picks)
  const choices = card.slots[selected]
  const next = possibilities(deck, picks, selected)
  const here = next[current.preferred[selected]]
  const snapshot = () => {
    const saved = { card, selected, picks, steps, assisted: game.assisted }
    try {
      sessionStorage.setItem(key, JSON.stringify(saved))
      flag(false)
    } catch {
      flag(true)
    }
  }
  useEffect(snapshot, [game])
  function show(session: Session) {
    open(false)
    warn('')
    reset(false)
    stack([])
    advance((x) => x + 1)
    play(session)
    requestAnimationFrame(() => first.current?.focus())
  }
  function pick(i: number) {
    play({ ...game, selected: i, hint: 0 })
    reset(false)
  }
  function update(v: number) {
    if (picks[selected] === v) return
    const revised = picks.map((t, i) => (i === selected ? v : t))
    stack((a) => [game, ...a].slice(0, 40))
    play({ ...game, picks: revised, steps: Math.min(100000, steps + 1), hint: 0 })
    reset(false)
  }
  function undo() {
    const last = past[0]
    if (!last) return
    play({ ...last, assisted: game.assisted || last.assisted, hint: 0 })
    stack(past.slice(1))
    reset(false)
  }
  function help() {
    if (hint === 0) play({ ...game, selected: current.next, hint: 1, assisted: true })
    else play({ ...game, hint: hint === 1 ? 2 : 0, assisted: true })
  }
  async function restore(blob: File) {
    try {
      if (blob.size > 45000) throw Error('题目文件应小于 45 KB。')
      const value = JSON.parse(await blob.text())
      const deck = openDeck(value)
      show(initial(deck))
    } catch (e) {
      warn(e instanceof SyntaxError ? '文件需要是有效的 JSON。' : (e as Error).message)
    }
  }
  function load() {
    const solved = grade(deck, picks)
    if (!solved.pass) return
    r.loadFree(solved.current, card.target)
    if (!r.mission) s.notify('已把完整解法与目标带回编排台。可以继续编辑或试跑。')
  }
  const focusActive = () =>
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.gap-cell[aria-pressed=true]')?.focus(),
    )
  return (
    <div className="s-stack gap-room">
      <header className="s-card gap-gallery">
        <div className="s-between wrap">
          <div>
            <h2 ref={first} tabIndex={-1}>
              补全缺拍
            </h2>
            <p>点问号，给每个位置放一块门。填完所有空位，复原测量前的目标态。</p>
          </div>
          <div className="s-inline wrap">
            <button className="s-button" onClick={() => file.current?.click()}>
              <FileUp size={15} />
              导入题目
            </button>
            <input
              hidden
              ref={file}
              type="file"
              aria-label="缺拍题目 JSON"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void restore(f)
              }}
            />
            <button className="s-primary" onClick={() => open(true)}>
              <Plus size={16} />
              自己出题
            </button>
          </div>
        </div>
        <div className="gap-rounds">
          {rounds.map((t, i) => (
            <button
              key={i}
              aria-pressed={i === round}
              onClick={() => {
                if (i !== round) show(example(i))
              }}
            >
              <span>0{i + 1}</span>
              <b>{t.name}</b>
              <small>{t.hide.length} 空</small>
            </button>
          ))}
        </div>
        {issue && (
          <div role="alert">
            <Help alert>{issue}</Help>
          </div>
        )}
        {lost && <Help alert>未能保存本次作答，刷新可能回到旧进度。</Help>}
      </header>
      <div className="gap-columns">
        <div className="s-stack gap-left">
          <section className="s-card gap-work">
            <div className="gap-piano">
              <div className="s-between wrap">
                <div className="s-inline wrap">
                  <b>{turn ? turn.name : '自选谱面'}</b>
                  <span>
                    {card.base.n} 轨 · {picks.filter((p) => p >= 0).length} / {picks.length} 已填
                  </span>
                </div>
                <div className="s-inline">
                  <button className="s-link" aria-disabled={!past.length} onClick={undo}>
                    <Undo2 size={15} />
                    撤销
                  </button>
                  <button className="s-link" onClick={() => reset(!confirm)} aria-expanded={confirm}>
                    <RotateCcw size={15} />
                    重来
                  </button>
                </div>
              </div>
              <p>{turn?.brief ?? '空位来自自选线路。比较各项概率和相位，找出一组达标的补法。'}</p>
              {confirm && (
                <div className="s-between wrap gap-confirm">
                  <b>重置本题的所有空位？</b>
                  <div className="s-inline">
                    <button
                      className="s-button"
                      onClick={() => {
                        reset(false)
                        focusActive()
                      }}
                    >
                      继续作答
                    </button>
                    <button className="s-primary" onClick={() => show(initial(deck))}>
                      确认重来
                    </button>
                  </div>
                </div>
              )}
              <Grid session={game} pick={pick} />
              <div className="s-between wrap gap-indices">
                <div className="s-inline" role="group" aria-label="选择要填的位置">
                  {card.slots.map((_, i) => (
                    <button
                      key={i}
                      aria-pressed={selected === i}
                      aria-label={'选择位置 ' + hole(i) + (picks[i] === -1 ? '，空缺' : '，已填')}
                      onClick={() => pick(i)}
                    >
                      {hole(i)}
                      {picks[i] !== -1 && <Check size={13} />}
                    </button>
                  ))}
                </div>
                <span>只显示有门的拍子</span>
              </div>
            </div>

            <div className="s-stack gap-choose">
              <div className="s-between wrap">
                <div className="s-inline wrap">
                  <b>
                    {hole(selected)}　{slotName(choices[0])}
                  </b>
                  <button
                    className="s-link"
                    aria-disabled={picks[selected] === -1}
                    onClick={() => update(-1)}
                  >
                    <X size={13} />
                    取下
                  </button>
                </div>
                {!current.filled && picks[selected] >= 0 && (
                  <button
                    className="s-link"
                    onClick={() => {
                      pick(picks.indexOf(-1))
                      focusActive()
                    }}
                  >
                    下个空位 <ChevronRight size={14} />
                  </button>
                )}
              </div>
              <div className="gap-mini">
                <span>
                  态保真度{' '}
                  {current.pass
                    ? '100%'
                    : current.overlap > 0.99995 && !current.match
                      ? '接近 100%'
                      : pct(current.overlap, 2)}
                </span>
                <span>
                  <i style={{ width: pct(current.overlap, 4) }} />
                </span>
              </div>
              <div className="gap-options">
                {choices.map((g, i) => (
                  <button
                    key={i}
                    className={art(g)}
                    aria-pressed={picks[selected] === i}
                    onClick={() => update(i)}
                  >
                    <strong>{gateName(g)}</strong>
                    <b>{details(g)}</b>
                    <small>{gateInfo[g.op][0]}</small>
                    {picks[selected] === i && <Check size={16} />}
                  </button>
                ))}
              </div>
              <div aria-live="polite" className="gap-guide">
                {picks[selected] === -1 ? (
                  <span>这格是空的。试放一块，随时可以取下或换成另一块。</span>
                ) : (
                  <span>
                    <b>{label(choices[picks[selected]])}</b>　{gateInfo[choices[picks[selected]].op][1]}
                  </span>
                )}
              </div>
              {current.pass ? (
                <div className="gap-solved">
                  <div role="status">
                    <Check size={21} />
                    <b>复原成功</b>
                    <span>{game.assisted ? '用过提示' : '独立复原'}</span>
                  </div>
                  <p>
                    共 {deck.table.length} 种填法，{deck.solutions.length}{' '}
                    种能制备目标态。这里按全零输入核对，忽略整体相位。
                  </p>
                  <div className="s-inline wrap">
                    <button className="s-primary" onClick={load}>
                      带回编排台 <ArrowRight size={15} />
                    </button>
                    <button
                      className="s-button"
                      onClick={() => output('solution', solutionReport(deck, picks))}
                    >
                      <Download size={15} />
                      导出解法
                    </button>
                    {round >= 0 && (
                      <button
                        className="s-link"
                        onClick={() => show(example((round + 1) % rounds.length))}
                      >
                        {round === rounds.length - 1 ? '再玩第一题' : '下一题'}
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="s-between wrap gap-prompt">
                    <span role="status">
                      {current.filled
                        ? current.phaseOnly
                          ? '概率吻合，检查相对相位。'
                          : '已经填满，再调一调。'
                        : '还剩 ' + picks.filter((i) => i < 0).length + ' 个位置'}
                    </span>
                    <button className="s-link" onClick={help}>
                      <Lightbulb size={15} />
                      {hint === 0 ? '给我一点提示' : hint === 1 ? '看看可行的一步' : '收起提示'}
                    </button>
                  </div>
                  {hint > 0 && (
                    <div className="gap-hint" role="status">
                      {current.required === 0 ? (
                        <p>
                          已经填的门可以保留。还有 {current.fits} 种补全方法。从 {hole(selected)} 继续试。
                        </p>
                      ) : (
                        <p>
                          至少要调整 {current.required} 个已填的位置。可以从 {hole(selected)}{' '}
                          开始，试试换一种操作。
                        </p>
                      )}
                      {hint === 2 && (
                        <p>
                          一种走法是在 {hole(selected)} 放 <b>{label(here.gate)}</b>。
                          {here.required ? '之后还需改动其他已填位置。' : '接着可以保留其他已填位置。'}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
          <div className="s-between wrap gap-foot">
            <small>
              {lost
                ? '作答未保存。导出题目只保存题面，解出后可导出解法。'
                : '进度保留在此标签页。换题会替换当前进度。'}
            </small>
            <PocketButton make={() => card} quiet caption="导出离线闯关页" />
            <button className="s-link" onClick={() => output('gaps', card)}>
              <Download size={14} />
              导出题目
            </button>
          </div>
          <details className="receipt-detail s-card gap-method">
            <summary>为什么不同的解法也可能过关？</summary>
            <p>
              比较所有位置填好时，从全零制备的结果。每个成分一起转同一个角度，物理态不变。只看概率，会漏掉分量之间的相对相位。这里要求态保真度大于
              1 − 10⁻⁹ 且 Z 概率的总变差距离小于 10⁻⁸。其他输入下两条线路的表现仍可能不同。
            </p>
            <p>
              每个缺拍都有四种填法。按提示时，程序先保留尽可能多的选择，再从所有达标组合里找一种接法。提示与本关作答在本机完成。导出题目时只保存题面和备选操作，解法文件则保留具体答案。
            </p>
          </details>
        </div>
        <GapResult session={game} key={revision} />
      </div>
      {making && <Create r={r} close={() => open(false)} ready={(v) => show(initial(v))} />}
    </div>
  )
}
