import { useState, useRef, useEffect, useLayoutEffect, type CSSProperties } from 'react'
import {
  ArrowRight,
  Braces,
  ChevronRight,
  Pause,
  Play,
  Plus,
  Redo2,
  StepBack,
  StepForward,
  Trash2,
  Undo2,
  Activity,
} from 'lucide-react'
import type { StudioState } from '../lab/workspace.ts'
import {
  type Bit,
  type Design,
  type Gate,
  type Op,
  type State,
  design,
  gate,
  ket,
  probs,
  concurrence,
  bloch,
  labels,
  axisName,
  ops,
  pct,
  maxGates,
  nativeLine,
} from '../lab/engine.ts'
import { cnot } from '../lab/challenges.ts'
import { Dialog, Num, Segments, TextEditor, Help } from './parts.tsx'
const symbols = { Y2P: 'Y', Y2M: 'Y', X2P: 'X', X2M: 'X', CZ: 'CZ', RZ: 'Rz' }
const details = {
  Y2P: '绕 Y 轴正转 90°',
  Y2M: '绕 Y 轴反转 90°',
  X2P: '绕 X 轴正转 90°',
  X2M: '绕 X 轴反转 90°',
  CZ: '只翻转 |11⟩ 分量的符号',
  RZ: '绕 Z 轴旋转，改写相对相位',
}
function GateSymbol({ g }: { g: Gate }) {
  const [op, , angle] = g
  return (
    <>
      {symbols[op]}
      {op === 'RZ' ? <sub>{angle}°</sub> : op === 'CZ' ? null : <sup>{op.endsWith('P') ? '+' : '−'}</sup>}
    </>
  )
}
const visual = ([op, , angle]: Gate) =>
  symbols[op] + (op === 'RZ' ? angle + '°' : op === 'CZ' ? '' : op.endsWith('P') ? '+' : '−')
