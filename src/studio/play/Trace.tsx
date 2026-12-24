import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react'
import { pct } from '../../lab/engine.ts'
import { counts, label, word, type Score } from '../../composer/score.ts'
import { compilerName, measured, outputs, traceDirect, type Verified } from '../../composer/compiler.ts'
import { buildTrace, decode, explainNative, type Layer } from '../../composer/trace.ts'
import { Segments, Tag } from '../parts.tsx'
type Trace = ReturnType<typeof buildTrace>
type Props = { s: Score; v: Verified; path: number[] }
function Transport({ total, at, set }: { total: number; at: number; set: (v: number) => void }) {
  const [playing, play] = useState(false)
  useEffect(() => {
    if (!playing) return
    if (total === at) {
      play(false)
      return
    }
    const timer = setTimeout(() => set(at + 1), 720)
    return () => clearTimeout(timer)
  }, [playing, total, at, set])
  const seek = (n: number) => {
    play(false)
    set(n)
  }
  return (
    <div className="trace-controls">
      <button
        aria-label={playing ? '暂停原生线路' : '播放原生线路'}
        onClick={() => {
          if (at === total) set(0)
          play(!playing)
        }}
      >
        {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
      </button>
      <button disabled={at === 0} aria-label="上一层" onClick={() => seek(at - 1)}>
        <ChevronLeft size={16} />
      </button>
      <input
        type="range"
        aria-label="选择并行层"
        min={0}
        max={total}
        value={at}
        onChange={(e) => seek(+e.target.value)}
      />
      <button disabled={at === total} aria-label="下一层" onClick={() => seek(at + 1)}>
        <ChevronRight size={16} />
      </button>
      <span>
        {at} / {total}
      </span>
    </div>
  )
}
function LayerColumn({
  layer,
  index,
  at,
  n,
  select,
  lines,
}: {
  layer: Layer
  index: number
  at: number
  n: number
  select: (layer: number) => void
  lines: string[]
}) {
  const desc = layer.pulses.map((p) => lines[p.index]).join('，')
  return (
    <button
      aria-label={[index, ...layer.pulses.map((p) => p.gate[0])].join(' ')}
      aria-description={'第 ' + index + ' 层 ' + desc}
      title={desc}
      tabIndex={index === Math.max(at, 1) ? 0 : -1}
      aria-pressed={at === index}
      data-layer={index}
      className={'chip-layer' + (at >= index ? ' lit' : '')}
      onClick={() => select(index)}
    >
      <span className="layer-num">{index} </span>
      <span className="chip-columns" style={{ gridTemplateRows: 'repeat(' + n + ',var(--slot))' }}>
        {layer.pulses.map(({ gate: [op, q, v], index: k }) =>
          op === 'CZ' ? (
            <span className="chip-cz" key={k} style={{ gridRow: Math.min(q, v) + 1 + ' / span 2' }}>
              <i />
              CZ
              <i />{' '}
            </span>
          ) : (
            <span key={k} style={{ gridRow: q + 1 }} className={'chip-pulse ' + op[0]}>
              {op}{' '}
            </span>
          ),
        )}
      </span>
    </button>
  )
}
function NativeTape({
  path,
  trace,
  at,
  set,
}: {
  path: number[]
  trace: Trace
  at: number
  set: (n: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const { layers, lines } = trace
  const here = layers[at]
  const [guide, explain] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const target = el.querySelector<HTMLElement>('[data-layer="' + Math.max(1, at) + '"]')
    if (target) el.scrollLeft = target.offsetLeft - (el.clientWidth - target.offsetWidth) / 2
  }, [at])
  const pulse = here.pulses[guide] ?? here.pulses[0]
  // The step slider gives keyboard access to all layers, including long programs.
  return (
    <div className="compiled-tape">
      <div className="tape-body">
        <div className="trace-ids">
          <small>物理</small>
          {path.map((q) => (
            <b key={q}>Q{q}</b>
          ))}
        </div>
        <div className="tape-scroll" ref={ref}>
          <div
            className="tape-flow"
            role="group"
            aria-label="原生层，左右方向键切换，Home 和 End 跳转首尾"
            onKeyDown={(e) => {
              if (
                e.altKey ||
                e.ctrlKey ||
                e.metaKey ||
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)
              )
                return
              e.preventDefault()
              const next =
                e.key === 'End'
                  ? layers.length - 1
                  : e.key === 'Home'
                    ? 1
                    : Math.max(
                        1,
                        Math.min(layers.length - 1, Math.max(at, 1) + (e.key === 'ArrowLeft' ? -1 : 1)),
                      )
              set(next)
              ref.current
                ?.querySelector<HTMLButtonElement>('[data-layer="' + next + '"]')
                ?.focus({ preventScroll: true })
            }}
          >
            {layers.map((item, j) =>
              j === 0 ? null : (
                <LayerColumn
                  key={j}
                  n={path.length}
                  layer={item}
                  index={j}
                  at={at}
                  select={set}
                  lines={lines}
                />
              ),
            )}
          </div>
        </div>
        <div className="trace-margins">
          <small>P(1) · Z</small>
          {here.ones.map((v, i) => (
            <div key={i} title={'Q' + path[i] + ' 读到 1 的概率 ' + pct(v, 5)}>
              <b>{pct(v, 1)}</b>
              <span>
                <i style={{ transform: 'scaleX(' + Math.max(0, Math.min(1, v)).toFixed(4) + ')' }} />
              </span>
            </div>
          ))}
        </div>
      </div>
      <Transport at={at} total={layers.length - 1} set={set} />
      <div className="trace-read">
        {pulse ? (
          <>
            <div className="s-inline wrap">
              {here.pulses.map((p) => (
                <button
                  key={p.index}
                  aria-pressed={p.index === pulse.index}
                  onClick={() => explain(here.pulses.indexOf(p))}
                >
                  <i>#{p.index + 1}</i>
                  {lines[p.index]}
                </button>
              ))}
            </div>
            <small>{explainNative(pulse.gate)}</small>
          </>
        ) : (
          <small>起始输入。右栏显示每条物理轨在当前层后测 Z 读到 1 的理想概率。</small>
        )}
      </div>
    </div>
  )
}
function Decomposition({ s, path, chosen }: { s: Score; path: number[]; chosen: Verified }) {
  const { program, origins } = useMemo(() => traceDirect(s), [s])
  const [which, set] = useState(0)
  const t = origins[which]
  const note = t.operation
  const marks = (m: number[]) => m.map((q) => 'Q' + path[q]).join(' · ')
  const virtual = note?.op === 'SWAP'
  return (
    <section className="trace-breakdown">
      <div className="s-between wrap">
        <b>基础分解 · {program.gates.length} 个原生门</b>
        <small>
          当前选择 {compilerName[chosen.engine]} · {chosen.size} 个
        </small>
      </div>
      <div className="trace-steps" aria-label="选择分解步骤" role="group">
        {origins.map((r, i) => (
          <button key={i} aria-pressed={which === i} onClick={() => set(i)}>
            <i>{i + 1}</i>
            {r.kind === 'idle'
              ? '补门'
              : r.kind === 'readout'
                ? '换基 ' + r.operation?.op
                : r.operation?.op}
            <b>{r.stop - r.start}</b>
          </button>
        ))}
      </div>
      <div className="s-between wrap">
        <b>
          {note
            ? (t.kind === 'readout' ? '换基 · ' : '第 ' + (note.at + 1) + ' 拍 · ') + label(note)
            : '让空闲物理位参与读出'}
        </b>
        <Tag>{t.stop - t.start} 个原生门</Tag>
      </div>
      <div className="native-instructions">
        {program.gates.slice(t.start, t.stop).map(([op, q, v], i) => (
          <span key={i} className={i < t.routing ? 'swap-cost' : ''}>
            {op} Q{path[q]}
            {op === 'CZ' ? ' Q' + path[v] : op === 'RZ' ? ' ' + Number(v.toFixed(6)) : ''}
          </span>
        ))}
      </div>
      {t.before.join() !== t.after.join() && (
        <div className="trace-order">
          <small>按逻辑轨 Q0 起排列</small>
          <b>
            {marks(t.before)} <ArrowRight size={15} /> {marks(t.after)}
          </b>
        </div>
      )}
      <small>
        {virtual
          ? '这次 SWAP 只需要交换逻辑轨对应的物理位置，末尾按新映射还原读数。'
          : t.routing
            ? '浅橙色的 ' + t.routing + ' 个门先沿相邻链搬移量子态，再执行联动。试试让联动的两轨相邻。'
            : t.kind === 'readout'
              ? '这是把所选测量基转回平台 Z 读出的末端旋转。'
              : t.kind === 'idle'
                ? '相反的两次旋转在理想情况下互相抵消，让每个测量位都参与操作。'
                : t.stop === t.start
                  ? '整圈旋转对当前逻辑只改变全局相位，无需实际发门。'
                  : 'RZ 参数为弧度。这里按原始指令顺序展示，互不影响的门可以放在同一并行层。'}
      </small>
      {chosen.engine !== 'direct' && (
        <small>
          此处展示基础分解的逐门来源。其他编译器可能重排、合并或消去门，切到「原生回放」查看所选编译结果。
        </small>
      )}
    </section>
  )
}
function Reorder({ v, path, trace }: { v: Verified; path: number[]; trace: Trace }) {
  const sorted = measured(path).reverse()
  const logical = outputs(v, path)
  const results = trace.readings.filter((r) => r.p > 1e-9).sort((a, b) => b.p - a.p || a.raw - b.raw)
  const [trial, change] = useState<number>()
  const raw = trial ?? (results.find((r) => r.raw !== r.logical) ?? results[0]).raw
  const after = decode(raw, v, path)
  const colors = ['#1554b8', '#0b756b', '#0369a1', '#0e7490', '#b45309', '#be3b57']
  const col = (q: number) => ({
    color: colors[logical.indexOf(q)],
    borderColor: colors[logical.indexOf(q)],
  })
  return (
    <div className="trace-decode">
      <div className="s-between wrap">
        <b>平台原始顺序</b>
        <button className="s-link" onClick={() => change(undefined)}>
          <RotateCcw size={13} />
          恢复示例
        </button>
      </div>
      <div className="bit-permute">
        {sorted.map((q, i) => (
          <button
            style={col(q)}
            key={q}
            aria-label={'物理 Q' + q + ' ' + ((raw >> (path.length - i - 1)) & 1) + '，点击翻转'}
            aria-pressed={!!(raw & (1 << (path.length - i - 1)))}
            onClick={() => change(raw ^ (1 << (path.length - i - 1)))}
          >
            <small>Q{q} </small>
            <b>{(raw >> (path.length - i - 1)) & 1}</b>
          </button>
        ))}
      </div>
      <svg
        role="img"
        aria-label="从平台位序连到逻辑位序"
        viewBox={`0 0 ${path.length * 88} 52`}
        preserveAspectRatio="none"
      >
        {sorted.map((q, i) => {
          const x = 44 + 88 * i,
            y = 44 + 88 * (path.length - 1 - logical.indexOf(q))
          const d = `M${x} 0 C${x} 27 ${y} 25 ${y} 52`
          return (
            <g key={i}>
              <path d={d} stroke="white" fill="none" strokeWidth={6} vectorEffect="non-scaling-stroke" />
              <path
                d={d}
                stroke={col(q).color}
                fill="none"
                strokeWidth={2.5}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          )
        })}
      </svg>
      <div className="bit-permute">
        {[...logical].reverse().map((q, i) => (
          <div key={q} style={col(q)}>
            <b>{(after >> (path.length - i - 1)) & 1}</b>
            <small>Q{path.length - i - 1}</small>
          </div>
        ))}
      </div>
      <div className="s-between wrap">
        <b>逻辑顺序 · {word(after, path.length)}</b>
        <small>理想概率 {pct(trace.readings[after].p, 3)}</small>
      </div>
      <div className="trace-steps">
        {results.slice(0, 6).map((t) => (
          <button key={t.source} aria-pressed={t.raw === raw} onClick={() => change(t.raw)}>
            {t.source} → {t.target}
          </button>
        ))}
      </div>
      <small>
        点上方任一位模拟一次回读，或选取高概率示例。最右位对应逻辑 Q0。这里演示位序，不会请求云计算。
      </small>
    </div>
  )
}
export function Trace({ s, v, path }: Props) {
  const [mode, show] = useState<'tape' | 'direct' | 'decode'>('tape')
  const [at, set] = useState(1)
  const [input, setInput] = useState(0)
  const trace = useMemo(() => buildTrace(v, path, input), [v, path.join('/'), input])
  const info = counts(s)
  const progress = v.depth > 0 ? Math.max(0, Math.min(at, v.depth)) : 0
  return (
    <section className="native-view" style={{ '--rails': s.n } as CSSProperties}>
      <div className="s-between wrap">
        <Segments
          label="编译可视化"
          choices={[
            ['tape', '原生回放'],
            ['direct', '逐门拆解'],
            ['decode', '位序还原'],
          ]}
          value={mode}
          set={show}
        />
        {mode !== 'direct' && (
          <label className="s-select-line">
            试算输入
            <select
              value={input}
              onChange={(e) => {
                setInput(+e.target.value)
                set(0)
              }}
            >
              {trace.readings.map((r) => (
                <option value={r.logical} key={r.target}>
                  {r.target}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {mode === 'tape' ? (
        <>
          <div className="s-between wrap">
            <b>
              {info.total} 个逻辑门 → {v.size} 个原生门
            </b>
            <small>
              {compilerName[v.engine]} · {v.cz} 个 CZ · 深度 {v.depth}
            </small>
          </div>
          <NativeTape path={path} at={progress} trace={trace} set={set} />
          <small>
            同列的门可并行。编号对应 QCIS 行号。P(1) 是每层后的理想 Z
            读数，试算输入仅用于回放，实际运行从全零开始。
          </small>
        </>
      ) : mode === 'direct' ? (
        <Decomposition s={s} path={path} chosen={v} />
      ) : (
        <Reorder key={input} path={path} v={v} trace={trace} />
      )}
    </section>
  )
}
