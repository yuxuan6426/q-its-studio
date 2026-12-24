import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { Instrument, mixes, type Mix } from '../composer/music.ts'
import {
  linked,
  ordered,
  rotary,
  label,
  showGate,
  gateInfo,
  type Note,
  type Score,
} from '../composer/score.ts'

type Props = {
  score: Score
  source: Score
  resetKey: number
  head: number
  jump: (n: number) => void
  bpm: number
  mix: Mix
  skip: number[]
  gaps?: Array<{ g: Note; slot: number }>
  toggle?: (v: number) => void
  axis: (q: number) => void
}
const color = (g: Note) =>
  linked(g.op)
    ? 'link'
    : rotary(g.op)
      ? 'angle'
      : ['X', 'Y', 'SX', 'SXDG'].includes(g.op)
        ? 'flip'
        : ['H'].includes(g.op)
          ? 'super'
          : 'phase'
function usePlayback({ score, head, jump, bpm, mix }: Props) {
  const [player] = useState(() => new Instrument())
  const [running, play] = useState(false),
    [silent, mute] = useState(false)
  const [error, warn] = useState('')
  const last = useRef(0),
    raf = useRef(0)
  function stop(hold = false) {
    last.current = hold ? (player.active?.fraction() ?? 0) : 0
    cancelAnimationFrame(raf.current)
    player.stop()
    play(false)
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop(true)
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      cancelAnimationFrame(raf.current)
      player.close()
    }
  }, [player])
  useEffect(() => {
    stop()
  }, [score])
  function sound() {
    if (silent) return false
    if (player.start()) {
      warn('')
      return true
    }
    mute(true)
    warn('本机音频不可用，已切换为无声回放。')
    return false
  }
  function listen() {
    if (running) {
      stop(true)
      return
    }
    const from =
      last.current > 0 && last.current < 1
        ? last.current
        : head === score.steps || !head
          ? 0
          : (head - 1) / score.steps
    try {
      const live = player.play(score, bpm, mix, from, false, !sound())
      play(true)
      let previous = -1
      const step = () => {
        if (player.active !== live) return
        const t = live.fraction(),
          index = Math.min(score.steps, 1 + Math.floor(score.steps * t))
        if (index !== previous) {
          jump(index)
          previous = index
        }
        if (t >= 1) {
          stop()
          return
        }
        raf.current = requestAnimationFrame(step)
      }
      step()
    } catch {
      stop()
      warn('无法播放，请尝试静音后逐拍查看。')
    }
  }
  function seek(i: number) {
    stop()
    jump(i)
    if (i && sound())
      try {
        player.audition(score, i - 1, mix)
      } catch {
        warn('此浏览器无法试听。')
      }
  }
  return {
    running,
    listen,
    seek,
    silent,
    error,
    toggle: () => {
      stop(true)
      mute(!silent)
    },
  }
}

