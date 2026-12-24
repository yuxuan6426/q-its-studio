import { maxEvents } from '../../composer/score.ts'
import { useState } from 'react'
import { ArrowRight, ChevronDown, Download, Lightbulb, RotateCcw } from 'lucide-react'
import { download } from '../parts.tsx'
import { percentText, precision } from '../precision.ts'
import {
  inputThreshold,
  probeReport,
  probeSteps,
  type InputScan,
  type ProbeView,
} from '../../composer/probes.ts'

type Props = {
  scan: InputScan
  view: ProbeView
  change: (text: string, find?: boolean) => void
  example: boolean
}
export function InputPicker({ scan, view, change, example }: Props) {
  const { zero, best, available, binary, tests, a } = scan
  const [open, toggle] = useState(example)
  const { item, gates } = view
  const [note, message] = useState('')
  const hidden = zero.distance < inputThreshold && best.distance >= inputThreshold
  const phase = binary.distance < inputThreshold && hidden
  const tryIt = (selection: string, find = false) => {
    const row = tests.find((t) => t.pattern === selection)!
    if (!row.fits) {
      message('准备这个输入会超过 64 门。请先调优，或者选择更短的输入。')
      return
    }
    message('')
    change(selection, find)
  }
  const title = phase
    ? '所有 0、1 输入都分不开，试试叠加态'
    : hidden
      ? '从全零开始看不出差异，换个输入试试'
      : '换个输入再比较'
  const budget = maxEvents - Math.max(scan.a.notes.length, scan.b.notes.length)
  const chosen = item.pattern
  const most = available.distance >= inputThreshold
  const settings = a.axes.map((_, q) => a.n - q - 1)
  const withQ = (k: number, value: string) => [...chosen].map((x, j) => (k === j ? value : x)).join('')
  return (
    <section className="probe-inputs" aria-label="输入检查">
      <div className="s-between wrap">
        <button className="s-link probe-open" aria-expanded={open} onClick={() => toggle(!open)}>
          <Lightbulb size={16} />
          {open ? '输入检查' : title}
          <ChevronDown size={15} />
        </button>
        <span>
          共同输入 <b className="basis-word">{chosen}</b>
        </span>
      </div>
      {open && (
        <>
          <div className="probe-grid">
            <div>
              <b>先给 A、B 加相同的第一拍</b>
              {budget < a.n && (
                <small role="status">
                  {budget === 0
                    ? '有一版已满 64 门，暂时只能用全零输入。可先调优减少门数。'
                    : '每版最多 64 门。共同输入已用 ' +
                      item.overhead +
                      ' 个门，还能添加 ' +
                      (budget - item.overhead) +
                      ' 个。先把一轨改回 0 可腾出位置。'}
                </small>
              )}
              <div className="probe-buttons">
                {settings.map((index, q) => (
                  <div key={q} role="group" aria-label={'准备 Q' + q + ' 的输入'}>
                    <span>Q{q}</span>
                    {['0', '1', '+'].map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-label={'Q' + q + ' 输入 ' + v}
                        aria-pressed={chosen[index] === v}
                        disabled={
                          (v === '+' && chosen.includes('+') && chosen[index] !== '+') ||
                          (v !== '0' && chosen[index] === '0' && item.overhead >= budget)
                        }
                        onClick={() => tryIt(withQ(index, v))}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <small>
                {probeSteps(gates)}。1 用 X 翻转，+ 用 H 等幅叠加。最多一条轨选 +，最右端是
                Q0。手动切换保留当前测量基。
              </small>
            </div>
            <div>
              <b>读出前的过程重合度　{precision(scan.process)}</b>
              <p>
                {phase
                  ? '两条线路可能只在分支间的相对相位上有差别。'
                  : hidden
                    ? '至少一个计算基输入可以把两份输出态分开。'
                    : best.distance < inputThreshold
                      ? '这组输入均未检出超过阈值的态差异。'
                      : '比较制备态的迹距离，数值越大，理想态越容易区分。'}
              </p>
              <dl className="probe-metrics">
                <div>
                  <dt>只用 0、1 最大值</dt>
                  <dd>{precision(binary.distance)}</dd>
                </div>
                <div>
                  <dt>允许一轨 + 的最大值</dt>
                  <dd>{precision(best.distance)}</dd>
                </div>
              </dl>
              {best !== available && (
                <small>
                  最高项 {best.pattern} 需要额外 {best.overhead} 个门，超出编辑器限制。
                  {most ? '下方提供可载入的输入。' : ''}
                </small>
              )}
            </div>
          </div>
          <div className="s-between wrap">
            {most && (
              <button className="s-button probe-recommend" onClick={() => tryIt(available.pattern, true)}>
                试 {available.pattern} 并选基 <ArrowRight size={14} />
              </button>
            )}
            <button className="s-link" onClick={() => tryIt(zero.pattern)}>
              <RotateCcw size={14} />
              换回全零
            </button>
            <button
              className="s-link"
              onClick={() =>
                download(
                  'qits-inputs.json',
                  JSON.stringify(probeReport(scan, view), null, 2),
                  'application/json',
                )
              }
            >
              <Download size={14} />
              导出输入检查
            </button>
          </div>
          <small>
            检查 {tests.length}{' '}
            个输入，对每个输入先比较制备态。推荐项按迹距离排序，同分优先少加门。再为选中的一个输入穷举{' '}
            {view.prediction.options.length} 组逐轨读出。当前输入的理想联合测量上限为{' '}
            {percentText(view.prediction.bound, 2)}。
          </small>
          <details className="probe-notes">
            <summary>为什么只让一条轨选 + 就够查出相位差？</summary>
            <p>
              先试所有 0、1
              输入。若每种输入对应的两个输出态都相同，它们仍可能各有一个不同的整体相位。把相差一位的两个输入叠加，这两个相位就能相互比较。任意位串都能逐位翻转连到全零，因此能逐步检查所有输入之间的相对相位。
            </p>
            <p>
              这里比较读出前的理想酉变换，忽略一个共同的整体相位。迹距离是纯态保真度 F 对应的 √(1 −
              F)。检出阈值为
              10⁻⁸。有限精度下仍可能遗漏微小差异。该输入集用于检查差异，未覆盖全部量子输入。
            </p>
          </details>
          {note && <small role="alert">{note}</small>}
        </>
      )}
    </section>
  )
}
