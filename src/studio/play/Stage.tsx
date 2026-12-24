import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboard,
  type PointerEvent as ReactPointer,
} from 'react'
import {
  ListMinus,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  CodeXml,
  Copy,
  Eraser,
  GripHorizontal,
  Info,
  Minus,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat2,
  RotateCcw,
  Settings2,
  StepForward,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import {
  asKey,
  beat,
  findAt,
  gateInfo,
  label,
  linked,
  ordered,
  pending,
  place,
  resize,
  rotary,
  score,
  showGate,
  symbols,
  type Note,
  type Score,
  type SymbolName,
} from '../../composer/score.ts'
import type { RollState } from '../../composer/session.ts'
import { probabilities, state } from '../../composer/wave.ts'
import { Instrument, wav } from '../../composer/music.ts'
import { diffScores } from '../../composer/scoreDiff.ts'
import { Listening } from './Listening.tsx'
import { Dialog, Help, Segments, download } from '../parts.tsx'
import { useDragSpring } from '../motion.ts'
type Paint = SymbolName | 'erase'
const primary: Paint[] = ['H', 'X', 'Z', 'RY', 'RZ', 'CX', 'CZ', 'SWAP']
export const swatch = (op: Paint) =>
  op === 'H'
    ? 'purple'
    : ['X', 'Y', 'SX', 'SXDG'].includes(op)
      ? 'blue'
      : ['Z', 'T', 'S', 'SDG', 'TDG'].includes(op)
        ? 'coral'
        : rotary(op)
          ? 'amber'
          : op === 'SWAP'
            ? 'mint'
            : linked(op)
              ? 'teal'
              : 'none'
const swatches: Record<Paint, string> = {
  H: '叠加',
  X: '翻转',
  Y: 'Y 门',
  Z: '反相',
  RY: '旋转',
  RZ: '相位',
  CX: '联动',
  CZ: '双轨 Z',
  SWAP: '交换',
  S: '90°',
  SDG: '−90°',
  T: '45°',
  TDG: '−45°',
  RX: '绕 X',
  CP: '联动相位',
  SX: '半翻转',
  SXDG: '逆翻转',
  erase: '擦除',
}
function audibleLabel(g: Note) {
  if (!rotary(g.op)) return label(g)
  const short = g.op === 'CP' ? Math.round(g.deg) : Number(g.deg.toFixed(1))
  const tail = label(g).slice(label(g).indexOf(' Q'))
  return showGate(g.op) + ' ' + short + '°' + tail + (g.deg === short ? '' : '，设置角度 ' + g.deg + '°')
}
function token(op: Paint) {
  return op === 'erase' ? <Eraser size={15} /> : showGate(op)
}
type Drop = { q: number; at: number }
type Drag = { op: Paint; base?: Note; where?: Drop; x: number; y: number }
type Props = {
  omit: (off: number[]) => void
  scan: (index: number) => void
  r: RollState
  paused: boolean
  cursor: number
  jump: (k: number) => void
  showCode: () => void
  preview?: { id: string; score: Score; title: string; pinned?: boolean } | null
  clearPreview?: () => void
}
function GateSettings({
  g,
  source,
  apply,
  close,
  scan,
  omit,
}: {
  omit?: () => void
  scan?: () => void
  g: Note
  source: Score
  apply: (s: Score) => void
  close: () => void
}) {
  const [op, change] = useState(g.op),
    [wire, q] = useState(g.q),
    [target, useTarget] = useState(g.to < 0 ? (g.q + 1) % source.n : g.to)
  const [deg, angle] = useState(rotary(g.op) ? g.deg : 90),
    [at, pos] = useState(g.at),
    [err, warn] = useState('')
  const next = beat(op, wire, at, source.n < 2 ? -1 : target, deg)
  const update = (s: Score) => {
    apply(s)
    close()
  }
  function commit(duplicate = false) {
    if (linked(op) && wire === target) {
      warn('联动门需要两条不同的轨道。')
      return
    }
    try {
      update(place(source, next, duplicate ? undefined : g))
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <Dialog title={'第 ' + (g.at + 1) + ' 拍 · ' + label(g)} onClose={close}>
      <div className="s-stack">
        <div className="s-inline wrap palette-compact">
          {symbols.map((v) => (
            <button
              key={v}
              onClick={() => change(v)}
              aria-pressed={v === op}
              className={'s-chip ' + swatch(v)}
            >
              {showGate(v)}
            </button>
          ))}
        </div>
        <Help>
          <b>{gateInfo[op][0]}</b>　{gateInfo[op][1]}
        </Help>
        <div className="note-fields">
          <label className="s-field">
            拍号
            <select value={at} onChange={(e) => pos(+e.target.value)}>
              {Array.from({ length: Math.min(64, source.steps + 1) }, (_, i) => (
                <option key={i} value={i}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          <label className="s-field">
            {linked(op) ? '起点' : '轨道'}
            <select
              value={wire}
              onChange={(e) => {
                const v = +e.target.value
                if (v === target) useTarget(wire)
                q(v)
              }}
            >
              {source.axes.map((_, i) => (
                <option key={i} value={i}>
                  Q{i}
                </option>
              ))}
            </select>
          </label>
          {linked(op) && (
            <label className="s-field">
              终点
              <select value={target} onChange={(e) => useTarget(+e.target.value)}>
                {source.axes.map((_, i) => (
                  <option key={i} disabled={i === wire} value={i}>
                    Q{i}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {linked(op) && (
          <button
            className="s-link"
            onClick={() => {
              q(target)
              useTarget(wire)
            }}
          >
            <ArrowLeftRight size={15} />
            交换两轨
          </button>
        )}
        {rotary(op) && (
          <div className="s-stack compact">
            <label className="r-slider">
              旋转角
              <input
                aria-label="旋转角"
                type="range"
                min={-360}
                max={360}
                value={Math.max(-360, Math.min(360, deg))}
                onChange={(e) => angle(+e.target.value)}
              />
              <b>{Number(deg.toFixed(4))}°</b>
            </label>
            <div className="s-between wrap">
              <Segments
                label="快捷角度"
                value={deg}
                choices={[-180, -90, -45, 45, 90, 180].map((n) => [n, n + '°'] as const)}
                set={angle}
              />
              <label>
                精确值{' '}
                <input
                  aria-label="精确度数"
                  className="s-number"
                  type="number"
                  min="-720"
                  max="720"
                  step="any"
                  value={deg}
                  onChange={(e) => angle(+e.target.value)}
                />{' '}
                °
              </label>
            </div>
          </div>
        )}
        {omit &&
          op === g.op &&
          wire === g.q &&
          at === g.at &&
          (!rotary(op) || deg === g.deg) &&
          (!linked(op) || target === g.to) && (
            <button
              className="s-link"
              onClick={() => {
                close()
                omit()
              }}
            >
              <ListMinus size={15} />
              拿掉这个门会怎样？
            </button>
          )}
        {scan &&
          rotary(g.op) &&
          op === g.op &&
          wire === g.q &&
          at === g.at &&
          deg === g.deg &&
          (!linked(op) || target === g.to) && (
            <button
              className="s-link"
              onClick={() => {
                close()
                scan()
              }}
            >
              用这个门做调参实验 <ArrowRight size={14} />
            </button>
          )}
        {err && <Help alert>{err}</Help>}
        <div className="s-between wrap">
          <button
            className="s-link danger"
            onClick={() => update({ ...source, notes: source.notes.filter((t) => t !== g) })}
          >
            <Trash2 size={15} />
            移除
          </button>
          <div className="s-inline wrap">
            <button className="s-button" onClick={() => commit(true)}>
              <Copy size={15} />
              复制一份
            </button>
            <button className="s-primary" onClick={() => commit()}>
              应用修改 <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
function Tile({
  g,
  start,
  open,
  tab,
  active = false,
  selected = false,
  diffStatus,
  modifiedNote,
}: {
  g: Note
  tab: boolean
  active?: boolean
  selected?: boolean
  diffStatus?: 'removed' | 'modified'
  modifiedNote?: Note
  start: (e: ReactPointer, g: Note) => void
  open: () => void
}) {
  const begin = g.to < 0 ? g.q : Math.min(g.to, g.q)
  const reversed = g.to >= 0 && g.q > g.to
  const span = g.to < 0 ? 1 : Math.abs(g.to - g.q) + 1
  const two = linked(g.op) && g.to >= 0
  const style = { gridColumn: g.at + 1, gridRow: begin + 1 + ' / span ' + span }
  return (
    <div
      className={
        'note-wrap ' +
        swatch(g.op) +
        (two ? ' linked' : '') +
        (reversed ? ' reverse' : '') +
        (active ? ' is-playing' : '') +
        (selected ? ' is-selected' : '') +
        (diffStatus ? ' diff-' + diffStatus : '')
      }
      style={style}
      data-note={g.at + ':' + g.q}
    >
      <button
        tabIndex={tab ? 0 : -1}
        data-slot={g.q + ':' + g.at}
        className={'note' + (pending(g) ? ' hanging' : '')}
        title={label(g) + ' · 点击修改，拖动换拍'}
        aria-label={'第 ' + (g.at + 1) + ' 拍 ' + audibleLabel(g)}
        onClick={open}
        onPointerDown={(e) => start(e, g)}
      >
        {two ? (
          <>
            <span className="link-line" />
            <i className={'pin' + (g.op === 'SWAP' ? ' is-swap' : '')}>
              {g.op === 'SWAP' && <X size={14} strokeWidth={2.2} />}
            </i>
            <span className="join-label">{g.op === 'CP' ? Math.round(g.deg) + '°' : g.op}</span>
            <i
              className={
                'target' + (g.op === 'CZ' || g.op === 'CP' ? ' is-dot' : g.op === 'SWAP' ? ' is-swap' : '')
              }
            >
              {g.op === 'CZ' || g.op === 'CP' ? (
                <span />
              ) : g.op === 'SWAP' ? (
                <X size={14} strokeWidth={2.2} />
              ) : (
                <Plus size={16} strokeWidth={2} />
              )}
            </i>
          </>
        ) : (
          <span className="chip-face">
            {showGate(g.op)}
            {rotary(g.op) && (
              <>
                {' '}
                <small>{Number(g.deg.toFixed(1))}°</small>
              </>
            )}
            {pending(g) && <sup>?</sup>}
          </span>
        )}
      </button>
      {diffStatus === 'removed' && (
        <span className="diff-badge del" aria-hidden="true">
          −
        </span>
      )}
      {diffStatus === 'modified' && modifiedNote && (
        <span className="diff-badge" aria-hidden="true">
          {rotary(modifiedNote.op) ? Number(modifiedNote.deg.toFixed(1)) + '°' : showGate(modifiedNote.op)}
        </span>
      )}
    </div>
  )
}
function GhostTile({
  g,
  kind,
  shiftHint = false,
}: {
  g: { op: SymbolName; q: number; to: number; deg: number; at: number }
  kind: 'drop' | 'added'
  shiftHint?: boolean
}) {
  const begin = g.to < 0 ? g.q : Math.min(g.to, g.q)
  const reversed = g.to >= 0 && g.q > g.to
  const span = g.to < 0 ? 1 : Math.abs(g.to - g.q) + 1
  const two = linked(g.op) && g.to >= 0
  const style = { gridColumn: g.at + 1, gridRow: begin + 1 + ' / span ' + span }
  return (
    <div
      className={
        'note-wrap ghost-wrap ' +
        (kind === 'drop' ? 'drop-ghost ' : 'diff-added ') +
        swatch(g.op) +
        (two ? ' linked' : '') +
        (reversed ? ' reverse' : '')
      }
      style={style}
      aria-hidden="true"
    >
      <div className="note ghost-note">
        {two ? (
          <>
            <span className="link-line" />
            <i className={'pin' + (g.op === 'SWAP' ? ' is-swap' : '')}>
              {g.op === 'SWAP' && <X size={14} strokeWidth={2.2} />}
            </i>
            <span className="join-label">{g.op === 'CP' ? Math.round(g.deg) + '°' : g.op}</span>
            <i
              className={
                'target' + (g.op === 'CZ' || g.op === 'CP' ? ' is-dot' : g.op === 'SWAP' ? ' is-swap' : '')
              }
            >
              {g.op === 'CZ' || g.op === 'CP' ? (
                <span />
              ) : g.op === 'SWAP' ? (
                <X size={14} strokeWidth={2.2} />
              ) : (
                <Plus size={16} strokeWidth={2} />
              )}
            </i>
          </>
        ) : (
          <span className="chip-face">
            {showGate(g.op)}
            {rotary(g.op) && <small>{Number(g.deg.toFixed(1))}°</small>}
            {linked(g.op) && g.to < 0 && <sup>?</sup>}
          </span>
        )}
        {kind === 'added' && <span className="diff-badge add">+</span>}
        {shiftHint && <span className="shift-badge">顺延 →</span>}
      </div>
    </div>
  )
}
export function Stage({ omit, scan, r, cursor, jump, showCode, paused, preview, clearPreview }: Props) {
  const { score: s, muted, bpm } = r.data
  const [paint, tool] = useState<Paint>('H'),
    [more, expand] = useState(false),
    [repeat, loop] = useState(false)
  const [running, play] = useState(false),
    [info, dialog] = useState<Note | 'clear' | 'help'>()
  const [quickSlot, setQuickSlot] = useState<{ at: number; q: number; op: SymbolName } | null>(null)
  const [draft, select] = useState<Note>()
  const [drag, move] = useState<Drag>()
  const [rate, changeRate] = useState(false)
  const mix = r.data.mix ?? 'blend'
  const resume = useRef<number | null>(null),
    line = useRef<HTMLElement>(null),
    dragGhostRef = useRef<HTMLDivElement>(null)
  const tempoButton = useRef<HTMLButtonElement>(null)
  const grid = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null)
  const [overflow, showOverflow] = useState(false)
  useDragSpring(dragGhostRef, !!drag, drag?.x ?? 0, drag?.y ?? 0)
  const diff = useMemo(() => (preview ? diffScores(s, preview.score) : null), [preview, s])
  const quickGate = quickSlot
    ? s.notes.find(
        (g) =>
          g.at === quickSlot.at &&
          g.q === quickSlot.q &&
          g.op === quickSlot.op &&
          rotary(g.op) &&
          !pending(g),
      )
    : undefined
  useLayoutEffect(() => {
    const rail = viewport.current
    if (!rail) return
    const measure = () => showOverflow(rail.scrollWidth > rail.clientWidth + 2)
    const observer = new ResizeObserver(measure)
    observer.observe(rail)
    measure()
    return () => observer.disconnect()
  }, [s.steps, s.n])
  const instrument = useRef(new Instrument()),
    block = useRef(false)
  const stopDrag = useRef<(() => void) | null>(null)
  const signature = asKey(s) + s.steps
  const incomplete = s.notes.filter(pending)
  const hanging = draft && s.notes.includes(draft) ? draft : incomplete.find((g) => g.op === paint)
  const head = cursor < 0 ? s.steps : Math.min(cursor, s.steps)
  const p = probabilities(state(s, true, head, 0, true))
  function stop(pause = false) {
    resume.current = pause ? (instrument.current.active?.fraction() ?? null) : null
    play(false)
    instrument.current.stop()
  }
  function saveAudio() {
    try {
      download(
        'qits-' + mix + '-' + bpm + 'bpm.wav',
        wav(instrument.current.get(s, bpm, mix)),
        'audio/wav',
      )
    } catch {
      r.warn('声音文件生成失败。请检查谱面或刷新后重试。')
    }
  }
  function update(v: Score) {
    stop()
    jump(-1)
    select(undefined)
    r.edit(v)
  }
  function sound(q: number, k: number) {
    if (!muted) instrument.current.tap(q, k)
  }
  function toggleAudio() {
    if (muted && !instrument.current.start()) {
      r.warn('浏览器未提供音频接口，仍可无声回放。')
      return
    }
    if (!running) {
      if (muted) instrument.current.tap(0, 0)
      else instrument.current.stop()
    }
    r.update({ muted: !muted })
  }
  useEffect(() => {
    if (paused || info) {
      stop()
      setQuickSlot(null)
    }
  }, [paused, info])
  useEffect(() => {
    if (!quickGate) return
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickSlot(null)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [quickGate])
  useEffect(
    () => () => {
      instrument.current.close()
      stopDrag.current?.()
    },
    [],
  )
  useEffect(() => {
    stop()
    jump(-1)
    dialog(undefined)
  }, [signature])
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) stop()
    }
    const onDialog = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.closest('dialog[open]')) stop()
    }
    document.addEventListener('focusin', onDialog)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('focusin', onDialog)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  useEffect(() => {
    if (cursor < 0) {
      stop()
    }
  }, [cursor])
  // A single buffer provides the clock. Slow rendering may skip a visual
  // frame, but it cannot add time to a beat or schedule a chord twice.
  useEffect(() => {
    if (!running || paused || info || cursor < 0) return
    const player = instrument.current
    let transport: ReturnType<Instrument['play']>
    try {
      transport = player.play(s, bpm, mix, resume.current ?? 0, repeat, muted)
    } catch {
      r.warn('设备暂时无法试听。请切换为静音后再播放。')
      stop()
      return
    }
    let id = 0,
      previous = -1
    const tick = () => {
      if (player.active !== transport) return
      const progress = transport.fraction(),
        next = Math.min(s.steps, Math.floor(progress * s.steps) + 1)
      if (line.current)
        line.current.style.transform = 'translate3d(' + (progress * 100).toFixed(3) + '%, 0, 0)'
      if (next !== previous) {
        jump(next)
        previous = next
      }
      if (progress >= 1) {
        stop()
        return
      }
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => {
      cancelAnimationFrame(id)
      if (player.active === transport) {
        resume.current = transport.fraction()
        player.stop()
      }
    }
  }, [running, signature, repeat, bpm, mix, muted, paused, info])
  useLayoutEffect(() => {
    const scroll = viewport.current,
      body = grid.current
    if (!scroll || !body || cursor < 0) return
    const a = ((Math.max(1, head) - 1) * body.offsetWidth) / s.steps,
      z = (head * body.offsetWidth) / s.steps
    if (a < scroll.scrollLeft) scroll.scrollLeft = a
    else if (z > scroll.scrollLeft + scroll.clientWidth - 1)
      scroll.scrollLeft = z - scroll.clientWidth + 1
  }, [cursor, head, s.steps])
  function playPause() {
    if (running) {
      stop(true)
      return
    }
    if (!muted) instrument.current.start()
    if (resume.current === null || resume.current >= 1)
      resume.current = cursor <= 0 || cursor >= s.steps ? 0 : (cursor - 1) / s.steps
    jump(Math.min(s.steps, Math.floor(resume.current * s.steps) + 1))
    play(true)
  }
  function scrub(n: number) {
    stop()
    jump(n)
    if (!muted && n > 0 && instrument.current.start()) instrument.current.audition(s, n - 1, mix)
  }
  function choose(op: Paint) {
    if (block.current) return
    tool(op)
    select(undefined)
    if (op !== 'erase') sound(0, symbols.indexOf(op))
  }
  function erase(g: Note) {
    update({ ...s, notes: s.notes.filter((x) => x !== g) })
  }
  function add(q: number, at: number, op: Paint = paint, original?: Note) {
    const current = findAt(s, q, at)
    if (op === 'erase') {
      if (current) erase(current)
      return
    }
    if (original?.q === q && original.at === at) return
    let g: Note
    if (original) {
      let to = original.to
      if (to >= 0) {
        const delta = q - original.q
        to += delta
        if (to < 0 || to >= s.n) {
          r.warn('联动门的两端都要留在谱面内。')
          return
        }
      }
      g = { ...original, q, at, to }
    } else if (hanging && hanging.at === at && hanging.q !== q && (op === paint || op === hanging.op)) {
      original = hanging
      g = { ...hanging, to: q }
    } else g = beat(op, q, at)
    try {
      const next = place(s, g, original)
      update(next)
      if (pending(g)) select(g)
      sound(q, symbols.indexOf(g.op))
    } catch (e) {
      r.warn((e as Error).message)
    }
  }
  function wire(t: Note) {
    if (block.current) return
    if (paint === 'erase') {
      erase(t)
      return
    }
    if (hanging && t.at === hanging.at && t !== hanging && pending(t)) {
      r.warn('这一拍有两个待连接的门。可点各自的门，直接设定终点。')
      return
    }
    if (rotary(t.op) && !pending(t)) {
      stop()
      setQuickSlot((cur) =>
        cur && cur.at === t.at && cur.q === t.q && cur.op === t.op
          ? null
          : { at: t.at, q: t.q, op: t.op },
      )
      return
    }
    setQuickSlot(null)
    stop()
    dialog(t)
  }
  function startDrag(e: ReactPointer, op: Paint, base?: Note) {
    if (e.button !== 0 || !e.isPrimary || op === 'erase') return
    stopDrag.current?.()
    block.current = false
    const a = e.clientX,
      b = e.clientY
    let moved = false,
      active: Drop | undefined
    const where = (x: number, y: number) => {
      if (!grid.current) return
      const box = grid.current.getBoundingClientRect()
      const q = Math.floor(((y - box.top) * s.n) / box.height),
        at = Math.floor(((x - box.left) * s.steps) / box.width)
      return q >= 0 && q < s.n && at >= 0 && at < s.steps ? { q, at } : undefined
    }
    // Drag relative to the exact grab point, including the lower pin
    // and the connector. Clamping must move the entire linked gate.
    const origin = where(a, b)
    const dropAt = (x: number, y: number) => {
      const here = where(x, y)
      if (!base || base.to < 0 || !here || !origin) return here
      const low = Math.min(base.q, base.to),
        high = Math.max(base.q, base.to)
      return { ...here, q: base.q + Math.max(-low, Math.min(s.n - 1 - high, here.q - origin.q)) }
    }
    const over = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (!moved && Math.hypot(ev.clientX - a, ev.clientY - b) < 6) return
      moved = true
      block.current = true
      const x = ev.clientX,
        y = ev.clientY
      active = dropAt(x, y)
      const rail = viewport.current
      if (rail && active) {
        const box = rail.getBoundingClientRect()
        if (x < box.left + 13) rail.scrollLeft -= 12
        if (x > box.right - 13) rail.scrollLeft += 12
      }
      move({ x, y, op, base, where: active })
    }
    const done = () => {
      window.removeEventListener('pointermove', over)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      move(undefined)
      window.setTimeout(() => {
        block.current = false
      }, 0)
      stopDrag.current = null
    }
    const cancel = () => done()
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (moved) {
        ev.preventDefault()
        active = dropAt(ev.clientX, ev.clientY)
        if (active) add(active.q, active.at, op, base)
      }
      done()
    }
    stopDrag.current = done
    window.addEventListener('pointermove', over)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
  }
  function tracks(n: number) {
    try {
      update(resize(s, n))
    } catch (e) {
      r.warn((e as Error).message)
    }
  }
  // One Tab stop for all cells. A connector is a single stop, even
  // when the cursor arrives on the lower wire of a reversed operation.
  const [slot, setSlot] = useState<Drop>({ q: 0, at: 0 }),
    [beatTab, tabBeat] = useState(0)
  const restore = useRef<Drop | null>(null)
  const bounded = ({ q, at }: Drop) => ({
    q: Math.max(0, Math.min(s.n - 1, q)),
    at: Math.max(0, Math.min(s.steps - 1, at)),
  })
  const readySlot = bounded(slot)
  const under = findAt(s, readySlot.q, readySlot.at)
  function focusSlot(point: Drop) {
    const next = bounded(point),
      hit = findAt(s, next.q, next.at)
    const el = grid.current?.querySelector<HTMLButtonElement>(
      '[data-slot="' + (hit?.q ?? next.q) + ':' + next.at + '"]',
    )
    if (!el) return
    el.focus()
    setSlot(next)
  }
  useLayoutEffect(() => {
    if (restore.current) {
      focusSlot(restore.current)
      restore.current = null
    }
  }, [signature])
  function onCellKey(e: ReactKeyboard<HTMLDivElement>) {
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
      restore.current = readySlot
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    const { key } = e
    if (
      ![
        'ArrowLeft',
        'ArrowRight',
        'ArrowDown',
        'ArrowUp',
        'Home',
        'End',
        'Backspace',
        'Delete',
        ' ',
        'Enter',
      ].includes(key)
    )
      return
    const next = { ...readySlot }
    if (key === 'Enter' || key === ' ') {
      restore.current = next
      return
    }
    e.preventDefault()
    if (key === 'ArrowLeft') next.at--
    if (key === 'ArrowRight') next.at++
    if (key === 'ArrowUp')
      next.q = (under?.to != null && under.to >= 0 ? Math.min(under.to, under.q) : next.q) - 1
    if (key === 'ArrowDown')
      next.q = (under?.to != null && under.to >= 0 ? Math.max(under.to, under.q) : next.q) + 1
    if (key === 'Home') next.at = 0
    if (key === 'End') next.at = s.steps - 1
    if (key === 'Delete' || key === 'Backspace') {
      if (under) {
        restore.current = next
        erase(under)
      }
      return
    }
    focusSlot(next)
  }
  const indices = Array.from({ length: s.steps }, (_, i) => i)
  const boardStyle = { '--n': s.n, '--steps': s.steps } as CSSProperties
  const extras = symbols.filter((k) => !primary.includes(k))
  const buttonFor = (op: Paint) => (
    <button
      key={op}
      className={'keycap ' + swatch(op)}
      onPointerDown={(e) => startDrag(e, op)}
      aria-pressed={op === paint}
      aria-label={op === 'erase' ? '擦除 · 橡皮擦' : '选择 ' + op + ' ' + swatches[op]}
      title={op === 'erase' ? '点已有的门移除' : gateInfo[op][1]}
      onClick={() => choose(op)}
    >
      <b>{token(op)}</b>
      <span>{swatches[op]}</span>
    </button>
  )
  return (
    <section className="player-stage" aria-label="编排谱面">
      <div className="player-deck">
        <div className="deck-tools">
          <div className="deck-start">
            <button
              className="roll-play"
              onClick={playPause}
              aria-label={running ? '暂停回放' : '播放谱面'}
            >
              {running ? <Pause fill="currentColor" size={15} /> : <Play fill="currentColor" size={15} />}
            </button>
            <button className="roll-icon" onClick={() => scrub(0)} title="回到起点" aria-label="回到起点">
              <RotateCcw size={16} />
            </button>
            <button
              className="roll-icon"
              onClick={() => scrub(head >= s.steps ? 1 : head + 1)}
              title="前进一拍"
              aria-label="前进一拍"
            >
              <StepForward size={17} />
            </button>
            <button
              className="roll-icon deck-repeat"
              aria-label="循环播放"
              title="循环播放"
              aria-pressed={repeat}
              onClick={() => loop(!repeat)}
            >
              <Repeat2 size={17} />
            </button>
            <div className="deck-rule" />
            <button
              className="roll-icon"
              onClick={toggleAudio}
              aria-label={muted ? '开启声音' : '静音'}
              title={muted ? '开启声音' : '静音'}
            >
              {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <button
              ref={tempoButton}
              className="tempo"
              title="设置节拍、音色与导出 WAV"
              aria-label={bpm + ' BPM 听谱 播放速度与音色'}
              aria-expanded={rate}
              onClick={() => changeRate(!rate)}
            >
              {bpm} <span>BPM</span>
              <span className="tempo-listen">听谱</span>
              <ChevronDown size={13} />
            </button>
          </div>
          <div className="deck-end">
            <span className="deck-message">
              {hanging
                ? '在第 ' + (hanging.at + 1) + ' 拍点另一轨，完成 ' + hanging.op
                : incomplete.length
                  ? incomplete.length + ' 个门未接好，点门选择终点'
                  : cursor < 0
                    ? overflow
                      ? '点格放门，横滑看各拍'
                      : '点格放门，拖动换拍'
                    : '第 ' +
                      cursor +
                      ' 拍 · ' +
                      (s.notes
                        .filter((g) => g.at === cursor - 1)
                        .map(label)
                        .join('、') || (cursor ? '延音' : '初态'))}
            </span>
            <div className="roll-counter" role="group" aria-label="轨道数量">
              <button
                className="roll-icon"
                disabled={s.n === 1}
                aria-label="减少一轨"
                onClick={() => tracks(s.n - 1)}
              >
                <Minus size={12} />
              </button>
              <span>{s.n} 轨</span>
              <button
                className="roll-icon"
                disabled={s.n === 6}
                aria-label="增加一轨"
                onClick={() => tracks(s.n + 1)}
              >
                <Plus size={12} />
              </button>
            </div>
            <div className="roll-counter" role="group" aria-label="拍数">
              <button
                className="roll-icon"
                aria-label="减少四拍"
                disabled={s.steps <= 4 || s.notes.some((g) => g.at >= s.steps - 4)}
                onClick={() => update({ ...s, steps: s.steps - 4 })}
              >
                <Minus size={12} />
              </button>
              <span>{s.steps} 拍</span>
              <button
                className="roll-icon"
                aria-label="增加四拍"
                disabled={s.steps >= 64}
                onClick={() => update({ ...s, steps: Math.min(64, s.steps + 4) })}
              >
                <Plus size={12} />
              </button>
            </div>
            <div className="deck-rule" />
            <button
              className="roll-icon"
              aria-label="撤销编排"
              title="撤销 Ctrl + Z"
              disabled={!r.canUndo}
              onClick={() => r.undo()}
            >
              <Undo2 size={15} />
            </button>
            <button
              className="roll-icon"
              aria-label="重做编排"
              title="重做"
              disabled={!r.canRedo}
              onClick={() => r.undo(true)}
            >
              <Redo2 size={15} />
            </button>
            <button
              className="roll-icon"
              aria-label="清空谱面"
              title="清空谱面"
              disabled={!s.notes.length}
              onClick={() => {
                stop()
                dialog('clear')
              }}
            >
              <Trash2 size={15} />
            </button>
            <button
              className="roll-code"
              title="编辑谱面代码"
              onClick={() => {
                stop()
                showCode()
              }}
            >
              <CodeXml size={15} />
              <span>代码</span>
            </button>
            <button
              className="roll-icon"
              title="如何编排与试听"
              aria-label="如何编排与试听"
              onClick={() => dialog('help')}
            >
              <Info size={15} />
            </button>
          </div>
        </div>
        {rate && (
          <Listening
            s={s}
            bpm={bpm}
            mix={mix}
            muted={muted}
            repeat={repeat}
            loop={() => loop(!repeat)}
            head={head}
            setMix={(mix) => r.update({ mix })}
            setBpm={(n) => r.update({ bpm: n })}
            close={() => {
              changeRate(false)
              tempoButton.current?.focus()
            }}
            save={saveAudio}
          />
        )}
        {preview && diff && (
          <div className="preview-banner micro-pop" role="status">
            <span className="preview-dot" aria-hidden="true" />
            <span>
              改动预览 ·{' '}
              {diff.sameGrid
                ? `新增 ${diff.added.length} · 修改 ${diff.modified.length} · 移除 ${diff.removed.length}` +
                  (diff.axisChanges.length ? ` · 读出基调整 ${diff.axisChanges.length}` : '')
                : `草稿为 ${preview.score.n} 轨（当前 ${s.n} 轨），已在下方输出区对照预期`}
            </span>
            {preview.pinned && clearPreview && (
              <button type="button" className="preview-exit" onClick={clearPreview}>
                退出预览
              </button>
            )}
          </div>
        )}
        <div className={'sheet-area n' + s.n} style={boardStyle}>
          <div className="track-head">
            <small>轨道</small>
            {s.axes.map((_, q) => (
              <div key={q}>
                <b>Q{q}</b>
                <i />
              </div>
            ))}
          </div>
          <div className="sheet-scroll" ref={viewport} tabIndex={-1}>
            <div className="bar-wrap">
              <div className="bar-time" role="group" aria-label="拍号，左右键移动，回车定位">
                {indices.map((i) => (
                  <button
                    key={i}
                    tabIndex={i === Math.min(s.steps - 1, beatTab) ? 0 : -1}
                    onFocus={() => tabBeat(i)}
                    onKeyDown={(e) => {
                      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
                      e.preventDefault()
                      const next =
                        e.key === 'Home'
                          ? 0
                          : e.key === 'End'
                            ? s.steps - 1
                            : e.key === 'ArrowRight'
                              ? i + 1
                              : i - 1
                      ;(
                        e.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined
                      )?.focus()
                    }}
                    aria-label={String(i + 1).padStart(2, '0') + ' 回到第 ' + (i + 1) + ' 拍'}
                    aria-pressed={cursor === i + 1}
                    onClick={() => scrub(i + 1)}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </button>
                ))}
              </div>
              <div
                className="note-grid"
                ref={grid}
                role="group"
                aria-label="谱面，方向键移动，回车放置或编辑，删除键移除"
                onKeyDown={onCellKey}
                onFocus={(e) => {
                  const point = (e.target as HTMLElement).dataset.slot
                  if (point) {
                    const [q, at] = point.split(':').map(Number)
                    setSlot({ q, at })
                  }
                }}
                onBlur={(e) => {
                  if (e.relatedTarget && !grid.current?.contains(e.relatedTarget as Node))
                    restore.current = null
                }}
              >
                {s.axes.flatMap((_, q) =>
                  indices.map((i) => {
                    const hit = findAt(s, q, i)
                    const hovering = drag?.where?.q === q && drag.where.at === i
                    const pick = hanging && i === hanging.at && q !== hanging.q && !hit
                    return (
                      <button
                        key={q + ':' + i}
                        data-slot={hit ? undefined : q + ':' + i}
                        tabIndex={!hit && q === readySlot.q && i === readySlot.at ? 0 : -1}
                        disabled={!!hit}
                        className={
                          'roll-cell ' +
                          (hovering ? 'drop ' : pick ? 'connect ' : '') +
                          (cursor === i + 1 ? 'current ' : '') +
                          (i % 4 === 0 ? 'first' : '')
                        }
                        aria-label={'Q' + q + ' 第 ' + (i + 1) + ' 拍' + (pick ? ' 连接目标' : ' 空格')}
                        aria-hidden={!!hit}
                        style={{ gridColumn: i + 1, gridRow: q + 1 }}
                        onClick={() => {
                          if (!block.current) add(q, i)
                        }}
                      >
                        <span>{pick ? '＋' : '+'}</span>
                      </button>
                    )
                  }),
                )}
                {ordered(s.notes).map((g) => {
                  const isRemoved = diff?.sameGrid && diff.removed.includes(g)
                  const modMatch = diff?.sameGrid
                    ? diff.modified.find((m) => m.from === g)
                    : undefined
                  return (
                    <Tile
                      key={g.at + ':' + g.q}
                      g={g}
                      tab={under === g}
                      active={cursor > 0 && g.at === cursor - 1}
                      selected={quickGate === g}
                      diffStatus={isRemoved ? 'removed' : modMatch ? 'modified' : undefined}
                      modifiedNote={modMatch?.to}
                      start={(e, t) => startDrag(e, t.op, t)}
                      open={() => wire(g)}
                    />
                  )
                })}
                {diff?.sameGrid &&
                  diff.added
                    .filter((g) => g.at < s.steps)
                    .map((g, i) => <GhostTile key={'add-' + i} g={g} kind="added" />)}
                {drag?.where && drag.op !== 'erase' && (() => {
                  const q = drag.where.q,
                    at = drag.where.at
                  const to = drag.base && drag.base.to >= 0 ? drag.base.to + (q - drag.base.q) : -1
                  if (drag.base && drag.base.q === q && drag.base.at === at) return null
                  const occ = findAt(s, q, at)
                  const willShift = !!occ && occ !== drag.base
                  return (
                    <GhostTile
                      g={{
                        op: drag.op,
                        q,
                        to,
                        deg: drag.base ? drag.base.deg : 90,
                        at,
                      }}
                      kind="drop"
                      shiftHint={willShift}
                    />
                  )
                })()}
                {cursor > 0 && (
                  <div className="play-head-track" aria-hidden="true">
                    <i
                      ref={line}
                      className={'play-head' + (running ? ' travel' : '')}
                      style={{
                        transform: 'translate3d(' + (((cursor - 0.5) * 100) / s.steps).toFixed(3) + '%, 0, 0)',
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="track-meters">
            <small>读出</small>
            {s.axes.map((axis, q) => {
              const sum = p.reduce((a, x, i) => a + ((i >> q) & 1 ? x : 0), 0)
              const axisDiff = diff?.sameGrid ? diff.axisChanges.find((c) => c.q === q) : undefined
              return (
                <div key={q}>
                  <button
                    className={axisDiff ? 'axis-diff' : undefined}
                    aria-label={'Q' + q + ' 读出 ' + axis + '，点击切换测量基'}
                    title={
                      'Q' +
                      q +
                      ' 测 ' +
                      axis +
                      ' · 读到 1 的概率 ' +
                      (sum * 100).toFixed(2) +
                      '%' +
                      (axisDiff ? '（草稿改为 ' + axisDiff.to + '）' : '')
                    }
                    onClick={() => {
                      const axes = [...s.axes]
                      axes[q] = axis === 'Z' ? 'X' : axis === 'X' ? 'Y' : 'Z'
                      update({ ...s, axes })
                    }}
                  >
                    <span style={{ transform: 'scaleY(' + sum.toFixed(4) + ')' }} />
                    <b>{axisDiff ? axis + '→' + axisDiff.to : axis}</b>
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {quickGate && (
        <div className="angle-popover micro-pop" role="region" aria-label="旋转角微调">
          <div className="angle-popover-head">
            <div className="s-inline wrap">
              <span className={'angle-tag ' + swatch(quickGate.op)}>{showGate(quickGate.op)}</span>
              <b>
                第 {quickGate.at + 1} 拍 · Q{quickGate.q}
                {quickGate.to >= 0 ? ' → Q' + quickGate.to : ''}
              </b>
              <span className="angle-readout">{Number(quickGate.deg.toFixed(2))}°</span>
            </div>
            <div className="s-inline">
              <button
                type="button"
                className="s-link"
                onClick={() => {
                  const g = quickGate
                  setQuickSlot(null)
                  dialog(g)
                }}
              >
                完整参数
              </button>
              <button
                type="button"
                className="s-icon"
                aria-label="关闭角度微调"
                onClick={() => setQuickSlot(null)}
              >
                <X size={15} />
              </button>
            </div>
          </div>
          <div className="angle-popover-body">
            <input
              aria-label="实时旋转角"
              type="range"
              min={-360}
              max={360}
              step={1}
              value={Math.max(-360, Math.min(360, quickGate.deg))}
              onChange={(e) => {
                const nextDeg = +e.target.value
                try {
                  r.edit(place(s, { ...quickGate, deg: nextDeg }, quickGate))
                } catch {
                  /* ignore invalid transient */
                }
              }}
            />
            <label className="angle-num-label">
              <input
                aria-label="精确角度值"
                className="s-number"
                type="number"
                min="-720"
                max="720"
                step="any"
                value={quickGate.deg}
                onChange={(e) => {
                  const val = +e.target.value
                  if (!Number.isFinite(val)) return
                  try {
                    r.edit(place(s, { ...quickGate, deg: val }, quickGate))
                  } catch {
                    /* ignore out-of-range */
                  }
                }}
              />
              <span>°</span>
            </label>
          </div>
          <div className="angle-popover-foot">
            <div className="angle-presets" role="group" aria-label="常用角度">
              {[-180, -90, -45, 45, 90, 180].map((val) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={Math.abs(quickGate.deg - val) < 1e-4}
                  onClick={() => {
                    try {
                      r.edit(place(s, { ...quickGate, deg: val }, quickGate))
                    } catch {
                      /* ignore */
                    }
                  }}
                >
                  {val}°
                </button>
              ))}
            </div>
            <div className="s-inline wrap">
              {!r.busy && !r.mission && !incomplete.length && (
                <>
                  <button
                    type="button"
                    className="s-link"
                    onClick={() => {
                      const idx = ordered(s.notes).indexOf(quickGate)
                      setQuickSlot(null)
                      if (idx >= 0) omit([idx])
                    }}
                  >
                    拿掉这个门会怎样？
                  </button>
                  <button
                    type="button"
                    className="s-link"
                    onClick={() => {
                      const idx = ordered(s.notes).indexOf(quickGate)
                      setQuickSlot(null)
                      if (idx >= 0) scan(idx)
                    }}
                  >
                    调参实验
                  </button>
                </>
              )}
              <button
                type="button"
                className="s-link danger"
                onClick={() => {
                  const target = quickGate
                  setQuickSlot(null)
                  erase(target)
                }}
              >
                移除
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="palette">
        <div className="palette-row">
          <div className="keys">
            {primary.map(buttonFor)}
            {buttonFor('erase')}
            <button className="keycap all-keys" aria-expanded={more} onClick={() => expand(!more)}>
              <b>
                <Settings2 size={15} />
              </b>
              <span>{more ? '收起' : '更多'}</span>
            </button>
          </div>
          {!r.mission && s.notes.length > 0 && !incomplete.length && (
            <button
              type="button"
              disabled={r.busy}
              className="s-link try-omit"
              onClick={() => {
                stop()
                omit([])
              }}
              title="暂时跳过门，听听两版的区别"
            >
              <ListMinus size={14} />
              拆门试听
            </button>
          )}
        </div>
        {more && <div className="keys extra">{extras.map(buttonFor)}</div>}
        <div className="paint-intro">
          <GripHorizontal size={14} />
          <b>{paint === 'erase' ? '橡皮擦' : showGate(paint) + ' · ' + gateInfo[paint][0]}</b>
          <span>{paint === 'erase' ? '点击门来移除，可以撤销。' : gateInfo[paint][1]}</span>
        </div>
      </div>
      {drag && (
        <div
          ref={dragGhostRef}
          className={'drag-note ' + swatch(drag.op)}
          aria-hidden="true"
        >
          {token(drag.op)}
        </div>
      )}
      {info === 'clear' && (
        <Dialog title="清空谱面？" onClose={() => dialog(undefined)}>
          <div className="s-stack">
            <p>共 {s.notes.length} 个门，作品架与运行记录会保留，可以撤销这次修改。</p>
            <button
              className="s-primary"
              onClick={() => {
                update(score(s.n, [], s.axes, s.steps))
                dialog(undefined)
              }}
            >
              清空所有门
            </button>
          </div>
        </Dialog>
      )}
      {info === 'help' && (
        <Dialog title="从第一拍开始" onClose={() => dialog(undefined)}>
          <div className="s-stack">
            <p>
              选下方一个门，点击空拍或直接拖进轨道。点击已有的门可以调整参数和位置。拖到已占据的格子时，后面的门会自动顺延一拍。
            </p>
            <p>
              每条轨道是一个量子比特。CX、CZ、SWAP、CP
              要连两轨，先点起点，再点同一拍另一轨。只连了一端时，播放会跳过它，点击调优可以补全。
            </p>
            <p>
              播放依次呈现每一拍结束时的理想状态。右侧 X、Y、Z
              选择读出方向，计数始终在完整线路结束后采集。实际执行时，空拍只影响试听节奏。
            </p>
            <p>
              横向滑动拍号区可浏览较长的谱面。用 Tab 进入拍号或网格，方向键移动，Home 和 End
              跳到两端。回车放置或编辑，Delete 移除，Ctrl + Z 撤销，Ctrl + S 保存。
            </p>
            <Help>
              格子的音高按比特串编号分配给五声音阶，最多同时播放概率最高的八个结果。振幅影响音量，相对相位影响泛音。声音是软件合成的听觉提示，无法替代测量。
            </Help>
          </div>
        </Dialog>
      )}
      {info && typeof info === 'object' && (
        <GateSettings
          omit={
            r.busy || r.mission || incomplete.length
              ? undefined
              : () => omit([ordered(s.notes).indexOf(info)])
          }
          scan={
            r.busy || r.mission || s.notes.some(pending)
              ? undefined
              : () => scan(ordered(s.notes).indexOf(info))
          }
          source={s}
          g={info}
          close={() => dialog(undefined)}
          apply={(v) => {
            update(v)
            dialog(undefined)
          }}
        />
      )}
    </section>
  )
}
