import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AudioLines, Download, RotateCcw, ScanSearch } from 'lucide-react'
import { axisName, ordered, word, type Basis } from '../composer/score.ts'
import { qasm, textScore } from '../composer/text.ts'
import { apply, argument, readings, state, probabilities } from '../composer/wave.ts'
import { omitView } from './view.ts'
import { type Pocket, openPocket, hasTiltedReadout, preparationView } from './file.ts'
import { projectFile } from '../composer/project.ts'
import { rankStates } from '../composer/distinguish.ts'
import { goalVector } from '../composer/distribution.ts'
import { grade, emptyPicks, type Picks } from '../composer/gaps.ts'
import { platforms } from '../lab/runs.ts'
import { precision, percentText } from '../studio/precision.ts'
import { Bars, Archive, save } from './Compare.tsx'
import { Puzzle } from './Puzzle.tsx'
import { Player } from './Player.tsx'

function Target({ v }: { v: Float64Array }) {
  const p = probabilities(v),
    start = argument(
      v,
      p.findIndex((x) => x > 1e-10),
    )
  return (
    <details className="target">
      <summary>目标里的概率与相位</summary>
      <div className="target-list">
        {p.map((x, i) =>
          x > 1e-10 ? (
            <span key={i}>
              <b>{word(i, Math.log2(p.length))}</b> {percentText(x, 2)} ·{' '}
              {Number((((argument(v, i) - start + 540) % 360) - 180).toFixed(3))}°
            </span>
          ) : null,
        )}
      </div>
      <small>这里按 Z 基列出大于 10⁻¹⁰ 的分量，相位以第一项为参考。</small>
    </details>
  )
}
function Experiment({ spec, index }: { spec: Pocket; index: number }) {
  const entry = spec.items[index],
    { score: source, record } = entry
  const { settings, deck } = spec
  const [picks, place] = useState<Picks>(() => (deck ? emptyPicks(deck.card) : []))
  const [skip, cut] = useState<number[]>([])
  const [head, jump] = useState(source.steps)
  const [resetKey, restart] = useState(0)
  const [overlay, compare] = useState(false)
  const [axes, read] = useState(source.axes)
  const base = useMemo(() => (deck ? grade(deck, picks).current : source), [deck, picks, source])
  const view = useMemo(() => omitView(base, skip, axes), [base, skip, axes])
  const s = view.score
  const v = state(s, true, head)
  const last = head === s.steps
  const original = axisName(s) === axisName(source) && skip.length === 0
  const receipt = !overlay && last && original ? record : undefined
  const objective = settings.objective
  const wanted = useMemo(
    () => (objective && s.n === objective.n ? goalVector(objective) : null),
    [objective, s.n],
  )
  const aim = useMemo(() => {
    if (wanted) return wanted
    if (skip.length) return state(source, false)
    if (spec.items.length === 2 && !hasTiltedReadout(spec))
      return state(spec.items[1 - index].score, false)
    return null
  }, [wanted, skip, source, spec, index])
  const best = useMemo(() => aim && rankStates(s, state(s, false), aim).options[0], [s, aim])
  const reference = aim && last && !receipt ? aim.slice() : undefined
  if (reference) for (const g of readings(s)) apply(reference, g)
  const legend = wanted ? '创作目标' : skip.length ? '原稿同基' : '另一版同基'
  const fixed = ordered(s.notes)
  const goto = (v: Basis[]) => {
    read(v)
    jump(s.steps)
  }
  const choose = (value: Picks) => {
    place(value)
    jump(s.steps)
  }
  const toggle = (index: number) => {
    cut(skip.includes(index) ? skip.filter((i) => i !== index) : [...skip, index])
    jump(s.steps)
  }
  const axis = (q: number) =>
    goto(axes.map((a, i) => (i !== q ? a : a === 'Z' ? 'X' : a === 'X' ? 'Y' : 'Z')))
  const reset = () => {
    restart((x) => x + 1)
    compare(false)
    goto([...source.axes])
    cut([])
    place(deck ? emptyPicks(deck.card) : [])
  }
  return (
    <div className="layout">
      <div className="left">
        <Player
          resetKey={resetKey}
          gaps={deck?.card.slots.flatMap(([g], slot) => (picks[slot] < 0 ? [{ g, slot }] : []))}
          score={s}
          source={base}
          head={head}
          jump={jump}
          bpm={settings.bpm}
          mix={settings.mix}
          skip={skip}
          toggle={deck ? undefined : toggle}
          axis={axis}
        />
        <div className="editbar between">
          <b>
            {s.n} 轨　·　{fixed.length} 个门{skip.length ? '　·　已关 ' + skip.length + ' 个' : ''}
          </b>
          <button className="minor" onClick={reset}>
            <RotateCcw size={15} />
            {deck ? '重新开始' : '恢复原稿'}
          </button>
        </div>
        {record && (
          <div className="note">
            <b>
              {platforms[record.source.backend]}　·　{record.axis}　·　{record.source.shots} 次
            </b>
            <p>
              {overlay && original && last
                ? '图表正在对照两版理想末态。'
                : receipt
                  ? '图表正在对照记录频率与理想概率。'
                  : '现在是理想推演，原始计数仅在原门序、原读出与末态同时符合时叠加。'}
              {record.type === 'pair' && record.axis.includes('°')
                ? '斜向读出已展开为旋转门再测 Z。'
                : ''}
            </p>
            {spec.items.length === 2 && !hasTiltedReadout(spec) && original && last && (
              <button className="minor" aria-pressed={overlay} onClick={() => compare(!overlay)}>
                {overlay ? '换回本版计数' : '对比两版理想末态'}
              </button>
            )}
          </div>
        )}
        {deck && <Puzzle key={resetKey} deck={deck} picks={picks} edit={choose} />}
        {!deck && (
          <div className="note" aria-live="polite">
            <b>{view.heading}</b>
            <p>{view.description}</p>
            {view.result && (
              <span>
                全零输入的态距离 {precision(view.result.traceDistance)}　·　完整过程重合度{' '}
                {precision(view.result.processOverlap)}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="right">
        <Bars s={s} v={v} reference={reference} legend={legend} record={receipt} head={head} />
        {best && (
          <div className="panel difference">
            <b>和{wanted ? '目标' : skip.length ? '原稿' : '另一版'}比，哪组读出最容易分辨？</b>
            {best.tv >= 1e-8 ? (
              <>
                <p>
                  比较全零输入的两种末态，在 {3 ** s.n} 组逐轨读出里，{best.basis} 的理想概率距离为{' '}
                  {precision(best.tv)}。
                </p>
                <button
                  className="minor"
                  onClick={() => {
                    if (spec.items.length === 2) compare(true)
                    goto([...best.basis].reverse() as Basis[])
                  }}
                >
                  <ScanSearch size={15} />
                  试试 {best.basis} 读出
                </button>
              </>
            ) : (
              <p>这两种末态在逐轨 X、Y、Z 读出下没有可见的概率差异。</p>
            )}
          </div>
        )}
        {wanted && <Target v={wanted} />}
        {objective && !wanted && (
          <small>作品附带的目标为 {objective.n} 轨，当前轨数不同，已保留目标。</small>
        )}
      </div>
      <details className="panel files">
        <summary>查看当前门序与导出文件</summary>
        <pre>{textScore(s)}</pre>
        <div className="row">
          <button className="minor" onClick={() => save('edit.json', projectFile(s, settings))}>
            <Download size={15} />
            当前谱面 JSON
          </button>
          <button className="minor" onClick={() => save('circuit.qasm', qasm(s))}>
            <Download size={15} />
            OpenQASM 2
          </button>
          {deck && (
            <button className="minor" onClick={() => save('gaps.json', deck.card)}>
              原题 JSON
            </button>
          )}
        </div>
        <small>
          可在 Q-ITS 编排台导入当前谱面继续编辑。这里只带走门序与设置，历史计数请从记录区单独导出。
        </small>
      </details>
    </div>
  )
}
function App({ spec }: { spec: Pocket }) {
  const [index, active] = useState(0)
  const sheets = spec.items.flatMap((x) => (x.record ? [x.record] : []))
  const pair = sheets.length === 2
  const canStrip = pair && hasTiltedReadout(spec)
  const [stripped, strip] = useState(false)
  const shown = useMemo(() => (stripped ? preparationView(spec) : spec), [spec, stripped])
  const title = spec.deck
    ? '补全缺拍'
    : pair
      ? '两次实验的读数差多少？'
      : sheets.length
        ? '从线路到一次采样'
        : '关掉一个门，听听差别'
  const text = spec.deck
    ? '选择合适的门，让概率和相对相位都符合目标。所有符合条件的解都算通过。'
    : pair
      ? '在 A 和 B 之间切换，也可以在原有实验上改变门和读出方向。每次切换回到该记录的原始设置。'
      : '点播放看每一拍的变化，试着暂停一块门。最右一位对应最上方的 Q0。'
  return (
    <>
      <header>
        <div className="brand">
          <AudioLines size={25} /> Q-ITS <span>随身实验</span>
        </div>
        <span>离线可用</span>
      </header>
      <main>
        <div className="intro">
          <h1>{title}</h1>
          <p>{text}</p>
        </div>
        {pair && (
          <div className="switch" role="group" aria-label="切换原实验">
            {sheets.map((v, i) => (
              <button key={i} onClick={() => active(i)} aria-pressed={index === i}>
                <b>{i ? 'B' : 'A'}</b> {platforms[v.source.backend]} · {v.axis}
              </button>
            ))}
          </div>
        )}
        {canStrip && (
          <div className="panel between tilt">
            <p>
              {stripped
                ? '现在只比较原制备态。两版均移除了读出旋转，从 ZZ 开始，可切换测量基。原始采样仅在下方记录区保留。'
                : '有一版含斜向读出，回放时会将它展开为旋转门。要单独比较两版的制备态，请先移除读出旋转。'}
            </p>
            <button className="minor" aria-pressed={stripped} onClick={() => strip(!stripped)}>
              {stripped ? '返回原始读出' : '只比较制备态'}
            </button>
          </div>
        )}
        <Experiment key={String(stripped) + index} spec={shown} index={index} />
        {sheets.length > 0 && <Archive sheets={sheets} />}
        <div className="fineprint">
          每一拍用新的理想副本计算读出。声音由振幅、相对相位与门序合成。这个文件不会联网、提交任务或保存修改。刷新后回到初始状态。
        </div>
      </main>
    </>
  )
}
const root = createRoot(document.getElementById('app')!)
try {
  const text = document.getElementById('qits-data')?.textContent
  if (!text || text.length > 300000) throw Error()
  const spec = openPocket(JSON.parse(text))
  root.render(<App spec={spec} />)
} catch {
  root.render(
    <main>
      <h1>无法复算这份实验</h1>
      <p>请从 Q-ITS 重新导出完整的离线演示页。</p>
    </main>,
  )
}
