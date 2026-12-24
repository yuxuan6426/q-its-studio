import { ArrowUpRight } from 'lucide-react'
import { pct, wilson } from '../../lab/engine.ts'
import { fullLine, getBatch } from '../../lab/evidence.ts'
import { signedAngle } from '../../composer/interference.ts'

const archive = getBatch(fullLine, 'ramsey')
// Preserve both physical endpoints. A turn of -1° is closer to the
// repeated endpoint at 360° than to the start of this particular scan.
const sampleIndex = (angle: number) => Math.round((angle < 0 ? angle + 360 : angle) / 30)
const time = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const title = '天衍 176 · 历史对照'
export function ReferenceScan({
  angle,
  k,
  set,
  curve,
}: {
  angle: number
  k: number
  set: (angle: number) => void
  curve: (angle: number) => number
}) {
  const index = sampleIndex(angle),
    actual = index * 30
  const { shots, entries } = archive,
    row = entries[index]
  const n = row.counts[k] + row.counts[2 + k],
    adjust = Math.abs(signedAngle(actual - angle)) > 1e-7
  const [a, b] = wilson(n, shots),
    repeat = index === 0 || index === 12
  return (
    <section className="inter-archive" aria-label={title}>
      <div className="s-between wrap">
        <b>{title}</b>
        <span>
          {adjust ? '最近实测 ' : '对应实测 '}
          {actual}° · 理想 {pct(curve(actual), 2)}，实测{' '}
          <strong>
            {n} / {shots}（{pct(n / shots, 2)}）
          </strong>
        </span>
        <span className="scan-choose">
          <button
            className="s-link"
            aria-disabled={!adjust && !repeat}
            onClick={() => {
              if (adjust) set(actual === 360 ? 360 : signedAngle(actual))
              else if (repeat) set(index === 0 ? 360 : 0)
            }}
          >
            {adjust
              ? '对齐 ' + actual + '°'
              : repeat
                ? index === 0
                  ? '看 360° 复测'
                  : '看 0° 起点'
                : '角度已对齐'}
          </button>
        </span>
        <a className="s-link" href={'#research/fringe?type=ramsey&at=' + index}>
          查看扫描
          <ArrowUpRight size={14} />
        </a>
      </div>
      <small>
        Q20 读到 {k}，95% Wilson 区间为 {pct(a, 2)}–{pct(b, 2)}。
        {time.format(new Date(archive.submitted))}（北京）提交。实测用一对反向 Y 旋转代替两个 H，另测 Q26
        后合并计数。两条线路的理想读数概率相同。
        {angle < 0
          ? '负角按加 360° 对照。'
          : index === 12
            ? '此处为 360° 复测，与 0° 起点分开记录。'
            : ''}
      </small>
    </section>
  )
}
