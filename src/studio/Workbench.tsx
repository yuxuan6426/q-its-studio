import { toRoll } from '../composer/transfer.ts'
import { convertCircuit } from '../lab/simulators.ts'
import { ResourceChoice, useResources, resourceBlocked } from './Resources.tsx'
import type { RollState } from '../composer/session.ts'
import { useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  Cloud,
  Download,
  Info,
  Layers,
  LineChart,
  LoaderCircle,
  NotebookPen,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Target,
  X,
} from 'lucide-react'
import { AssistantIcon } from './icons.tsx'
import { Circuit } from './Circuit.tsx'
import { type StudioState } from '../lab/workspace.ts'
import {
  noiseText,
  axesName,
  bell,
  confuse,
  corr,
  design,
  equal,
  ideal,
  labels,
  matches,
  normalize,
  pct,
  prep,
  ramsey,
  shotsList,
  templates,
  wireOrder,
  compile,
  fromKey,
  type Design,
  type Pair,
  type Noise,
  type Axes,
} from '../lab/engine.ts'
import { receipt } from '../lab/recovery.ts'
import { expected, id, platforms, type Platform, type Spec } from '../lab/runs.ts'
import {
  allRows,
  countId,
  line,
  fromSource,
  fullLine,
  station,
  pairId,
  pairName,
  type Source,
} from '../lab/evidence.ts'
import { archiveContext, type Context } from '../lab/guide.ts'
import { goals, grade, cnot } from '../lab/challenges.ts'
import {
  AxisControl,
  Bars,
  Code,
  CountTable,
  Dialog,
  Help,
  Num,
  Segments,
  SourceDetails,
  Tag,
  download,
} from './parts.tsx'

