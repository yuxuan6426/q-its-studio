import { useMemo, useState } from 'react'
import { ArrowRight, Download, RotateCcw, ScanSearch } from 'lucide-react'
import { label, ordered, showGate, word, type Note } from '../../composer/score.ts'
import { cancelPairs, omissionReport, type Omission } from '../../composer/omit.ts'
import type { RollState } from '../../composer/session.ts'
import { duet } from '../../composer/duet.ts'
import { probabilities, state } from '../../composer/wave.ts'
import { Dialog, download } from '../parts.tsx'
import { precision, percentText } from '../precision.ts'
import { Audition } from './Audition.tsx'
import { swatch } from './Stage.tsx'
import '../../assets/omit.css'

const conclusions = {
  original: [
    '先点一块，暂时关掉它',
    '再点一次就能恢复。可以同时关掉几块，先后顺序与其他门的位置都会保留。',
  ],
  readout: ['读数变了', '从全零出发，用现在的读出方向就能看到差别。试试换回其中一块。'],
  state: ['读数相同，状态有别', '这组读数把差异藏起来了。换个方向测，看看能不能把两个状态分开。'],
  process: ['全零输入看不出差别', '这一种输入得到相同的状态，完整变换却有差别。换个起点再试试。'],
  equivalent: [
    '最终变换相同',
    '整条线路对所有输入都通过数值核对，允许相差一个共同的整体相位。中间几拍仍可能不同。',
  ],
  small: ['差别很小', '全矩阵残差超过等价阈值，低于演示分辨率。请先检查旋转角度的精度。'],
}
const title = (g: Note) => String(g.at + 1).padStart(2, '0') + ' · ' + showGate(g.op)
const pc = (x: number) => percentText(x < 1e-13 ? 0 : x > 1 - 1e-13 ? 1 : x, 1)
function Bars({ result, head }: { result: Omission; head: number }) {
  const { original: a, modified: b, output } = result
  const last = head >= a.steps
  const [p, q] = last ? output : [a, b].map((s) => probabilities(state(s, true, head)))
  const [full, toggle] = useState(false)
  const details = p
    .map((x, i) => ({ i, x, y: q[i], d: Math.abs(x - q[i]) }))
    .filter((t) => Math.max(t.x, t.y) > 1e-13)
    .sort(
      (l, r) =>
        Math.round((r.d - l.d) * 1e12) ||
        Math.round((Math.max(r.x, r.y) - Math.max(l.x, l.y)) * 1e12) ||
        l.i - r.i,
    )
  const shown = (full ? details : details.slice(0, 4)).sort((l, r) => l.i - r.i)
  const peak = Math.max(...p, ...q)
  return (
    <section className="omit-output">
      <div className="s-between wrap">
        <b>
          {last ? '末拍' : head ? '第 ' + head + ' 拍' : '起点'} · {result.axes} 理想读数
        </b>
        {details.length > 4 && (
          <button className="s-link" onClick={() => toggle(!full)}>
            {full ? '收起' : '查看全部 ' + details.length + ' 项'}
          </button>
        )}
      </div>
      <div className="omit-delta">
        <div aria-hidden="true">
          <span>读数</span>
          <b>原稿</b>
          <em />
          <b>新稿</b>
        </div>
        {shown.map(({ x, y, i }) => (
          <div key={i}>
            <b>{word(i, a.n)}</b>
            <span>
              <span className="sr-only">原稿 </span>
              {pc(x)}
            </span>
            <em aria-hidden="true">
              <i style={{ width: (100 * x) / peak + '%' }} />
              <i style={{ width: (100 * y) / peak + '%' }} />
            </em>
            <strong>
              <span className="sr-only">新稿 </span>
              {pc(y)}
            </strong>
          </div>
        ))}
      </div>
      {details.length > 4 && !full && <small>先显示概率差最大的四项，按本拍峰值缩放。</small>}
    </section>
  )
}