export function Player(props: Props) {
  const { source, score, skip, head, bpm, mix, toggle, axis } = props
  const sound = usePlayback(props)
  const sequence = useMemo(() => ordered(source.notes), [source])
  const points = Array.from({ length: score.steps }, (_, i) => i)
  const bars = useRef<HTMLDivElement>(null)
  const [hint, show] = useState('')
  function reveal(i: number) {
    const box = bars.current
    if (!box) return
    if (!i) {
      box.scrollLeft = 0
      return
    }
    const target = box.querySelectorAll('.beat')[i - 1]?.getBoundingClientRect()
    if (!target) return
    const frame = box.getBoundingClientRect()
    if (target.left < frame.left || target.right > frame.right)
      box.scrollLeft += target.left - frame.left + (target.width - box.clientWidth) / 2
  }
  function seek(i: number) {
    sound.seek(i)
    reveal(i)
  }
  // Seeking the active beat should also scroll it into view. Editing a
  // gate or showing probabilities for the full score should not scroll.
  useEffect(() => {
    if (sound.running) reveal(head)
  }, [head, sound.running])
  useEffect(() => {
    show('')
    reveal(0)
  }, [props.resetKey])
  useEffect(() => {
    show('')
  }, [source])
  return (
    <section className="player" aria-label="逐拍实验">
      <div className="tools">
        <div className="row">
          <button
            className="play"
            aria-label={sound.running ? '暂停回放' : '播放谱面'}
            onClick={sound.listen}
          >
            {sound.running ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={17} fill="currentColor" />
            )}
          </button>
          <button aria-label="回到起点" onClick={() => seek(0)}>
            <RotateCcw size={17} />
          </button>
          <button aria-label="静音" aria-pressed={sound.silent} onClick={sound.toggle}>
            {sound.silent ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <b>
            {bpm} BPM <span>· {mixes[mix]}</span>
          </b>
        </div>
        <button className="end" onClick={() => seek(score.steps)} aria-pressed={head === score.steps}>
          看末态
        </button>
      </div>
      <div className="matrix">
        <div className="ends">
          <small>轨道</small>
          {score.axes.map((_, q) => (
            <b key={q}>Q{q}</b>
          ))}
        </div>
        <div className="overflow" ref={bars}>
          <div className="notes" style={{ '--steps': score.steps, '--n': score.n } as CSSProperties}>
            {points.map((i) => (
              <button
                key={i}
                style={{ gridColumn: i + 1, gridRow: 1 }}
                className="beat"
                aria-pressed={head === i + 1}
                aria-label={String(i + 1).padStart(2, '0') + ' 跳转到第 ' + (i + 1) + ' 拍'}
                onClick={() => seek(i + 1)}
              >
                {String(i + 1).padStart(2, '0')}
              </button>
            ))}
            {points.flatMap((i) =>
              score.axes.map((_, q) => (
                <div
                  key={i + '-' + q}
                  className={'cell' + (i + 1 === head ? ' active' : '')}
                  style={{ gridColumn: i + 1, gridRow: q + 2 }}
                />
              )),
            )}
            {props.gaps?.map(({ g, slot }) => (
              <button
                key={'gap' + slot}
                className="missing"
                onClick={() =>
                  document
                    .getElementById('slot-' + slot)
                    ?.querySelector<HTMLButtonElement>('button')
                    ?.focus()
                }
                aria-label={'空位 ' + (slot + 1) + '，选择填法'}
                style={{
                  gridColumn: g.at + 1,
                  gridRow:
                    (g.to < 0 ? g.q : Math.min(g.q, g.to)) +
                    2 +
                    ' / span ' +
                    (g.to < 0 ? 1 : 1 + Math.abs(g.to - g.q)),
                }}
              >
                ?<span>{slot + 1}</span>
              </button>
            ))}
            {sequence.map((g, k) => {
              const first = g.to < 0 ? g.q : Math.min(g.q, g.to)
              const dark = skip.includes(k)
              const text = '第 ' + (g.at + 1) + ' 拍 ' + label(g)
              const action = () => {
                show(text + ' · ' + gateInfo[g.op][1])
                if (toggle) toggle(k)
                else seek(g.at + 1)
              }
              return (
                <button
                  key={k}
                  className={'key ' + color(g) + (g.q > first ? ' rev' : '') + (dark ? ' off' : '')}
                  aria-label={
                    (rotary(g.op) ? showGate(g.op) + ' ' + Number(g.deg.toFixed(1)) + '° · ' : '') +
                    text +
                    (toggle ? ' · 暂停此门' : ' · 听这一拍')
                  }
                  aria-pressed={toggle ? dark : undefined}
                  title={text}
                  onClick={action}
                  style={{
                    gridColumn: g.at + 1,
                    gridRow: first + 2 + ' / span ' + (g.to < 0 ? 1 : 1 + Math.abs(g.to - g.q)),
                  }}
                >
                  <strong>
                    <span className={g.op === 'SWAP' ? 'wide' : ''}>{showGate(g.op)}</span>
                    {rotary(g.op) && <small> {Number(g.deg.toFixed(1))}°</small>}
                  </strong>
                  {linked(g.op) && (
                    <>
                      <i />
                      <em />
                    </>
                  )}
                </button>
              )
            })}
          </div>
        </div>
        <div className="ends">
          <small>读出</small>
          {score.axes.map((a, q) => (
            <button key={q} aria-label={'Q' + q + ' 读出 ' + a + '，点击切换'} onClick={() => axis(q)}>
              {a}
            </button>
          ))}
        </div>
      </div>
      <div className="timeline">
        <strong>
          {head ? String(head).padStart(2, '0') : '起点'} / {score.steps}
        </strong>
        <input
          type="range"
          aria-label="回放拍号"
          value={head}
          min={0}
          max={score.steps}
          onChange={(e) => seek(+e.target.value)}
        />
      </div>
      <div className="caption">
        {sound.error ||
          hint ||
          (toggle
            ? '点门可暂停或恢复它，点右侧字母换基。拍号可以单独试听。'
            : '点门或拍号可试听，右侧字母可以换基。')}
      </div>
    </section>
  )
}
