import { useState } from 'react'
import { Check, Download, Lightbulb } from 'lucide-react'
import { grade, solutionReport, type Deck, type Picks } from '../composer/gaps.ts'
import { gateInfo, label } from '../composer/score.ts'
import { precision } from '../studio/precision.ts'
import { save } from './Compare.tsx'

export function Puzzle({ deck, picks, edit }: { deck: Deck; picks: Picks; edit: (next: Picks) => void }) {
  const [clue, give] = useState(false)
  const r = grade(deck, picks)
  const title = r.pass
    ? '目标态已达成'
    : !r.filled
      ? '补齐所有空拍'
      : r.phaseOnly
        ? '概率对了，检查相位'
        : '再换一块试试'
  return (
    <section className="panel puzzle">
      <div className="between">
        <h2 aria-live="polite">{title}</h2>
        {r.pass ? (
          <button className="success" onClick={() => save('solution.json', solutionReport(deck, picks))}>
            <Download size={15} />
            导出解法
          </button>
        ) : (
          <button className="minor" aria-pressed={clue} onClick={() => give(!clue)}>
            <Lightbulb size={15} />
            {clue ? '收起提示' : '给点提示'}
          </button>
        )}
      </div>
      {clue && !r.pass && (
        <p role="status">
          先试空位 {r.next + 1}，在第 {deck.card.slots[r.next][0].at + 1} 拍。
          {r.required ? '已放好的门里，至少需要换掉 ' + r.required + ' 块。' : '当前选择仍有可行的填法。'}
        </p>
      )}
      {deck.card.slots.map((group, i) => (
        <div
          key={i}
          id={'slot-' + i}
          className={'slot' + (i === r.next && clue ? ' suggest' : '')}
          role="group"
          aria-label={'第 ' + (i + 1) + ' 个空位'}
        >
          <div className="between">
            <b>
              空位 {i + 1}　·　第 {group[0].at + 1} 拍
            </b>
            {picks[i] !== -1 && (
              <span>
                <Check size={15} />
                已填
              </span>
            )}
          </div>
          <div className="options">
            {group.map((g, j) => (
              <button
                key={j}
                aria-pressed={picks[i] === j}
                title={gateInfo[g.op][1]}
                onClick={() => edit(picks.map((x, k) => (k === i ? (x === j ? -1 : j) : x)))}
              >
                {label(g)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="row scores">
        <span>
          Z 概率距离 <b>{precision(r.tv)}</b>
        </span>
        <span>
          态保真度 <b>{precision(r.overlap)}</b>
        </span>
      </div>
      <small>再点一次可以取下。按制备态同时核对概率和相对相位。换读出方向只影响上面的图。</small>
    </section>
  )
}
