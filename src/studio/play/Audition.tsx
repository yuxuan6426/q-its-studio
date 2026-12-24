import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { Instrument, mixes, type Mix } from '../../composer/music.ts'
import type { Comparison } from '../../composer/duet.ts'
import { label, linked, pending, showGate, type Score } from '../../composer/score.ts'
import { precision, percentText } from '../precision.ts'
import { swatch } from './Stage.tsx'

type Props = {
  d: Comparison
  head: number
  move: (n: number) => void
  bpm: number
  mix: Mix
  muted: boolean
  blocked?: boolean
}
const names = ['原稿', '新稿']
export function Audition({ d, head, move, bpm, mix, muted, blocked }: Props) {
  const [player] = useState(() => new Instrument())
  const [active, select] = useState<0 | 1>(1)
  const [silent, mute] = useState(muted)
  const [running, run] = useState(false)
  const [warning, warn] = useState('')
  const offset = useRef<number | null>(null)
  const frame = d.frames[head]
  function pause(remember = true) {
    offset.current = remember ? (player.active?.fraction() ?? null) : null
    player.stop()
    run(false)
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) pause()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      player.close()
    }
  }, [player])
  useEffect(() => {
    if (blocked) pause()
  }, [blocked])
  useEffect(() => {
    if (!running || blocked) return
    let transport: ReturnType<Instrument['play']>
    try {
      transport = player.play(d.padded[active], bpm, mix, offset.current ?? 0, false, silent)
    } catch {
      warn('此设备暂时无法试听，可以静音逐拍查看。')
      pause(false)
      return
    }
    let raf = 0,
      previous = -1
    function tick() {
      if (player.active !== transport) return
      const progress = transport.fraction()
      const next = Math.min(d.steps, Math.floor(progress * d.steps) + 1)
      if (previous !== next) {
        move(next)
        previous = next
      }
      if (progress >= 1) {
        pause(false)
        return
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(raf)
      if (player.active === transport) {
        offset.current = transport.fraction()
        player.stop()
      }
    }
  }, [active, silent, running, d, player, bpm, mix, move])
  function unlock() {
    if (!player.start()) {
      warn('浏览器未提供音频接口，仍可无声回放。')
      mute(true)
      return false
    }
    warn('')
    return true
  }
  function toggle() {
    if (running) {
      pause()
      return
    }
    if (!silent) unlock()
    if (offset.current === null || offset.current >= 1)
      offset.current = head === 0 || head === d.steps ? 0 : (head - 1) / d.steps
    run(true)
  }
  function jump(n: number, voice = active, play = !silent) {
    pause(false)
    move(n)
    if (n > 0 && play && unlock()) {
      try {
        player.audition(d.padded[voice], n - 1, mix)
      } catch {
        warn('无法试听，请检查浏览器音频设置。')
      }
    }
  }
  function switchTo(index: 0 | 1) {
    if (index === active) return
    select(index)
    if (!running) jump(head, index)
  }
  const value = head === 0 ? '起点' : '第 ' + head + ' 拍'
  const basis = d.sameReadout
    ? '同一读出下的总变差距离'
    : d.sameWidth
      ? '两版读出方向不同'
      : d.complete
        ? '轨数不同，分别查看'
        : '原稿有门尚未连完'
  return (
    <section className="duet" aria-label="同步试听">
      <div className="duet-tools">
        <div className="duet-transport">
          <button
            type="button"
            aria-label={running ? '暂停对照' : '播放对照'}
            className="duet-go"
            onClick={toggle}
          >
            {running ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>
          <button type="button" aria-label="对照回到起点" onClick={() => jump(0)}>
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            aria-label="对照前一拍"
            aria-disabled={head === 0}
            onClick={() => {
              if (head > 0) jump(head - 1)
            }}
          >
            <ChevronLeft size={18} />
          </button>
          <span>
            {String(head).padStart(2, '0')} / {String(d.steps).padStart(2, '0')}
          </span>
          <button
            type="button"
            aria-label="对照后一拍"
            aria-disabled={head === d.steps}
            onClick={() => {
              if (head < d.steps) jump(head + 1)
            }}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="duet-voices" role="group" aria-label="对照音源">
          <span>
            {bpm} BPM · {mixes[mix]}
          </span>
          {([0, 1] as const).map((i) => (
            <button
              key={i}
              type="button"
              disabled={i === 0 && !d.complete}
              aria-pressed={i === active}
              onClick={() => switchTo(i)}
            >
              听{names[i]}
            </button>
          ))}
          <button
            aria-label="对照静音"
            aria-pressed={silent}
            onClick={() => {
              if (!silent) {
                if (!running) player.stop()
                mute(true)
              } else if (unlock()) mute(false)
            }}
          >
            {silent ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
        </div>
      </div>
      <div className="duet-roll">
        {d.padded.map((s, i) => (
          <div key={i} className={'duet-lane' + (active === i ? ' current' : '')}>
            <span>{names[i]}</span>
            <Line s={s} head={head} highlight={i === active} />
          </div>
        ))}
        <input
          aria-label="对照拍号"
          aria-valuetext={value}
          type="range"
          min="0"
          max={d.steps}
          value={head}
          onChange={(e) => jump(+e.target.value)}
        />
      </div>
      <div className="duet-targets">
        {(
          [
            ['门序', d.gate],
            ['制备态', d.state],
            ['概率', d.distribution],
          ] as const
        ).map(
          ([label, k]) =>
            k !== null && (
              <button key={label} aria-pressed={head === k} onClick={() => jump(k)}>
                {label}首次不同 · {k} 拍
              </button>
            ),
        )}
        <button onClick={() => jump(d.steps)} aria-pressed={head === d.steps}>
          看末态
        </button>
      </div>
      <div className="duet-stats">
        {frame.overlap !== null && (
          <span>
            制备态保真度 <b>{precision(frame.overlap)}</b>
          </span>
        )}
        <span>
          {basis}
          {frame.tv !== null && (
            <>
              {' '}
              <b>{frame.tv < 1e-12 ? '0%' : percentText(frame.tv, 2)}</b>
            </>
          )}
        </span>
      </div>
      {warning && (
        <div className="duet-warning" role="status">
          {warning}
        </div>
      )}
    </section>
  )
}

function Line({ s, head, highlight }: { s: Score; head: number; highlight: boolean }) {
  const step = 100 / s.steps,
    cell = Math.min(step * 0.78, 8)
  const row = (n: number) => 12 + 21 * n
  const x = (at: number) => (at + 0.5) * step
  return (
    <svg className="duet-line" width="100%" height={21 * s.n + 3} aria-hidden="true">
      {Array.from({ length: s.steps }, (_, k) => (
        <rect
          key={k}
          x={k * step + '%'}
          width={step + '%'}
          height="100%"
          fill={k === head - 1 ? (highlight ? '#354a74' : '#283b61') : k % 2 ? '#172643' : '#1b2b4a'}
        />
      ))}
      {s.axes.map((_, i) => (
        <line key={i} x1="0" x2="100%" y1={row(i)} y2={row(i)} stroke="#445676" />
      ))}
      {s.notes.map((g, i) => {
        const centre = x(g.at) + '%',
          now = g.at === head - 1
        const show = s.steps <= 15 || (s.steps <= 23 && g.op.length === 1)
        return (
          <g key={i} className={swatch(g.op)} opacity={g.at < head ? 1 : 0.6}>
            <title>{label(g)}</title>
            {linked(g.op) && !pending(g) ? (
              <>
                <line
                  x1={centre}
                  x2={centre}
                  y1={row(g.q)}
                  y2={row(g.to)}
                  stroke="#5eead4"
                  strokeWidth={now ? 2.6 : 1.8}
                />
                {[g.q, g.to].map((q, j) => (
                  <circle
                    key={j}
                    cx={centre}
                    cy={row(q)}
                    r={s.steps > 34 ? 2.7 : 4.7}
                    fill={j ? '#213455' : '#5eead4'}
                    stroke={now ? 'white' : '#5eead4'}
                    strokeWidth="1.6"
                  />
                ))}
                {show && (
                  <text
                    x={centre}
                    y={(row(g.q) + row(g.to)) / 2}
                    fill="#a2f6e9"
                    fontSize="10"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    strokeWidth={3.5}
                    paintOrder="stroke"
                    stroke="#172544"
                  >
                    {showGate(g.op)}
                  </text>
                )}
              </>
            ) : (
              <>
                <rect
                  x={x(g.at) - cell / 2 + '%'}
                  y={row(g.q) - 8}
                  width={cell + '%'}
                  height="16"
                  fill="var(--key)"
                  stroke={now ? '#fff' : 'none'}
                  strokeWidth="1.4"
                  rx={3}
                />
                {show && (
                  <text
                    x={centre}
                    y={row(g.q) + 0.5}
                    fontSize={g.op.length > 2 ? 9.5 : 11}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="white"
                  >
                    {pending(g) ? '?' : showGate(g.op)}
                  </text>
                )}
              </>
            )}
          </g>
        )
      })}
      <line
        x1={step * head + '%'}
        x2={step * head + '%'}
        y1="0"
        y2="100%"
        stroke={highlight ? '#81eee8' : '#d6deef'}
        strokeWidth="2.5"
      />
    </svg>
  )
}