function Sample({ r, result, compare }: { r: RollState; result: Omission; compare: () => void }) {
  const [head, move] = useState(result.original.steps)
  const path = useMemo(() => duet(result.original, result.modified), [result])
  const [headline, body] = conclusions[result.verdict as keyof typeof conclusions]
  const different = ['state', 'process', 'readout'].includes(result.verdict)
  const meetings =
    path.state === null
      ? null
      : path.frames.find((f) => f.head > path.state! && f.apart !== null && f.apart < 1e-8)?.head
  return (
    <>
      <div className="omit-card">
        <section className="omit-verdict" role="status">
          <div>
            <small>全零输入 · 末拍判断</small>
            <h3>{headline}</h3>
          </div>
          <p>{body}</p>
          {result.verdict === 'equivalent' && meetings != null && (
            <small>
              第 {path.state} 拍分开，第 {meetings} 拍首次重合。点下方「制备态首次不同」回听。
            </small>
          )}
          {different && (
            <button className="s-link" onClick={compare}>
              <ScanSearch size={15} />
              {result.verdict === 'process'
                ? '换个输入找区别'
                : result.verdict === 'state'
                  ? '换个方向看区别'
                  : '比较各个读出方向'}
              <ArrowRight size={14} />
            </button>
          )}
        </section>
        <Bars result={result} head={head} />
      </div>
      <Audition
        blocked={!!r.contrast}
        d={path}
        head={head}
        move={move}
        bpm={r.data.bpm}
        mix={r.data.mix ?? 'blend'}
        muted={r.data.muted}
      />
      <details className="omit-detail">
        <summary>怎样核对完整变换？</summary>
        <p>
          两版从全零输入出发，末拍的制备态迹距离为 {precision(result.traceDistance)}，{result.axes}{' '}
          概率的总变差距离为 {precision(result.tv)}。演示使用 10⁻⁸ 的区分阈值。
        </p>
        <p>
          完整变换另查全部 {1 << result.original.n} 个输入列。过程重合度{' '}
          {precision(result.processOverlap)}，对齐单一整体相位后的归一化矩阵残差{' '}
          {result.normalizedResidual.toExponential(3)}。残差不超过 10⁻¹¹
          时视为通过。此处计算理想酉操作，设备误差另看实测。
        </p>
      </details>
    </>
  )
}
type Props = { r: RollState; initial: number[]; close: () => void; done: (message: string) => void }
function Combo({
  notes,
  pairs,
  off,
  choose,
}: {
  notes: Note[]
  pairs: number[][]
  off: number[]
  choose: (v: number[]) => void
}) {
  const [id, next] = useState(0)
  if (!pairs.length) return <small>未找到两个单独有效、一起关掉却能保留完整变换的门。</small>
  const match =
    off.length === 1
      ? pairs[id].includes(off[0])
        ? id
        : pairs.findIndex((p) => p.includes(off[0]))
      : off.length === 2
        ? pairs.findIndex((p) => p.every((g) => off.includes(g)))
        : -1
  const active = match >= 0 ? match : id
  const [i, j] = pairs[active]
  const show = (g: Note) =>
    title(g) +
    (notes.some((other) => g !== other && g.at === other.at && g.op === other.op) ? ' Q' + g.q : '')
  const a = show(notes[i]),
    b = show(notes[j])
  const both = off.length === 2 && match >= 0
  const start = off.includes(i) ? j : i
  const phrase = both
    ? '只关 ' + a
    : off.length === 1 && match >= 0
      ? '再关 ' + show(notes[start])
      : '先关 ' + a
  const suggestion = both
    ? '只关一个，还能保留末态吗？'
    : off.length === 1 && match >= 0
      ? '再关另一块，结果会回来吗？'
      : '单独关掉一块会改变变换，一起关呢？'
  return (
    <div className="omit-combo">
      <div>
        <b>
          {a}　+　{b}
        </b>{' '}
        <span>{suggestion}</span>
      </div>
      <div className="s-inline wrap">
        <button
          className="s-button"
          onClick={() => {
            next(active)
            choose(both ? [i] : match < 0 ? [i] : [i, j])
          }}
        >
          {phrase}
        </button>
        {pairs.length > 1 && (
          <button
            className="s-link"
            onClick={() => {
              next((active + 1) % pairs.length)
              choose([])
            }}
          >
            换一对 · {active + 1}/{pairs.length}
          </button>
        )}
      </div>
    </div>
  )
}
export default function OmitPanel({ r, initial, close, done }: Props) {
  const s = r.data.score
  const notes = useMemo(() => ordered(s.notes), [s])
  const pairs = useMemo(() => cancelPairs(s), [s])
  const [off, choose] = useState(initial)
  const result = useMemo(() => omissionReport(s, off), [s, off])
  const set = (i: number) => choose(off.includes(i) ? off.filter((x) => x !== i) : [...off, i])
  const keep = () => {
    if (!off.length || r.busy) return
    r.edit(result.modified, undefined, true)
    done('新稿已载入，保留原来的拍号。可撤销，原稿也可在作品架中找回。')
  }
  const compare = () => r.chooseContrast({ a: s, b: result.modified, origin: 'omit' })
  return (
    <Dialog title="拆门试听" wide onClose={close}>
      <div className="omit-lab">
        <div className="s-between wrap">
          <b>点一下暂停，再点恢复</b>
          <button
            className="s-link"
            aria-disabled={!off.length}
            onClick={() => {
              if (off.length) choose([])
            }}
          >
            <RotateCcw size={14} />
            已关 {off.length} / {notes.length} · 全部恢复
          </button>
        </div>
        <div className="omit-pads" role="group" aria-label="选择要暂停的门">
          {notes.map((g, i) => (
            <button
              key={i}
              className={swatch(g.op)}
              aria-pressed={off.includes(i)}
              onClick={() => set(i)}
              title={'第 ' + (g.at + 1) + ' 拍 · ' + label(g)}
            >
              <span className="sr-only">暂停 </span>
              <small>{String(g.at + 1).padStart(2, '0')}</small>
              <strong>{showGate(g.op)}</strong>
              <span>
                Q{g.q}
                {g.to >= 0 ? '→' + g.to : ''}
              </span>
              {g.deg !== 0 && <span className="sr-only">角度 {g.deg} 度</span>}
            </button>
          ))}
        </div>
        <Combo pairs={pairs} notes={notes} off={off} choose={choose} />
        <Sample key={result.removed.join()} r={r} result={result} compare={compare} />
        <div className="s-between wrap omit-footer">
          <button
            className="s-link"
            onClick={() =>
              download('qits-omission.json', JSON.stringify(result, null, 2), 'application/json')
            }
          >
            <Download size={15} />
            导出拆门核对
          </button>
          <div className="s-inline wrap">
            <button className="s-button" onClick={close}>
              保留原稿
            </button>
            <button className="s-primary" disabled={!off.length || r.busy} onClick={keep}>
              移去 {off.length} 个门并载入
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
