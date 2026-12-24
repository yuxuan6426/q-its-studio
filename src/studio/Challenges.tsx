import { lazy, useMemo, useState } from 'react'
import {
  ArrowRight,
  Award,
  Check,
  ChevronRight,
  Dices,
  GitFork,
  Lightbulb,
  Play,
  RotateCcw,
  ScanLine,
  Send,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react'
import type { StudioState } from '../lab/workspace.ts'
import type { RollState } from '../composer/session.ts'
import { LevelSelect } from './play/Missions.tsx'
import { puzzles } from '../composer/puzzles.ts'
import { design, gate, ideal, labels, pct, xx } from '../lab/engine.ts'
import {
  bases,
  batchInformation,
  cnot,
  decide,
  distributionFor,
  goals,
  grade,
  mysteries,
  newGame,
  observe,
  play,
  type Basis,
} from '../lab/challenges.ts'
import { Bars, Heading, Help, Num, Segments, Tag } from './parts.tsx'

const Gaps = lazy(() => import('./play/Gaps.tsx'))
function GameSelect({ s, change }: { s: StudioState; change: (i: number) => void }) {
  return (
    <nav className="case-nav" aria-label="黑箱关卡">
      {mysteries.map((m, i) => (
        <button
          key={m.name}
          aria-current={s.w.game.level === i ? 'step' : undefined}
          onClick={() => change(i)}
        >
          <span>{s.w.wins.includes(i) ? <Check size={15} /> : i + 1}</span>
          {m.name}
        </button>
      ))}
    </nav>
  )
}

function Blind({ s }: { s: StudioState }) {
  const g = s.w.game
  const { m, weights, remaining, target, history, done, solved, correct } = useMemo(() => play(g), [g])
  const [basis, set] = useState<Basis>('ZZ'),
    [pick, mark] = useState<number>()
  const [tip, hint] = useState(false),
    [conflict, ask] = useState<number>()
  const info = useMemo(() => bases.map((a) => batchInformation(m, weights, a)), [m, weights])
  const best = bases[info.indexOf(Math.max(...info))]
  const last = history.at(-1),
    selected = g.pick ?? pick
  const chosen = bases.indexOf(basis),
    known = target !== null
  const active = known ? target : selected
  const value = selected !== undefined ? weights[selected] : 0
  function change(i: number) {
    if (g.level === i) return
    if (g.path.length && !done) ask(i)
    else reset(i)
  }
  function reset(i: number, seed?: number) {
    s.game(newGame(i, seed))
    set('ZZ')
    mark(undefined)
    hint(false)
    ask(undefined)
  }
  return (
    <div className="s-stack">
      <GameSelect s={s} change={change} />
      {conflict !== undefined && (
        <div className="blind-reset s-between wrap">
          <p>切换后，本轮未作答的计数会清空。已完成的关卡会保留。</p>
          <div className="s-inline">
            <button className="s-button" onClick={() => ask(undefined)}>
              留下
            </button>
            <button className="s-primary" onClick={() => reset(conflict)}>
              切换关卡
            </button>
          </div>
        </div>
      )}
      <div className="blind-stage">
        <div className="s-stack">
          <section className="s-card blind-board">
            <div className="blind-head">
              <div className="s-between wrap">
                <div className="s-inline">
                  <ScanLine size={21} />
                  <h2>{m.name}</h2>
                </div>
                <div className="blind-life">
                  <span>
                    剩余 {remaining} / {m.budget} 轮
                  </span>
                  {Array.from({ length: m.budget }, (_, i) => (
                    <i key={i} data-used={i >= remaining} />
                  ))}
                </div>
              </div>
              <p>{m.goal}</p>
              <small>
                同一黑箱 · 每轮制备 {m.shots} 次 · 两位各有 {m.bias}% 的独立对称读错概率
              </small>
            </div>
            <div className="blind-controls">
              <div className="basis-side">
                <div className="s-between wrap">
                  <h3>选择测量方向</h3>
                  <button className="s-link" aria-pressed={tip} onClick={() => hint(!tip)}>
                    <Lightbulb size={15} />
                    {tip ? '隐藏提示' : '看提示'}
                  </button>
                </div>
                <div className="basis-pads">
                  {bases.map((a, i) => (
                    <button
                      key={a}
                      aria-pressed={a === basis}
                      disabled={done || !remaining}
                      className={tip && best === a ? 'best' : ''}
                      onClick={() => set(a)}
                    >
                      <b>{a}</b>
                      {tip && (
                        <small>
                          <Num v={info[i]} d={2} /> bit
                        </small>
                      )}
                    </button>
                  ))}
                </div>
                <small>左字母给 Q1，右字母给 Q0。每次测量都会重新制备。</small>
              </div>
              <div className="blind-sampling">
                <div className="s-between wrap">
                  <h3>{last ? '第 ' + history.length + ' 轮读数' : '等待第一次测量'}</h3>
                  <Tag kind="teal">{last?.basis ?? '本地模拟'}</Tag>
                </div>
                <div className="blind-bins">
                  {labels.map((l, i) => (
                    <div key={l}>
                      <div className="blind-pile">
                        {Array.from({ length: m.shots }, (_, j) => (
                          <i key={j} data-filled={last && j < last.counts[i]} />
                        ))}
                      </div>
                      <b>{l}</b>
                      <small>{last ? last.counts[i] + ' 次' : '—'}</small>
                    </div>
                  ))}
                </div>
                {done ? (
                  <button className="s-button" onClick={() => reset(g.level)}>
                    <Dices size={16} />
                    更换黑箱
                  </button>
                ) : (
                  <button
                    className="s-primary"
                    disabled={remaining === 0}
                    onClick={() => s.game(observe(g, basis))}
                  >
                    <Play size={15} />
                    {remaining ? '测 ' + basis + ' · ' + m.shots + ' 次' : '轮次用完，请判断'}
                  </button>
                )}
              </div>
            </div>
            {tip && (
              <Help>
                按目前的候选权重，测 {basis} 一轮的预期信息增益为 <Num v={info[chosen]} /> bit。
                {info[chosen] < 1e-8 ? '这一轮无法区分余下的候选。' : '实际一轮可能反而更难判断。'}{' '}
                最高值出现在 {best}，已用边框标出。
              </Help>
            )}
          </section>
          <section className="s-card case-report s-stack compact">
            <div className="s-between wrap">
              <h2>
                <GitFork size={18} />
                路径回放
              </h2>
              <button
                className="s-link"
                disabled={!history.length}
                onClick={() => reset(g.level, g.seed)}
              >
                <RotateCcw size={15} />
                同一黑箱重玩
              </button>
            </div>
            {!last ? (
              <p>先选一种测量方向。每轮的计数、判断权重及不确定性的变化都会留在这里。</p>
            ) : (
              <>
                <div className="table-zone">
                  <table className="s-table">
                    <thead>
                      <tr>
                        <th>轮次</th>
                        <th>方向</th>
                        {labels.map((l) => (
                          <th key={l}>{l}</th>
                        ))}
                        <th>熵降低</th>
                        <th>领先候选</th>
                        <th>分支</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((h, i) => {
                        const j = h.weights.indexOf(Math.max(...h.weights))
                        return (
                          <tr key={i}>
                            <th>{i + 1}</th>
                            <td>{h.basis}</td>
                            {h.counts.map((c, k) => (
                              <td key={k}>{c}</td>
                            ))}
                            <td>
                              <Num v={h.change} /> bit
                            </td>
                            <td>
                              {h.weights.filter((x) => Math.abs(x - h.weights[j]) < 1e-9).length > 1
                                ? '并列'
                                : m.options[j].name}{' '}
                              · {pct(h.weights[j])}
                            </td>
                            <td>
                              <button
                                className="s-link"
                                aria-label={'重选第 ' + (i + 1) + ' 轮测量'}
                                onClick={() => {
                                  mark(undefined)
                                  set(h.basis)
                                  s.game({ ...g, path: g.path.slice(0, i), pick: null })
                                }}
                              >
                                重选
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <small>
                  重选会移除本轮及后续计数，保留黑箱和随机种子。相同路径可以复现结果，分支之间不能当作独立重复。
                </small>
              </>
            )}
          </section>
        </div>
        <div className="s-stack">
          <section className="s-card option-side s-stack">
            <div className="s-between wrap">
              <h2>哪种制备最可能？</h2>
              <Tag kind="gray">{m.options.length} 个候选</Tag>
            </div>
            <div className="s-stack compact">
              {m.options.map((o, i) => (
                <button
                  className={'option-card' + (i === target ? ' correct' : '')}
                  key={i}
                  aria-pressed={selected === i}
                  disabled={done}
                  onClick={() => mark(i)}
                >
                  <span className="s-between">
                    <b>{o.name}</b>
                    <span>
                      {i === target ? '真实制备 · ' : ''}
                      {pct(weights[i], 2)}
                    </span>
                  </span>
                  <small>{o.detail}</small>
                  <i>
                    <span
                      style={{ transform: 'scaleX(' + Math.max(0, Math.min(1, weights[i])).toFixed(4) + ')' }}
                    />
                  </i>
                </button>
              ))}
            </div>
            <div aria-live="polite">
              {known ? (
                <div className="s-stack compact">
                  <Tag kind={solved ? 'teal' : 'amber'}>
                    {solved ? <Award size={16} /> : null}
                    {solved ? '证据达标，推理通过' : correct ? '选对了，证据还不充分' : '选择与黑箱不符'}
                  </Tag>
                  <p>
                    你选了 {m.options[g.pick!].name}，其权重为 {pct(value, 3)}。黑箱是{' '}
                    {m.options[target].name}。{m.debrief}
                  </p>
                  <button className="s-primary" onClick={() => reset((g.level + 1) % mysteries.length)}>
                    下一关 <ArrowRight size={15} />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    className="s-primary submit-inference"
                    disabled={!last || selected === undefined}
                    onClick={() => s.game(decide(g, selected!))}
                  >
                    <Send size={15} />
                    {selected === undefined ? '选择一个候选' : '提交判断 · ' + m.options[selected].name}
                  </button>
                  <small>
                    {last && selected !== undefined
                      ? value >= 0.9
                        ? '该候选已经越过 90% 门槛。'
                        : '当前权重低于 90%。' + (remaining ? '可以再测一轮。' : '仍可揭晓并重玩。')
                      : '至少测一轮再判断。选对且权重达到 90% 即通关。'}
                  </small>
                </>
              )}
            </div>
          </section>
          <section className="s-card case-report s-stack compact">
            <h2>先看预言，再做选择</h2>
            <small>{basis} 读出 · 含已知读错概率</small>
            <div className="table-zone">
              <table className="s-table mini-likelihood">
                <thead>
                  <tr>
                    <th>候选</th>
                    {labels.map((l) => (
                      <th key={l}>{l}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {m.options.map((o, i) => (
                    <tr key={i} data-active={i === active}>
                      <th>{o.name}</th>
                      {distributionFor(m, o, basis).map((x, k) => (
                        <td key={k}>{pct(x, 1)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details>
              <summary>候选权重怎么算？</summary>
              <p>
                开局每个候选等可能。每轮把之前的权重乘以四种读数概率的对应计数次幂，再除以所有候选的权重和。计数的多项式系数在归一化时抵消。
              </p>
              <p>
                提示会枚举本轮所有可能计数组合，按各自概率加权计算平均熵降低。权重只描述所列的候选模型。90%
                是游戏规则，不能用它给真实硬件作认证。
              </p>
            </details>
          </section>
        </div>
      </div>
      <section className="s-card guided-rounds">
        <div>
          <h3>为什么有的测量没有帮助？</h3>
          <p>依次测 XY、ZZ、XY、XY。比较每一轮的候选权重，尝试从第二轮分支。</p>
          <button className="s-link" onClick={() => reset(2, 21)}>
            载入固定题 <ChevronRight size={15} />
          </button>
        </div>
        <div>
          <h3>超过 95% 也会答错吗？</h3>
          <p>
            从精心挑选的随机种子开始。只测一次 XX，记下领先者，再揭晓。它展示一种可能，不代表常见程度。
          </p>
          <button className="s-link" onClick={() => reset(1, 84)}>
            载入反例 <ChevronRight size={15} />
          </button>
        </div>
        <small>载入会另起一局。已完成的关卡保留，当前轮次的计数会清空。</small>
      </section>
    </div>
  )
}

function Gates({ s }: { s: StudioState }) {
  const [good, flip] = useState(0)
  const gates = good ? cnot(0) : [gate('Y2P', 1), gate('CZ'), gate('Y2M', 1)]
  const result = grade(3, design(gates))
  const probe = design([gate('Y2P'), ...gates], xx)
  return (
    <div className="s-stack">
      <div className="native-challenges">
        {goals.map((g, i) => (
          <article className="s-card gate-trial" key={i}>
            <div className="s-between">
              <Tag kind={s.w.solved[i] ? 'teal' : 'gray'}>
                {s.w.solved[i] ? (
                  <>
                    <Check size={13} />
                    已通过
                  </>
                ) : i >= 3 ? (
                  '所有输入'
                ) : (
                  '从 00 出发'
                )}
              </Tag>
              <small>最多 {g.budget} 个门</small>
            </div>
            <h2>
              {i + 1}. {g.name}
            </h2>
            <p>{g.details}</p>
            <div className="s-between wrap">
              <button className="s-link" onClick={() => s.load(design([]), '', { quest: i })}>
                用原生门搭建 <ArrowRight size={15} />
              </button>
              {s.w.solved[i] && (
                <button className="s-link" onClick={() => s.load(s.w.solved[i]!, '', { quest: i })}>
                  复看
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      <section className="s-card cnot-probe">
        <div className="s-stack">
          <div className="s-inline wrap">
            <Workflow size={19} />
            <h2>真值表都对，CNOT 就对了吗？</h2>
          </div>
          <p>
            下列两条线路都能把四种输入映射到正确的读数。交换 Q1 上的两个旋转后，控制分支会多出一个负号。
          </p>
          <Segments
            value={good}
            set={flip}
            label="构造门序"
            choices={[
              [0, 'Y2P → CZ → Y2M'],
              [1, 'Y2M → CZ → Y2P'],
            ]}
          />
          <div className="table-zone">
            <table className="s-table">
              <thead>
                <tr>
                  <th>输入</th>
                  <th>输出</th>
                  <th>概率正确</th>
                  <th>与目标的相位差</th>
                </tr>
              </thead>
              <tbody>
                {result.tests.map((t) => (
                  <tr key={t.word}>
                    <th>{t.word}</th>
                    <td>{labels[t.p.indexOf(Math.max(...t.p))]}</td>
                    <td>{t.probabilities ? '是' : '否'}</td>
                    <td>
                      <Num v={t.phase} d={0} />°
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Help alert={!result.correct}>
            过程重合度 <Num v={result.fidelity} d={4} />。{result.issue}
          </Help>
        </div>
        <div className="s-stack">
          <h3>用叠加输入拆穿相位错误</h3>
          <p>先在 Q0 加 Y2P，接当前三个门，最后两轨都测 X。试着来回切换两种构造。</p>
          <Bars target={ideal(probe)} />
          <button className="s-button" onClick={() => s.load(probe)}>
            打开双比特工坊试跑 <ArrowRight size={15} />
          </button>
          <small>
            上表的四个输入共用同一个整体相位。检查重合度时，先对复内积求和，再取模平方并除以 16。
          </small>
        </div>
      </section>
    </div>
  )
}

export function Challenges({ s, r }: { s: StudioState; r: RollState }) {
  const current = ['blind', 'gates', 'fill'].includes(s.route) ? s.route : 'compose'
  return (
    <div className="challenges">
      <Heading kicker="互动实验" title="推理挑战">
        <Segments
          label="挑战类型"
          value={current}
          set={(x) => s.go('quest', x)}
          choices={[
            [
              'compose',
              <>
                谱面闯关 {r.trail.wins.filter(Boolean).length}/{puzzles.length}
              </>,
            ],
            ['fill', '补全缺拍'],
            [
              'blind',
              <>
                测量黑箱 {s.w.wins.length}/{mysteries.length}
              </>,
            ],
            [
              'gates',
              <>
                原生门构造 {s.w.solved.filter(Boolean).length}/{goals.length}
              </>,
            ],
          ]}
        />
      </Heading>
      {current === 'fill' ? (
        <Gaps r={r} s={s} />
      ) : current === 'blind' ? (
        <Blind s={s} />
      ) : current === 'gates' ? (
        <Gates s={s} />
      ) : (
        <LevelSelect s={s} r={r} />
      )}
      <div className="work-footer">
        <span>全部挑战使用本地计算，不需要真机机时。</span>
        <button className="s-link" onClick={() => s.go(current === 'gates' ? 'studio' : 'play')}>
          <SlidersHorizontal size={14} />
          {current === 'gates' ? '双比特工坊' : '返回编排台'}
        </button>
      </div>
    </div>
  )
}