export function studioContext(s: StudioState): Context {
  if (s.archive && equal(s.w.d, fromSource(s.archive))) return archiveContext(s.archive)
  if (s.trial && equal(s.w.d, s.trial.t.d)) {
    const { backend, pair, noise, shots, d, counts } = s.trial.t
    return { spec: { backend, pair, noise, shots, d }, counts }
  }
  return {
    spec: { d: s.w.d, noise: s.w.noise, shots: s.w.shots, backend: 'local', pair: wireOrder },
    counts: null,
  }
}
function matching(d: Design) {
  return allRows.find(
    (s) =>
      line(s.batch) === fullLine &&
      ['pair', 'control', 'mix', 'fringe', 'ramsey', 'pauli', 'angles'].includes(s.batch.stage) &&
      equal(s.row.qcis, compile(d, s.batch.pair)),
  )
}
function phase(d: Design) {
  const gs = d.gates
  if (!equal(gs.slice(0, 4), bell(180).gates)) return null
  if (gs.length === 4) return 180
  if (gs.length !== 5 || gs[4][0] !== 'RZ' || gs[4][1] !== 0) return null
  return (gs[4][2] + 540) % 360
}
function interferometer(d: Design) {
  const z = d.gates.find((g) => g[0] === 'RZ')?.[2] ?? 0
  if (equal(d.gates, ramsey(z).gates)) return z
  return null
}
function title(d: Design) {
  const v = phase(d)
  if (v !== null) return v === 0 ? 'Bell 态干涉' : v === 180 ? '反相 Bell 态' : '相位差 ' + v + '°'
  if (interferometer(d) !== null) return '单比特干涉'
  if (equal(d.gates, fromKey('omit.ZX').gates)) return '省略 CZ 对照'
  if (!d.gates.length) return '空白线路'
  if (equal(d.gates, cnot(0))) return '受控非门'
  return '自定义线路'
}
function Templates({ s, close }: { s: StudioState; close: () => void }) {
  const entries: Array<[string, string, Design]> = [
    ['Bell 态干涉', '同一制备，转动局域测量轴', templates.phi[1]],
    ['反相 Bell 态', '改变相对符号，比较 XX 和 ZZ', templates.anti[1]],
    ['单比特干涉', '让相位门夹在两次旋转之间', templates.fringe[1]],
    ['省略 CZ 对照', '保留其余门，检查 Q0 边缘', templates.omit[1]],
    ['读出标定', '制备已知 10，检查左右位序', templates.bias[1]],
    ['两位独立叠加', '不使用双比特门，比较四格概率', prep('++')],
    ['受控非门', '用三个原生门实现 CNOT', design(cnot(0))],
    ['空白线路', '从 |00⟩ 开始，自由放置原生门', templates.empty[1]],
  ]
  return (
    <Dialog wide title="选择实验起点" onClose={close}>
      <div className="s-stack">
        <p>选择后载入一份可编辑副本。相同线路有真机记录时，会同时打开存档做对照。</p>
        <div className="template-grid">
          {entries.map(([n, m, d], i) => (
            <button
              key={n}
              onClick={() => {
                const a = matching(d)
                s.load(d, a ? countId(a) : '')
                close()
              }}
            >
              <span>{String(i + 1).padStart(2, '0')}</span>
              <div>
                <b>{n}</b>
                <small>{m}</small>
              </div>
              <ChevronDown size={15} />
            </button>
          ))}
        </div>
        <Help>想自己找出答案？「推理挑战」允许用有限次数辨认黑箱，或在门数限制下自己构造目标操作。</Help>
      </div>
    </Dialog>
  )
}
export function CloudRun({ s, close, busy }: { s: StudioState; close: () => void; busy: boolean }) {
  const { w, caps } = s
  const [endpoint, choose] = useState<Platform>('tianyan_sw')
  const catalog = useResources(caps.cloud)
  const [pair, select] = useState<Pair>(
    s.mapped ??
      (s.archive?.batch.backend === 'tianyan176'
        ? s.archive.batch.pair
        : s.trial?.t.backend === 'tianyan176'
          ? s.trial.t.pair
          : [20, 26]),
  )
  const hardware = endpoint === 'tianyan176',
    noisy = endpoint === 'tianyan_swn'
  const noise: Noise = noisy ? (w.noise.some((x) => x > 0) ? w.noise : [4, 12]) : [0, 0]
  const setup: Spec = {
    backend: endpoint,
    shots: w.shots,
    d: w.d,
    noise,
    pair: hardware ? pair : wireOrder,
  }
  const conversion = convertCircuit(endpoint, compile(w.d, setup.pair))
  const disabledReason = resourceBlocked(catalog, endpoint)
    ? '当前资源未运行或不属于免费额度。请选择其他后端。'
    : !conversion.ok
      ? conversion.reason
      : ''
  const ok =
    !disabledReason &&
    !s.blocked &&
    caps.cloud &&
    !w.pending &&
    !busy &&
    (hardware ? caps.hardware && caps.remaining >= w.shots : caps.simLeft > 0)
  return (
    <Dialog title="提交到天衍" onClose={close} wide>
      <div className="s-stack">
        <ResourceChoice
          value={endpoint}
          set={choose}
          catalog={catalog}
          enabled={caps.cloud}
          left={caps.simLeft}
        />
        {hardware && (
          <label className="s-select-line">
            相邻物理位
            <select
              value={pairId(pair)}
              onChange={(e) => select(e.target.value.split('-').map(Number) as Pair)}
            >
              {station.edges.map((p) => (
                <option value={p.join('-')} key={p.join('-')}>
                  Q{p[0]} / Q{p[1]}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="s-duo">
          <div>
            <small>制备和测量</small>
            <b>
              {w.d.gates.length} 门 · {axesName(w.d.axes)}
            </b>
          </div>
          <div>
            <small>申请采样</small>
            <b>{w.shots} 次 · 1 条线路</b>
          </div>
        </div>
        {conversion.ok && <Code text={conversion.text} />}
        {hardware && (
          <div>
            <button
              className="s-link"
              onClick={() =>
                download(
                  'qits-submission.json',
                  JSON.stringify(receipt({ ...setup, id: id() }), null, 2),
                  'application/json',
                )
              }
            >
              <Download size={14} />
              导出补录底稿
            </button>
          </div>
        )}
        <p>
          左位 Q{setup.pair[1]}，右位 Q{setup.pair[0]}。读取原始计数，关闭读出矫正。
          {noisy
            ? '云仿真采用分位设置，P(1|0) / P(0|1)，' + noiseText(noise, 2) + '。'
            : w.noise.some(Boolean)
              ? '本地设置的仿真噪声不会加到这条线路。'
              : ''}
        </p>
        {!ok ? (
          <Help alert>
            {disabledReason
              ? disabledReason
              : s.blocked
                ? '浏览器暂时无法可靠保存任务回执。仍可本地采样。'
                : w.pending || busy
                  ? '当前仍有任务在执行。'
                  : !caps.cloud
                    ? '当前没有连接云端服务。可下载 QCIS 或直接在本地试验。'
                    : hardware && !caps.hardware
                      ? '此服务未启用物理机。'
                      : '今日提交额度不足，可调低采样次数。'}
          </Help>
        ) : (
          <Help alert={hardware}>
            {hardware
              ? '会消耗服务端账户的 176 真机机时。今天还可申请 ' +
                caps.remaining.toLocaleString() +
                ' 次物理采样，此上限与账户实际余额分开计算。'
              : '将向云仿真机提交这条线路。'}{' '}
            {caps.public && '使用站点共享额度，回执绑定当前浏览器会话。'}
            只允许当前标为免费的后端，提交后无法撤回。可在同一浏览器回来查看结果。
          </Help>
        )}
        <div className="s-between">
          <button className="s-button" onClick={close}>
            返回
          </button>
          <button
            className="s-primary"
            disabled={!ok}
            onClick={() => {
              void s.launch(setup)
              close()
            }}
          >
            <Cloud size={16} />
            {hardware ? '提交 176 真机' : '提交云仿真'} · {w.shots} 次
          </button>
        </div>
      </div>
    </Dialog>
  )
}
function Controls({ s, cloud, busy }: { s: StudioState; cloud: () => void; busy: boolean }) {
  const { w, edit, update } = s,
    { d } = w,
    phi = phase(d),
    single = interferometer(d),
    deg = phi ?? single
  const [options, expand] = useState(false),
    [more, setMore] = useState(false)
  const mod = (next: Design) => {
    const a = matching(next)
    edit(next, a ? countId(a) : '')
  }
  const adjust = (n: number) => mod(phi === null ? { ...ramsey(n), axes: d.axes } : bell(n, d.axes))
  const changeAxis = (a: Axes) => mod({ ...d, axes: a })
  function setNoise(i: number, n: number) {
    const v = [...w.noise] as Noise
    v[i] = n
    update({ noise: v, seen: '' })
  }
  return (
    <aside className="s-card panel-controls">
      <div className="surface-title">
        <h2>
          <SlidersHorizontal size={17} /> 实验参数
        </h2>
        <button
          className="s-link"
          onClick={() => edit(bell(0), '20-26:pair:bell.0.XX', { noise: [0, 0], shots: 512 })}
        >
          <RotateCcw size={14} /> 恢复示例
        </button>
      </div>
      {deg !== null ? (
        <div className="phase-field">
          <div className="s-between">
            <h3>{phi === null ? '旋转角' : '相对相位'} φ</h3>
            <b>{deg}°</b>
          </div>
          <div className="phase-wheel">
            <svg viewBox="0 0 80 80" aria-hidden="true">
              <circle cx="40" cy="40" r="33" fill="#f0f1ff" stroke="#cdd4ff" />
              <path d="M7 40h66M40 7v66" stroke="#c1c7ec" strokeDasharray="2 2" />
              {Array.from({ length: 24 }, (_, i) => (
                <path key={i} d="M40 7v4" transform={'rotate(' + 15 * i + ' 40 40)'} stroke="#9ea3e2" />
              ))}
              <path
                d="M40 40H69"
                stroke="#1554b8"
                strokeWidth="2.8"
                transform={'rotate(' + -deg + ' 40 40)'}
              />
              <circle cx="68.5" cy="40" r="4.5" fill="#1554b8" transform={'rotate(' + -deg + ' 40 40)'} />
              <circle cx="40" cy="40" r="3" fill="#1554b8" />
            </svg>
            <div>
              <input
                type="range"
                min={0}
                max={single !== null ? 360 : 359}
                value={deg}
                step={1}
                onChange={(e) => adjust(+e.target.value)}
                aria-label="相位角"
              />
              <div className="stops">
                {[0, 90, 180, 270].map((n) => (
                  <button key={n} aria-pressed={deg === n} onClick={() => adjust(n)}>
                    {n}°
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="phase-field">
          <h3>自定义制备</h3>
          <p>点击门改参数或移动。测量基单独选择，切换方向不会改动制备门。</p>
        </div>
      )}
      <AxisControl v={d.axes} set={changeAxis} />
      <div className="sample-pane">
        <div className="s-between">
          <h3>每次采样</h3>
          <select
            aria-label="采样次数"
            value={w.shots}
            onChange={(e) => update({ shots: +e.target.value })}
          >
            {shotsList.map((x) => (
              <option value={x} key={x}>
                {x} 次
              </option>
            ))}
          </select>
        </div>
        <button className="setting-more" onClick={() => expand(!options)} aria-expanded={options}>
          <span>模拟读出误差</span>
          <b>
            {w.noise.some(Boolean) ? w.noise.join('% / ') + '%' : '关闭'}
            <ChevronDown size={15} />
          </b>
        </button>
        {options && (
          <div className="s-stack compact">
            {[0, 1].map((i) => (
              <label className="noise-line" key={i}>
                P({i ? '0|1' : '1|0'})
                <input
                  type="range"
                  min={0}
                  max={30}
                  value={w.noise[i]}
                  onChange={(e) => setNoise(i, +e.target.value)}
                />
                <b>{w.noise[i]}%</b>
              </label>
            ))}
            <small>两个比特独立翻转，参数相同。不会改写真机记录。</small>
          </div>
        )}
        <button className="setting-more" onClick={() => setMore(!more)} aria-expanded={more}>
          <span>记录我的预测</span>
          <b>
            {s.forecast === null ? '未填写' : s.forecast + '%'}
            <ChevronDown size={15} />
          </b>
        </button>
        {more && (
          <div className="s-stack compact">
            <label className="noise-line">
              同值率
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={s.forecast ?? 50}
                onChange={(e) => s.predict(+e.target.value)}
              />
              <b>{s.forecast ?? 50}%</b>
            </label>
            <button className="s-link" onClick={() => s.predict(s.forecast === null ? 50 : null)}>
              {s.forecast === null ? '记为 50%' : '移除预测'}
            </button>
          </div>
        )}
      </div>
      <div className="run-actions">
        {s.mapped && (
          <button className="s-link" onClick={() => s.mapPair(undefined)}>
            真机预选 {pairName(s.mapped)}　取消预选 <X size={14} />
          </button>
        )}
        <button className="s-primary" onClick={s.local}>
          <Play size={15} fill="currentColor" />
          本地运行 <span>{w.shots} 次</span>
        </button>
        <button className="s-button" onClick={cloud} disabled={!!w.pending || busy}>
          {busy ? (
            '编排任务进行中'
          ) : w.pending ? (
            <>
              <LoaderCircle size={17} className="spinning" /> {s.stage || '正在连接'}
            </>
          ) : (
            <>
              <Cloud size={17} />
              天衍云运行 <ArrowRight size={14} />
            </>
          )}
        </button>
        <small>
          {busy
            ? '等待编排回读后即可提交。'
            : w.pending
              ? '可切换页面，任务完成后会写入实验簿。'
              : s.caps.hardware
                ? '四种云仿真 · 176 超导真机'
                : s.caps.cloud
                  ? '全振幅 · 张量网络 · 稳定子 · 带噪仿真'
                  : '本地模式 · 支持 QCIS 导出'}
        </small>
      </div>
    </aside>
  )
}
function Readout({
  s,
  onSource,
  guide,
}: {
  s: StudioState
  onSource: (x: Source) => void
  guide: () => void
}) {
  const { w, archive, trial } = s
  const [tab, select] = useState<'plot' | 'table'>('plot')
  const p = ideal(w.d),
    ctx = studioContext(s),
    counts = ctx.counts
  const ref = counts ? normalize(counts) : null
  const opts =
    ctx.spec.backend === 'tianyan_swn'
      ? expected(ctx.spec)
      : w.noise.some(Boolean) && !archive
        ? confuse(p, w.noise)
        : null
  const method = archive
    ? archive.batch.backend === 'tianyan176'
      ? '真机归档'
      : '仿真归档'
    : trial?.imported
      ? '导入记录'
      : trial
        ? platforms[trial.t.backend]
        : '理想预测'
  const diff = ref ? 100 * (matches(ref) - matches(p)) : 0
  return (
    <section className="s-card readout">
      <div className="surface-title">
        <div className="s-inline">
          <h2>测量分布</h2>
          <Tag>{axesName(w.d.axes)}</Tag>
        </div>
        {counts ? (
          <Segments
            value={tab}
            set={select}
            label="分布视图"
            choices={[
              ['plot', '图表'],
              ['table', '计数'],
            ]}
          />
        ) : (
          <small>末态 · 理想计算</small>
        )}
      </div>
      <div className="readout-inner">
        {tab === 'table' && counts ? (
          <div className="table-zone">
            <CountTable counts={counts} target={p} />
          </div>
        ) : (
          <Bars target={p} counts={counts} label={method} compare={opts} />
        )}
        <div className="stat-strip">
          <div>
            <small>理想同值率</small>
            <strong>{pct(matches(p))}</strong>
          </div>
          <div className="aqua">
            <small>{counts ? method + '同值率' : '理想关联量'}</small>
            <strong>{ref ? pct(matches(ref)) : <Num v={corr(p)} />}</strong>
          </div>
          <div>
            <small>{counts ? '相差（百分点）' : '最可能的读数'}</small>
            <strong>
              {counts ? (
                <>
                  {diff > 0.05 ? '+' : ''}
                  <Num v={diff} d={1} />
                </>
              ) : (
                labels.filter((_, i) => Math.max(...p) - p[i] < 1e-8).join(' / ')
              )}
            </strong>
          </div>
        </div>
      </div>
      <div className="source-strip">
        <div className="s-inline">
          {archive ? (
            <button className="s-link" onClick={() => onSource(archive)}>
              <Info size={15} />
              {platforms[archive.batch.backend]} · {pairName(archive.batch.pair)} · {archive.batch.shots}{' '}
              次 · 查原始记录
            </button>
          ) : trial ? (
            <button className="s-link" onClick={() => s.go('book', 'pairs')}>
              <NotebookPen size={15} /> {trial.imported ? '导入报告' : method} · {trial.t.shots} 次 ·
              在实验簿查看
            </button>
          ) : (
            <small>还没有这条线路的测量数据。点击运行生成新记录。</small>
          )}
        </div>
        <button className="s-link" onClick={guide}>
          <AssistantIcon size={15} />
          问助教
        </button>
      </div>
      {trial?.forecast != null && ref && (
        <Help>
          本次预测 {trial.forecast}%，实际同值率 {pct(matches(ref), 2)}，差{' '}
          {Math.abs(100 * matches(ref) - trial.forecast).toFixed(2)} 个百分点。
        </Help>
      )}
    </section>
  )
}
export function ChallengeBanner({ s }: { s: StudioState }) {
  const i = s.w.quest!,
    g = goals[i]
  const [checked, set] = useState<Design | null>(null)
  const [hint, show] = useState(false)
  const result = checked && equal(checked, s.w.d) ? grade(i, checked) : null
  return (
    <div className="s-card construction">
      <div className="s-between wrap">
        <div>
          <h2>
            <Target size={17} /> {g.name}
          </h2>
          <p>{g.details}</p>
        </div>
        <div className="s-inline wrap">
          <span>
            {s.w.d.gates.length} / {g.budget} 门
          </span>
          <button className="s-button" onClick={() => show(!hint)}>
            {hint ? '隐藏提示' : '查看提示'}
          </button>
          <button
            className="s-primary"
            onClick={() => {
              const a = s.w.d
              set(a)
              if (grade(i, a).correct) {
                s.update({ solved: s.w.solved.map((e, k) => (k === i ? a : e)) })
              }
            }}
          >
            验证线路
          </button>
          <button className="s-icon" aria-label="退出构造任务" onClick={() => s.update({ quest: null })}>
            <X size={18} />
          </button>
        </div>
      </div>
      {hint && <Help>{g.hint}</Help>}
      {result && (
        <div className="task-feedback">
          <Help alert={!result.correct}>
            {result.issue}　重合度 <Num v={result.fidelity} d={5} />
            。只验证制备门，独立于读出设置。
          </Help>
          <div className="s-inline wrap">
            {result.tests.map((t) => (
              <Tag key={t.word} kind={t.probabilities ? 'teal' : 'amber'}>
                {t.word} · {t.probabilities ? '概率通过' : '概率不同'} ·{' '}
                {t.overlap < 1e-10 ? '正交' : Math.round(t.phase) + '°'}
              </Tag>
            ))}
            <button className="s-link" onClick={() => s.go('quest', 'gates')}>
              查看构造任务 <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
export function Workbench({ s, r, guide }: { s: StudioState; r: RollState; guide: () => void }) {
  const [modal, open] = useState<'templates' | 'cloud' | Source>()
  const close = () => open(undefined)
  return (
    <div className="bench-root">
      <div className="bench-title">
        <div className="s-inline">
          <h1>{title(s.w.d)}</h1>
          <button className="template-btn" onClick={() => open('templates')}>
            <Layers size={15} />
            切换实验 <ChevronDown size={13} />
          </button>
        </div>
        <div className="s-inline wrap bench-tools">
          <button className="s-button" onClick={() => s.go('research', 'fringe')}>
            <LineChart size={15} />
            相位扫描
          </button>
          <button className="s-button" onClick={() => s.go('quest', 'blind')}>
            <Target size={15} />
            挑战黑箱
          </button>
        </div>
      </div>
      {s.w.quest !== null && <ChallengeBanner key={s.w.quest} s={s} />}
      <div className="bench-grid">
        <div className="board-wrap">
          <Circuit s={s} />
        </div>
        <Controls s={s} busy={!!r.data.pending} cloud={() => open('cloud')} />
        <Readout s={s} guide={guide} onSource={open} />
      </div>
      <div className="work-footer">
        <button
          className="s-link"
          onClick={() => {
            try {
              const next = toRoll(s.w.d)
              r.loadFree(next)
              if (!r.mission)
                s.notify('已复制到编排台，保留测量分布。斜向测量已展开为旋转门，原始计数仍在工坊。')
            } catch {
              s.setFailure('这份线路暂未通过转换复核，工坊原稿不变。')
            }
          }}
        >
          复制到编排台 <ArrowRight size={15} />
        </button>
        <button className="s-link" onClick={() => s.go('research', 'readout')}>
          查看真机筛查与异常排查 <ArrowRight size={15} />
        </button>
      </div>
      {modal === 'templates' && <Templates s={s} close={close} />}
      {modal === 'cloud' && <CloudRun s={s} busy={!!r.data.pending} close={close} />}
      {modal && typeof modal === 'object' && <SourceDetails e={modal} studio={s} close={close} />}
    </div>
  )
}
