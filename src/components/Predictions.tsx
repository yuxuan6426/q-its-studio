import { useState } from 'react'
import { faultPredictions, labels, matchRate, percent, type Axis } from '../domain/physics.ts'
export function Counterfactuals() {
  const [left, setLeft] = useState<Axis>('Z')
  const [right, setRight] = useState<Axis>('X')
  const p = faultPredictions(left, right)
  const axis = (name: string, axis: Axis, set: (a: Axis) => void) => (
    <div className="axis-group" role="group" aria-label={name + ' 测量基'}>
      <span>{name}</span>
      {(['Z', 'X'] as Axis[]).map((k) => (
        <button key={k} aria-pressed={k === axis} onClick={() => set(k)}>
          {k}
        </button>
      ))}
    </div>
  )
  return (
    <>
      <p className="brief">
        甲省略 CZ，乙在理想制备后重置 Q7。这里固定左位为 Q7、右位为 Q1，切换它们各自的测量基。
      </p>
      <div className="axes">
        {axis('Q7', left, setLeft)}
        {axis('Q1', right, setRight)}
      </div>
      <div className="data-scroll" aria-live="polite">
        <table className="data-table">
          <caption className="sr-only">两种假设下的概率分布</caption>
          <thead>
            <tr>
              <th>假设</th>
              {labels.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[p.omit, p.reset].map((arr, i) => (
              <tr key={i}>
                <th scope="row">{i === 0 ? '甲' : '乙'}</th>
                {arr.map((v, k) => (
                  <td key={k}>{percent(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="metric" aria-live="polite">
        <div>
          <span>同值率（甲 / 乙）</span>
          <b>
            {percent(matchRate(p.omit))} / {percent(matchRate(p.reset))}
          </b>
        </div>
        <div>
          <span>Q1 为 0（甲 / 乙）</span>
          <b>
            {percent(p.omit[0] + p.omit[2])} / {percent(p.reset[0] + p.reset[2])}
          </b>
        </div>
      </div>
      <p className="small">
        {right === 'Z'
          ? '这两种预期完全重合。把 Q1 切到 X，看右位的读数能否区分它们。'
          : left === 'X'
            ? '同值率还是一样。若只留下这一项，右位携带的差别就丢失了。'
            : 'Q1 测 X 时，甲总读到 0，乙有一半概率读到 0。这里的两种假设都未经真机确认。'}
      </p>
    </>
  )
}