const bitName = (x: Gate) => (x[0] === 'CZ' ? '双位' : 'Q' + x[1])
function operation([op, q, deg]: Gate) {
  return bitName([op, q, deg]) + ' · ' + details[op] + (op === 'RZ' ? ' ' + deg + '°' : '')
}
function phasor([r, i]: [number, number]) {
  const phi = Math.abs(r) + Math.abs(i) < 1e-12 ? 0 : Math.atan2(i, r)
  const length = Math.min(1, Math.hypot(r, i))
  return (
    <svg className="phasor" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx={24} cy={24} r={20} fill="none" stroke="currentColor" opacity={0.36} />
      <path d="M4 24h40M24 4v40" stroke="currentColor" opacity=".32" strokeDasharray="2 2" />
      <circle cx={24} cy={24} r={20 * length} fill="currentColor" opacity={0.15} />
      {length > 1e-6 && (
        <g transform={'rotate(' + (-phi * 180) / Math.PI + ' 24 24)'}>
          <path d={'M24 24h' + 20 * length} stroke="currentColor" strokeWidth={2.3} />
          <circle cx={24 + 20 * length} cy={24} r={2.8} fill="currentColor" />
        </g>
      )}
    </svg>
  )
}
function globe(v: number[]) {
  const [x, y, z] = v
  const px = 48 + 32 * (0.82 * x - 0.57 * y),
    py = 48 + 32 * (0.29 * x + 0.42 * y - 0.85 * z)
  return (
    <svg viewBox="0 0 96 96" className="globe" aria-hidden="true">
      <circle
        cx="48"
        cy="48"
        r="34"
        fill="#1d63cc"
        fillOpacity=".05"
        stroke="currentColor"
        opacity=".6"
      />
      <ellipse cx="48" cy="48" rx="34" ry="16" fill="none" stroke="currentColor" opacity=".35" />
      <ellipse
        cx="48"
        cy="48"
        rx="15"
        ry="34"
        transform="rotate(-28 48 48)"
        fill="none"
        stroke="currentColor"
        opacity=".35"
      />
      <path
        d="M48 10V85M17 37l63 22M25 65l45-34"
        stroke="currentColor"
        opacity=".6"
        strokeDasharray="2 2"
      />
      <path d={'M48 48L' + px + ' ' + py} stroke="currentColor" strokeWidth="2.2" />
      <circle cx={px} cy={py} r={3.6} fill="currentColor" />
      <g fill="currentColor" fontSize="10">
        <text x="51" y="12">
          Z
        </text>
        <text x="81" y="61">
          X
        </text>
        <text x="18" y="73">
          Y
        </text>
      </g>
    </svg>
  )
}
export function States({
  state,
  step,
  all,
  close,
}: {
  state: State
  step: number
  all: number
  close: () => void
}) {
  const v = probs(state),
    C = concurrence(state)
  return (
    <Dialog wide title="量子态检查器" onClose={close}>
      <div className="s-stack">
        <p>
          第 {step} / {all} 个制备门之后，测量轴旋转之前。表中显示理想纯态的复振幅，整体相位不影响测量。
        </p>
        <table className="s-table">
          <thead>
            <tr>
              <th>基态</th>
              <th>实部</th>
              <th>虚部</th>
              <th>概率</th>
              <th>幅角</th>
            </tr>
          </thead>
          <tbody>
            {labels.map((x, i) => (
              <tr key={x}>
                <th>|{x}⟩</th>
                <td>
                  <Num v={state[i][0]} />
                </td>
                <td>
                  <Num v={state[i][1]} />
                </td>
                <td>{pct(v[i], 2)}</td>
                <td>
                  {v[i] < 1e-10
                    ? '—'
                    : Math.round((Math.atan2(state[i][1], state[i][0]) * 180) / Math.PI) + '°'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="s-duo">
          {([0, 1] as const).map((q) => {
            const xyz = bloch(state, q)
            return (
              <div key={q} className="g-view">
                {globe(xyz)}
                <div>
                  <b>Q{q} 局域态</b>
                  <small>{xyz.map((n, k) => ['X', 'Y', 'Z'][k] + ' ' + n.toFixed(2)).join('　')}</small>
                </div>
              </div>
            )
          })}
        </div>
        <Help>
          理想纯态的并发度 C = 2|a₀₀a₁₁ − a₀₁a₁₀| ={' '}
          <b>
            <Num v={C} />
          </b>
          。C 为 1 时两个局域 Bloch 向量都在球心。这里没有使用真机测量重建态。
        </Help>
      </div>
    </Dialog>
  )
}
type Tool = Op | 'H' | 'X' | 'CX' | 'Z'
function GateEditor({
  source,
  index,
  save,
  close,
}: {
  source: Design
  index: number
  save: (d: Design) => void
  close: () => void
}) {
  const current = source.gates[index]
  const [q, setQ] = useState<Bit>(current?.[1] ?? 0)
  const [op, setOp] = useState<Tool>(current?.[0] ?? 'Y2P')
  const [deg, setDeg] = useState(current?.[0] === 'RZ' ? current[2] : 90)
  const [position, setPosition] = useState(index)
  const [mode, setMode] = useState<'replace' | 'insert'>(current ? 'replace' : 'insert')
  const making = mode === 'insert' || !current
  const block: Gate[] =
    op === 'H'
      ? [gate('RZ', q, 180), gate('Y2P', q)]
      : op === 'X'
        ? [gate('X2P', q), gate('X2P', q)]
        : op === 'CX'
          ? cnot(q)
          : op === 'Z'
            ? [gate('RZ', q, 180)]
            : [gate(op, q, op === 'RZ' ? deg : 0)]
  const modified = [...source.gates]
  if (!making) modified.splice(index, 1)
  modified.splice(position, 0, ...block)
  const apply = (g: Gate[]) => {
    save(design(g, source.axes))
    close()
  }
  return (
    <Dialog title={current ? '编辑第 ' + (index + 1) + ' 个门' : '添加量子门'} onClose={close}>
      <div className="s-stack gate-editor">
        {current && (
          <Segments
            label="操作"
            value={mode}
            choices={[
              ['replace', '修改或移动'],
              ['insert', '在此插入'],
            ]}
            set={(v) => {
              setMode(v)
              setPosition(index)
            }}
          />
        )}
        <div>
          <h3>原生门</h3>
          <div className="tool-grid">
            {ops.map((t) => (
              <button key={t} aria-pressed={op === t} onClick={() => setOp(t)}>
                {t}
              </button>
            ))}
          </div>
        </div>
        <div>
          <h3>复合操作</h3>
          <div className="tool-grid mini">
            {(['H', 'X', 'Z', 'CX'] as Tool[]).map((t) => (
              <button key={t} aria-pressed={op === t} onClick={() => setOp(t)}>
                {t === 'CX' ? 'CNOT' : t}
              </button>
            ))}
          </div>
        </div>
        {op !== 'CZ' && (
          <div className="s-between">
            <b>{op === 'CX' ? '控制位' : '作用位'}</b>
            <Segments
              label="作用位"
              value={q}
              set={setQ}
              choices={[
                [0, 'Q0'],
                [1, 'Q1'],
              ]}
            />
          </div>
        )}
        {op === 'RZ' && (
          <label className="s-field">
            旋转角 {deg}°
            <input
              type="range"
              min={-360}
              max={360}
              step={1}
              value={deg}
              onChange={(e) => setDeg(+e.target.value)}
            />
          </label>
        )}
        <label className="s-select-line">
          放置位置
          <select value={position} onChange={(e) => setPosition(+e.target.value)}>
            {Array.from({ length: source.gates.length + (making ? 1 : 0) }, (_, i) => (
              <option key={i} value={i}>
                第 {i + 1} 位
              </option>
            ))}
          </select>
        </label>
        <Help alert={modified.length > maxGates}>
          {modified.length > maxGates ? (
            '制备部分最多 24 个原生门，请删除其他门。'
          ) : (
            <>
              {['H', 'X', 'Z', 'CX'].includes(op) ? '分解为原生门' : details[op as Op]}
              <br />
              <code>{block.map((g) => nativeLine(g)).join('　')}</code>
            </>
          )}
        </Help>
        <div className="s-between">
          {current ? (
            <button
              className="s-link danger"
              onClick={() => apply(source.gates.filter((_, j) => j !== index))}
            >
              <Trash2 size={15} /> 删除此门
            </button>
          ) : (
            <span />
          )}
          <button
            className="s-primary"
            disabled={modified.length > maxGates}
            onClick={() => apply(modified)}
          >
            {making ? '加入线路' : '应用修改'}
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </Dialog>
  )
}
export function Circuit({ s }: { s: StudioState }) {
  const { w, edit } = s,
    { d } = w,
    { gates } = d
  const n = gates.length
  const [step, choose] = useState(n),
    [playing, animate] = useState(false),
    [dialog, popup] = useState<'state' | 'code' | 'clear' | number>()
  const rail = useRef<HTMLDivElement>(null)
  const focus = Math.min(step, n)
  useLayoutEffect(() => {
    choose(n)
    animate(false)
  }, [d, n])
  useEffect(() => {
    if (!playing) return
    if (step >= n) {
      animate(false)
      return
    }
    const t = setTimeout(() => choose((v) => v + 1), 720)
    return () => clearTimeout(t)
  }, [playing, step, n])
  useEffect(() => {
    const el = rail.current,
      act = el?.querySelector<HTMLElement>('[data-step="' + focus + '"]')
    if (el && act && el.scrollWidth > el.clientWidth)
      el.scrollLeft +=
        act.getBoundingClientRect().left -
        el.getBoundingClientRect().left +
        act.offsetWidth / 2 -
        el.clientWidth / 2
    else if (el && focus === 0) el.scrollLeft = 0
  }, [focus, n])
  const amplitudes = ket(gates.slice(0, focus))
  const move = (x: number) => {
    animate(false)
    choose(x)
  }
  const active = focus ? gates[focus - 1] : undefined
  const pair = s.archive?.batch.pair ?? s.trial?.t.pair
  return (
    <section className="board" aria-label="量子线路编辑器">
      <div className="board-toolbar">
        <div className="s-inline">
          <span className="circuit-mark">
            <Activity size={18} />
          </span>
          <h2>线路编辑器</h2>
          <span className="gate-count">{n} 个门</span>
        </div>
        <div className="board-edit">
          <button title="撤销" aria-label="撤销" disabled={!s.canUndo} onClick={() => s.undo()}>
            <Undo2 size={16} />
          </button>
          <button title="重做" aria-label="重做" disabled={!s.canRedo} onClick={() => s.undo(true)}>
            <Redo2 size={16} />
          </button>
          <button title="清空制备" aria-label="清空制备" disabled={!n} onClick={() => popup('clear')}>
            <Trash2 size={16} />
          </button>
          <button className="code-tag" onClick={() => popup('code')}>
            <Braces size={16} />
            QCIS
          </button>
        </div>
      </div>
      <div className="rail-outer">
        <div className="s-wires" ref={rail}>
          <div className="wire-body" style={{ '--gates': Math.max(n, 1) } as CSSProperties}>
            {[0, 1].map((i) => (
              <div className={'s-wire s-wire' + i} key={i}>
                <span>Q{i}</span>
                <small>|0⟩</small>
                <i />
                <b>{axisName(d.axes[1 - i])}</b>
              </div>
            ))}
            <div className="slots">
              {gates.map((g, i) => (
                <div
                  key={i}
                  data-step={i + 1}
                  className={
                    'gate-cell ' + (i === focus - 1 ? 'lit ' : '') + (i >= focus ? 'future' : '')
                  }
                >
                  <button
                    title={operation(g) + ' · 点击编辑'}
                    aria-label={visual(g) + '，编辑第 ' + (i + 1) + ' 个门 ' + nativeLine(g)}
                    className={'gate g' + g[0] + ' q' + g[1]}
                    onClick={() => {
                      move(i + 1)
                      popup(i)
                    }}
                  >
                    {g[0] === 'CZ' ? (
                      <>
                        <i />
                        <b>CZ</b>
                        <i />
                      </>
                    ) : (
                      <GateSymbol g={g} />
                    )}
                  </button>
                </div>
              ))}
              <button
                className="add-gate"
                disabled={n >= maxGates}
                title="追加门"
                aria-label="添加门，追加量子门"
                onClick={() => popup(n)}
              >
                <Plus size={17} />
                {!n && ' 添加门'}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="transport">
        <div className="s-inline">
          <button aria-label="上一个门" disabled={focus === 0} onClick={() => move(focus - 1)}>
            <StepBack size={15} />
          </button>
          <button
            className="replay"
            aria-label={playing ? '暂停演化' : '播放演化'}
            disabled={!n}
            onClick={() => {
              if (focus === n) choose(0)
              animate(!playing)
            }}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button aria-label="下一个门" disabled={focus >= n} onClick={() => move(focus + 1)}>
            <StepForward size={15} />
          </button>
        </div>
        <input
          aria-label="回放到第几个门"
          type="range"
          min={0}
          max={n}
          value={focus}
          disabled={!n}
          onChange={(e) => move(+e.target.value)}
        />
        <button className="s-step" onClick={() => move(n)} title="跳到制备完成">
          {focus} / {n}
        </button>
      </div>
      <div className="board-foot">
        <div className="state-label">
          <span>理想振幅</span>
          <small>{active ? bitName(active) + ' · ' + active[0] : '初始态'}</small>
        </div>
        <div className="phasors">
          {amplitudes.map(([a, b], i) => (
            <div
              className="amp"
              key={i}
              title={'振幅 ' + a.toFixed(3) + (b < 0 ? ' − ' : ' + ') + Math.abs(b).toFixed(3) + 'i'}
            >
              {phasor([a, b])}
              <div>
                <b>|{labels[i]}⟩</b>
                <small>{pct(a * a + b * b, 0)}</small>
              </div>
            </div>
          ))}
        </div>
        <button className="inspect" onClick={() => popup('state')} aria-label="检查态，查看量子态">
          检查态 <ChevronRight size={14} />
        </button>
      </div>
      {typeof dialog === 'number' && (
        <GateEditor source={d} index={dialog} save={(x) => edit(x)} close={() => popup(undefined)} />
      )}
      {dialog === 'state' && (
        <States step={focus} all={n} state={amplitudes} close={() => popup(undefined)} />
      )}
      {dialog === 'code' && (
        <TextEditor d={d} pair={pair} save={(x) => edit(x)} close={() => popup(undefined)} />
      )}
      {dialog === 'clear' && (
        <Dialog title="清空制备部分？" onClose={() => popup(undefined)}>
          <div className="s-stack">
            <p>保留测量方向和已完成的采样。清空后可以用撤销恢复。</p>
            <button
              className="s-primary"
              onClick={() => {
                edit(design([], d.axes))
                popup(undefined)
              }}
            >
              清空制备门
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
