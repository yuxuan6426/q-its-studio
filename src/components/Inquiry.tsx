import { useState, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  BookOpenText,
  Calculator,
  ChartNoAxesCombined,
  Check,
  Cpu,
  Database,
  FlaskConical,
  Goal,
  Info,
  Lightbulb,
  ListChecks,
  Microscope,
  ScanSearch,
  SlidersHorizontal,
  Target,
  Waypoints,
} from 'lucide-react'
import {
  candidates,
  control,
  distribution,
  hardwareStats,
  labels,
  margins,
  matchRate,
  pair,
  percent,
  prepA,
  prepB,
  reverse,
  same,
  total,
  transferSample,
  type Cells,
} from '../domain/physics.ts'
import {
  claims,
  describe,
  diagnosticNote,
  forecastNotes,
  hardwareNotes,
  item,
  probeNotes,
  questions,
  revisionNote,
  type Reason,
  type Step,
} from '../domain/lesson.ts'
import { answersOf, ready, values, type Attempt } from '../domain/session.ts'
import {
  Chip,
  Counts,
  Dialog,
  Explain,
  Forward,
  Options,
  PanelHead,
  SmallLink,
  Tip,
  type Choose,
} from './Common.tsx'
import { Coach } from './Coach.tsx'
import { MathText, PhaseMath, PrepCards, RunDetail } from './Science.tsx'
import { Counterfactuals } from './Predictions.tsx'
import { Sampling } from './Sampling.tsx'

