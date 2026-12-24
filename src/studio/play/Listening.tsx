import { useMemo, useState } from 'react'
import { Download, Music2, Repeat2, X } from 'lucide-react'
import { chords, mixes, names, type Mix } from '../../composer/music.ts'
import { axisName, word, type Score } from '../../composer/score.ts'

type Props = {
  s: Score
  bpm: number
  head: number
  mix: Mix
  muted: boolean
  repeat: boolean
  setMix: (m: Mix) => void
  setBpm: (v: number) => void
  close: () => void
  save: () => void
  loop: () => void
}
export function Listening({
  s,
  bpm,
  head,
  mix,
  muted,
  setMix,
  setBpm,
  close,
  save,
  repeat,
  loop,
}: Props) {
  const [drag, setDrag] = useState<number>()
  const frames = useMemo(() => chords(s), [s])
  const frame = frames[Math.max(0, head - 1)]
  const bins = names.map((_, k) => {
    const tones = mix === 'keys' ? [] : frame.tones.filter((v) => v.key === k)
    const strikes =
      mix === 'wave'
        ? []
        : frame.keys.filter((v) => v.key === k || (v.partner !== null && (v.partner * 2 + 3) % 15 === k))
    return {
      on: head > 0 ? Math.max(0, strikes.length * 0.72, ...tones.map((x) => x.gain)) : 0,
      label: [
        ...tones.map(
          (v) =>
            word(v.i, s.n) +
            ' · ' +
            Number((100 * v.p).toFixed(2)) +
            '% · ' +
            Number(v.phase.toFixed(1)) +
            '°',
        ),
        ...strikes.map((g) => 'Q' + g.i + (g.partner === null ? '' : ' → Q' + g.partner)),
      ].join(' / '),
    }
  })
  const playTime = ((s.steps * 60) / (drag ?? bpm)).toFixed(2)
  const silence = mix === 'keys' && !frames.some((t) => t.keys.length)
  return (
    <section className="listening" aria-label="试听设置">
      <div className="tempo-box">
        <label className="r-slider">
          <span>每分钟拍数</span>
          <input
            aria-label="每分钟拍数"
            type="range"
            min={48}
            max={180}
            value={drag ?? bpm}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              setDrag(bpm)
            }}
            onChange={(e) =>
              drag === undefined ? setBpm(+e.currentTarget.value) : setDrag(+e.currentTarget.value)
            }
            onLostPointerCapture={(e) => {
              setBpm(+e.currentTarget.value)
              setDrag(undefined)
            }}
            onBlur={() => {
              if (drag !== undefined) setBpm(drag)
              setDrag(undefined)
            }}
          />
          <b>{drag ?? bpm}</b>
        </label>
        <button className="roll-icon" aria-label="收起试听设置" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="listen-tools">
        <div role="group" aria-label="声音来源">
          {(Object.keys(mixes) as Mix[]).map((key) => (
            <button aria-pressed={key === mix} key={key} onClick={() => setMix(key)}>
              {mixes[key]}
            </button>
          ))}
        </div>
        <button
          className="roll-icon listen-repeat"
          aria-label="循环播放"
          title="循环播放"
          aria-pressed={repeat}
          onClick={loop}
        >
          <Repeat2 size={16} />
        </button>
        <button className="listen-save" disabled={silence} onClick={save}>
          <Download size={15} /> 导出 WAV <span>· {playTime} 秒</span>
        </button>
      </div>
      <div className="listen-meter" aria-hidden="true">
        {bins.map(({ on, label }, index) => (
          <span key={index} title={label} className={on ? 'audible' : ''}>
            <i>
              <b style={{ height: Math.min(100, on * 100) + '%' }} />
            </i>
            <em>{names[index]}</em>
          </span>
        ))}
      </div>
      <div className="listen-text">
        <Music2 size={14} />
        <span>
          {muted ? '已静音。' : ''}
          {silence
            ? '放一个门，再听门序。'
            : mix === 'keys'
              ? '每个门发一个短音，联动门的目标轨也会响。空拍留白。'
              : '按 ' +
                axisName(s) +
                ' 试听。声音来自概率最高的至多八项，振幅决定音量，相对相位改变音色。'}
          {mix === 'blend' ? ' 短音标记门的位置。' : ''} 导出包含全部拍子。
        </span>
      </div>
    </section>
  )
}
