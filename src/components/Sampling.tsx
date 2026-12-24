import { useId, useState } from 'react'
import { gapMass, gapTail, observedGap, percent, prepA, prepB } from '../domain/physics.ts'
import { MathText } from './Science.tsx'
import { Chip } from './Common.tsx'
export function Sampling() {
  const [gap, set] = useState(observedGap)
  const key = useId()
  return (
    <details className="sampling">
      <summary>00 相差 {observedGap} 次，差得多吗？</summary>
      <div className="sampling-body">
        <div className="row">
          <Chip kind="theory">采样模型 · 非实测</Chip>
          <span>
            A 为 {prepA.counts[0]} 次，B 为 {prepB.counts[0]} 次
          </span>
        </div>
        <p>
          假设每轮出现 00 的概率都是一半，两个批次各测 128
          次，所有采样相互独立。只看两组计数相差多少次，忽略哪组更大。
        </p>
        <div className="gap-plot" aria-hidden="true">
          {gapMass.slice(0, 25).map((p, i) => (
            <span key={i} className={i >= gap ? 'tail' : ''} style={{ height: 1000 * p + '%' }}>
              <b>{i % 4 === 0 ? i : ''}</b>
            </span>
          ))}
        </div>
        <div className="small">
          横轴是相差次数，柱高表示恰好相差这么多次的概率。图中仅展示 0 至 24 次。
        </div>
        <div className="row gap-label">
          <label htmlFor={key}>
            至少相差 <strong>{gap}</strong> 次
          </label>
          <output htmlFor={key} aria-live="polite">
            {percent(gapTail(gap))}
          </output>
        </div>
        <input
          id={key}
          aria-label="至少相差的次数"
          type="range"
          value={gap}
          min={0}
          max={24}
          step={1}
          onChange={(e) => set(Number(e.target.value))}
        />
        <div className="row">
          <span>包含 24 次以上的尾部概率</span>
          <button className="text-link" onClick={() => set(observedGap)}>
            回到归档差值
          </button>
        </div>
        <p>
          在这一模型中，差距至少为 {observedGap} 次的概率约为 {percent(gapTail(observedGap))}
          。单凭这次差距，无法确定状态不同。这个概率也不代表两个态相同的可能性。
        </p>
        <details>
          <summary>概率是怎样算的？</summary>
          <p>
            用 U、V 分别表示两组 00 的次数。U 和 128 − V 都服从相同的二项分布。将它们相加，就等于 256
            次公平抛币中的正面数。
          </p>
          <MathText tex="U+128-V\sim\operatorname{Binom}(256,1/2)" />
          <p>把这个总数与 128 相差至少指定次数的所有概率相加即可。没有额外抽样。</p>
        </details>
      </div>
    </details>
  )
}