type Props = {
  attempt: Attempt
  step: Step
  choose: Choose
  next: () => void
  review: boolean
  resume: () => void
}
const prompts = {
  observe: '选择理由',
  reason: '查看制备与预测',
  probe: '预测换基结果',
  forecast: '核对理论预测',
  verify: '查看真机记录',
  swap: '核对实验依据',
  diagnose: '查看对照结果',
  debrief: '开始独立挑战',
  transfer: '提交并查看解析',
  summary: '完成',
}
const firstSeries = [
  { name: 'A 组', counts: prepA.counts },
  { name: 'B 组', counts: prepB.counts },
]
function Basics() {
  return (
    <div className="prose">
      <p>
        每次重新制备两个量子比特，在 Z 基下各测一次。结果是一对标签。比如 01 表示左边读到 0、右边读到 1。
      </p>
      <div className="bit-grid">
        {labels.map((k, i) => (
          <div key={k}>
            <b>{k}</b>
            <small>{i === 0 || i === 3 ? '同值' : '异值'}</small>
          </div>
        ))}
      </div>
      <p>柱高表示这个组合出现了几次。沿同一颜色把四根柱子加起来，应得到 128。</p>
      <Tip>
        同值率 =（00 的次数 + 11 的次数）÷ 总次数。频数来自有限次重复，概率是模型对每种结果的预期。
      </Tip>
    </div>
  )
}
function FirstChart() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Counts
        title="Z 基测量结果"
        series={firstSeries}
        tag={
          <>
            <Chip kind="simulation">
              <Database size={13} />
              天衍仿真
            </Chip>
            <span>每组独立测量 128 次</span>
          </>
        }
        footer={
          <>
            <Explain>
              <Basics />
            </Explain>
            <SmallLink action={() => setOpen(true)}>数据来源</SmallLink>
          </>
        }
      />
      {open && (
        <Dialog title="这两组读数从哪里来？" onClose={() => setOpen(false)}>
          <div className="prose">
            <p>
              两组均为天衍量子计算云平台的历史仿真记录，采集于 2026 年 12 月 23 日。测量基为
              ZZ，未开启读出矫正，未注入人工噪声。
            </p>
            <dl className="record-meta">
              <dt>A 组</dt>
              <dd>
                全振幅仿真 · <code>{prepA.backend}</code>
              </dd>
              <dt>B 组</dt>
              <dd>
                稳定子仿真 · <code>{prepB.backend}</code>
              </dd>
            </dl>
            <p>两组使用的制备线路和仿真器都不同，无法单独归因于仿真器。未出现的读数记为 0。</p>
            <Tip>写下首次判断和理由后，你可以展开制备线路，查看每个门的含义及原始指令。</Tip>
          </div>
        </Dialog>
      )}
    </>
  )
}
function BasisPlot({
  angle,
  change,
  disabled,
}: {
  angle: number
  change: (x: number) => void
  disabled: boolean
}) {
  const [mode, setMode] = useState<'rate' | 'all'>('rate')
  const [math, show] = useState(false)
  const p = (angle * Math.PI) / 180,
    x = 20 + 65 * Math.sin(p),
    y = 83 - 65 * Math.cos(p)
  const data = candidates.map((c) => distribution(c, angle))
  return (
    <section className="panel basis">
      <PanelHead icon={SlidersHorizontal} aside={<Chip kind="theory">理论预测 · 未采样</Chip>}>
        旋转测量基
      </PanelHead>
      <p className="panel-intro">每次取新制备的副本，两位一起从 Z 轴转向 X 轴。</p>
      <div className="basis-control">
        <svg className="basis-dial" viewBox="0 0 110 104" aria-hidden="true">
          <path d="M20 14 A69 69 0 0 1 89 83 L20 83Z" fill="#e8ebff" />
          <path d="M20 14 A69 69 0 0 1 89 83" fill="none" stroke="#b7c0fb" strokeDasharray="2 3" />
          <path d="M20 7V83H96" fill="none" stroke="#9ca8bf" strokeWidth="1.4" />
          <text x="5" y="14">
            Z
          </text>
          <text x="91" y="99">
            X
          </text>
          <path d={'M20 83L' + x + ' ' + y} stroke="#1554b8" strokeWidth="3" strokeLinecap="round" />
          <circle cx="20" cy="83" r="3.6" fill="#1554b8" />
          <circle cx={x} cy={y} r="6" fill="#0e4399" stroke="#fff" strokeWidth="2" />
        </svg>
        <div>
          <div className="row">
            <label htmlFor="basis">测量角度</label>
            <b>{angle}°</b>
          </div>
          <input
            type="range"
            id="basis"
            min="0"
            max="90"
            step="1"
            value={angle}
            disabled={disabled}
            onChange={(e) => change(Number(e.target.value))}
            style={{ background: `linear-gradient(90deg,#1554b8 ${(angle / 90) * 100}%,#dce1f1 0)` }}
          />
          <div className="row quick-axes">
            {[0, 45, 90].map((v, i) => (
              <button
                type="button"
                key={v}
                disabled={disabled}
                aria-pressed={v === angle}
                onClick={() => change(v)}
              >
                {['Z 基 · 0°', '45°', 'X 基 · 90°'][i]}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="row lab-subhead">
        <h3>{mode === 'rate' ? '同值率' : '各读数的概率'}</h3>
        <button className="text-link" onClick={() => setMode(mode === 'rate' ? 'all' : 'rate')}>
          <ArrowLeftRight size={15} />
          {mode === 'rate' ? '查看完整分布' : '查看同值率'}
        </button>
      </div>
      <div aria-live="polite" className="predictions">
        {mode === 'rate' ? (
          data.map((cells, i) => (
            <div key={i} className="rate-line">
              <i className={'letter c' + i}>{candidates[i]}</i>
              <span className="track">
                <span
                  className={'c' + i}
                  style={{ transform: 'scaleX(' + matchRate(cells).toFixed(4) + ')' }}
                />
              </span>
              <b>{percent(matchRate(cells), 2)}</b>
            </div>
          ))
        ) : (
          <div className="data-scroll">
            <table className="data-table">
              <caption className="sr-only">理论分布</caption>
              <thead>
                <tr>
                  <th>制备</th>
                  {labels.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((c, i) => (
                  <tr key={i}>
                    <th>{candidates[i]}</th>
                    {c.map((n, k) => (
                      <td key={k}>{percent(n, 2)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="plot-footer">
        <span>同值率 = P(00) + P(11)</span>
        <SmallLink action={() => show(true)}>公式与推导</SmallLink>
      </div>
      {math && (
        <Dialog title="相对相位与测量基" onClose={() => show(false)}>
          <PhaseMath />
        </Dialog>
      )}
    </section>
  )
}
function HardwarePlot({
  flipped,
  flip,
  disabled,
}: {
  flipped: boolean
  flip: () => void
  disabled: boolean
}) {
  const [detail, set] = useState(false)
  const view = (c: Cells) => (flipped ? reverse(c) : c)
  const counts = view(pair.counts)
  const data = [
    { name: '翻转控制', counts: view(control.counts) },
    { name: '关联实验', counts },
  ]
  return (
    <Counts
      title="天衍 176 · Z 基"
      hardware
      flip={flipped}
      series={data}
      tag={
        <>
          <Chip kind="hardware">
            <Cpu size={14} />
            真机实测
          </Chip>
          <span>Q1 与 Q7 · 每组 128 次</span>
        </>
      }
      footer={
        <div className="hardware-footer">
          <div className="row">
            <button className="secondary" onClick={flip} aria-pressed={flipped} disabled={disabled}>
              <ArrowLeftRight size={16} />
              {flipped ? '还原位序' : '交换左右位'}
            </button>
            <button className="text-link" onClick={() => set(true)}>
              关联线路
              <Waypoints size={16} />
            </button>
          </div>
          <div className="stats" aria-live="polite">
            <div>
              <span>关联同值</span>
              <b>
                {same(counts)} / {total(counts)}
              </b>
            </div>
            <div>
              <span>左位为 1</span>
              <b>{margins(counts).left} 次</b>
            </div>
            <div>
              <span>右位为 1</span>
              <b>{margins(counts).right} 次</b>
            </div>
          </div>
          <span>{flipped ? '已交换显示位序。' : '按归档原序显示。'}同值只统计 00、11 两格。</span>
          {detail && (
            <Dialog title="关联实验归档" onClose={() => set(false)}>
              <RunDetail run={pair} />
            </Dialog>
          )}
        </div>
      }
    />
  )
}
function InitialDecision({ attempt }: { attempt: Attempt }) {
  return (
    <div className="quoted">
      <span>首次判断</span>
      {describe(item('claim', '', claims), answersOf(attempt).observe?.claim)}
    </div>
  )
}
function Evidence({ a }: { a: Attempt }) {
  const known = answersOf(a),
    h = hardwareStats()
  return (
    <section className="panel evidence">
      <PanelHead icon={ScanSearch}>哪些结论站得住？</PanelHead>
      <div className="result-block">
        <h3>01　从读数到量子态</h3>
        <p>{revisionNote(known)}</p>
        <p className="small">
          理想 Z 基同值率都是 100%。换到 X 基，A 为 0%，B 为 100%，C 为 50%。这些是由制备模型得到的预测。
        </p>
        <Sampling />
      </div>
      <div className="result-block">
        <h3>02　从异常到原因</h3>
        <p>{hardwareNotes[known.swap!.cause]}</p>
        <div className="stats">
          <div>
            <span>原位序</span>
            <b>{percent(h.rate)}</b>
          </div>
          <div>
            <span>交换后</span>
            <b>{percent(matchRate(reverse(pair.counts)))}</b>
          </div>
          <div>
            <span>同值次数</span>
            <b>{h.same}</b>
          </div>
        </div>
        <p className="small">
          95% Wilson 区间为 {h.interval.map((p) => percent(p)).join(' 至 ')}
          ，假定独立采样且概率恒定。区间包含 50% 也无法证明两个读数独立。
        </p>
      </div>
      {known.diagnose && (
        <div className="result-block">
          <h3>03　对照设计</h3>
          <p>{diagnosticNote(known)}</p>
        </div>
      )}
      <details>
        <summary>查看统计依据与下一次检查</summary>
        <p>
          经验分布到理想目标的总变差距离为 {h.tvTarget}，到两种简化对照均为 {h.tvOmit}
          。距离等于各格概率差绝对值之和的一半。对照是事后提出的，距离不表示故障概率。
        </p>
        <p>
          翻转控制的 01 出现 114
          次，只覆盖一个输入。若重新采集，应固定映射、线路与时间窗口，先分开制备四种计算基输入，记录全部读数并核验两侧位序，再验证换基门。当前没有相应的真机补测。
        </p>
      </details>
    </section>
  )
}
export function Inquiry({ attempt: a, step, choose, next, review, resume }: Props) {
  const [required, setRequired] = useState(false)
  const d = values(a, step),
    known = answersOf(a),
    fields = questions(step, known, a.mode)
  const quick = a.mode === 'quick'
  const chooseOptions = (compact = false) =>
    fields.map((f) => (
      <Options
        key={f.key}
        field={f}
        value={d[f.key]}
        choose={choose}
        compact={compact}
        disabled={review}
      />
    ))
  const go = (hint?: string, label?: string) =>
    review ? (
      <Forward enabled onClick={resume} label="返回当前进度" />
    ) : (
      <Forward enabled={ready(a)} onClick={next} label={label ?? prompts[step]} disabledHint={hint} />
    )
  const coach = known.reason ? (
    <Coach key={known.reason.why} reason={known.reason.why as Reason} disabled={review} />
  ) : null
  const card = (content: ReactNode, extra = '') => (
    <section className={'panel task ' + extra}>{content}</section>
  )
  const frame = (left: ReactNode, right: ReactNode, extra = '') => (
    <div className={'lab-grid ' + extra}>
      {left}
      {right}
    </div>
  )
  switch (step) {
    case 'observe':
    case 'reason': {
      const why = step === 'reason'
      return frame(
        <FirstChart />,
        card(
          <>
            <PanelHead
              icon={why ? Lightbulb : Goal}
              aside={
                <span className="task-step">
                  {why ? '02' : '01'} <span>/ 02</span>
                </span>
              }
            >
              {why ? '说说你的依据' : '做出预测'}
            </PanelHead>
            {why && <InitialDecision attempt={a} />}
            {chooseOptions(why)}
            {required && !ready(a) && (
              <span className="input-error" role="alert">
                {why ? '请选择一项依据，再提交。' : '请先选择一项判断。'}
              </span>
            )}
            {review ? (
              go()
            ) : (
              <Forward
                enabled
                onClick={() => {
                  if (ready(a)) {
                    next()
                    return
                  }
                  setRequired(true)
                  document.querySelector<HTMLInputElement>('.opening fieldset input')?.focus()
                }}
                label={why ? (quick ? '提交并换基验证' : '提交并设计测量') : '下一步，选择理由'}
              />
            )}
          </>,
        ),
        'opening',
      )
    }
    case 'probe':
      return frame(
        <section className="panel">
          <PanelHead icon={BookOpenText}>揭开三种制备</PanelHead>
          <p className="panel-intro">
            A、B 来自已归档的线路，下面写出它们的理想末态。加入 C 作为第三种解释。
          </p>
          <PrepCards />
        </section>,
        card(
          <>
            <PanelHead icon={FlaskConical}>设计下一次测量</PanelHead>
            {coach}
            {chooseOptions(true)}
            {go()}
          </>,
        ),
      )
    case 'forecast':
      return frame(
        <section className="panel">
          <PanelHead icon={Waypoints}>制备不变，换基测量</PanelHead>
          <p className="panel-intro">{probeNotes[known.probe!.next]}</p>
          <PrepCards result />
        </section>,
        card(
          <>
            <PanelHead icon={Target}>预测 X 基读数</PanelHead>
            <p>取新副本，两位都先做 H 再测 Z，等价于测 X。对每种制备，预测两位读数相同或不同的情况。</p>
            <div className="forecast">{chooseOptions(true)}</div>
            <Tip>“总不同”指每次得到 01 或 10。“各占一半”指同值与异值各有一半概率。</Tip>
            {go()}
          </>,
        ),
      )
    case 'verify':
      return frame(
        <BasisPlot
          angle={Number(d.angle ?? 0)}
          change={(x) => choose('angle', String(x))}
          disabled={review}
        />,
        card(
          <>
            <PanelHead icon={ChartNoAxesCombined}>检验你的判断</PanelHead>
            {quick ? (
              <>
                <details className="preparation">
                  <summary>认识 A、B 和新增的 C</summary>
                  <PrepCards />
                </details>
                <p className="brief">
                  A、B 是相对相位相反的两个 Bell 态。C 用一枚公平硬币决定准备 00 或 11。
                </p>
                {coach}
              </>
            ) : (
              <div className="forecast-check">
                <span>{d.sawX ? '你的预测与 X 基理论值' : '你写下的 X 基预测'}</span>
                {forecastNotes(known).map((x) => (
                  <div key={x.key}>
                    <b>{x.key}</b>
                    {x.prediction}
                    {d.sawX && (
                      <span>
                        {x.expected}
                        {x.supported ? <Check size={15} /> : <Info size={15} />}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {d.sawX ? (
              chooseOptions(true)
            ) : (
              <Tip>点选「X 基 · 90°」或把滑杆拖到最右，比较三组同值率，再修订或保留你的判断。</Tip>
            )}
            {go()}
          </>,
        ),
      )
    case 'swap':
      return frame(
        <HardwarePlot
          flipped={d.flipped === '1'}
          flip={() => choose('flipped', d.flipped === '1' ? '0' : '1')}
          disabled={review}
        />,
        card(
          <>
            <PanelHead icon={Microscope}>检查异常读数</PanelHead>
            <p>
              翻转控制的目标读数是 01。关联实验沿用 A 的制备，理想结果只应出现 00 和
              11。两组都关闭了读出矫正。
            </p>
            <Tip kind={d.didFlip ? 'ok' : 'info'}>
              {d.didFlip
                ? '已对调 01 和 10，检查同值次数是否变化。'
                : '有人怀疑左右位读反了。先交换一次显示顺序，比较同值次数。'}
            </Tip>
            {chooseOptions(true)}
            {go(
              !d.didFlip ? '请先点一次「交换左右位」' : undefined,
              quick ? '核对实验依据' : '设计排查对照',
            )}
          </>,
        ),
      )
    case 'diagnose':
      return frame(
        <section className="panel">
          <PanelHead icon={ScanSearch}>两种可能的解释</PanelHead>
          <p className="panel-intro">
            {hardwareNotes[known.swap!.cause]}下面是两个刻意简化的理想模型，暂按左 Q7、右 Q1 解读。
          </p>
          <div className="theory-card">
            <h3>甲　省略 CZ</h3>
            <p>其余门理想执行。Q7 回到 |0⟩，Q1 处于 |+⟩。</p>
          </div>
          <div className="theory-card">
            <h3>乙　重置 Q7</h3>
            <p>先理想制备 A，再把 Q7 重置为 |0⟩，忽略重置前的结果。Q1 成为最大混合态。</p>
          </div>
          <Tip>
            两者测 Z 都预言 00 和 01 各占一半。只能多做一项检查，需同时选定测量方向和要保留的统计量。
          </Tip>
        </section>,
        card(
          <>
            <PanelHead icon={Calculator}>让预言分开</PanelHead>
            {chooseOptions(true)}
            {go()}
          </>,
          'diagnostic',
        ),
      )
    case 'debrief':
      return frame(
        <Evidence a={a} />,
        card(
          <>
            <PanelHead icon={SlidersHorizontal} aside={<Chip kind="theory">理想对照</Chip>}>
              换一种方式排查
            </PanelHead>
            <Counterfactuals />
            <Tip>接下来是独立挑战。提交前将暂时收起手册、记录和提示。</Tip>
            {go()}
          </>,
        ),
      )
    case 'transfer':
      return frame(
        <section className="panel challenge">
          <PanelHead icon={Target} aside={<Chip>构造情境</Chip>}>
            换一份陌生的记录
          </PanelHead>
          <p>一个新实验在 Z 基下独立测量 128 次。实验员声称每次都制备了下面这个量子态。</p>
          <div className="formula-card">
            <MathText tex="\Psi^+=(|01\rangle+|10\rangle)/\sqrt{2}" />
          </div>
          <div className="bit-grid">
            {labels.map((k, i) => (
              <div key={k}>
                <span>{k}</span>
                <b>{transferSample[i]} 次</b>
              </div>
            ))}
          </div>
          <p className="small">这组计数专为迁移题构造。所有问题共用这一情境，只在整份提交后给出解析。</p>
        </section>,
        card(
          <>
            <PanelHead icon={ListChecks} aside={<Chip>无提示</Chip>}>
              独立作答
            </PanelHead>
            <div className="independent">{chooseOptions(true)}</div>
            {go('已完成 ' + fields.filter((f) => d[f.key]).length + ' / ' + fields.length + ' 项')}
          </>,
          'transfer-grid',
        ),
      )
    default:
      return null
  }
}
