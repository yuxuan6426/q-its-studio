import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  ChevronDown,
  Dices,
  Download,
  Focus,
  Play,
  ScanSearch,
} from 'lucide-react'
import { pct, randomSeed, shotsList } from '../../lab/engine.ts'
import {
  asKey,
  axisName,
  beat,
  endOf,
  maxEvents,
  maxSteps,
  score,
  validScore,
  type Score,
} from '../../composer/score.ts'
import {
  comparisonReport,
  flipChoice,
  inspectBasis,
  rankReadouts,
  tryBasis,
  type Experiment,
  type PairTrial,
} from '../../composer/distinguish.ts'
import { signSchedule } from '../../composer/signExperiment.ts'
import { hiddenSign, probeInputs } from '../../composer/probes.ts'
import { InputPicker } from './InputPicker.tsx'
import { phasePlan } from '../../composer/phaseStudy.ts'
import { fidelity, state, sampleFrequencies } from '../../composer/wave.ts'
import type { CompareSource, RollState } from '../../composer/session.ts'
import { textScore } from '../../composer/text.ts'
import { Dialog, Help, Num, Tag, download } from '../parts.tsx'

type Study = { a: Score; b: Score; name: string; detail: string; signCase?: number; find?: boolean }
type Props = { r: RollState; source: CompareSource; close: () => void }
const bell = score(2, [beat('H', 0, 0), beat('CX', 0, 1, 1)])
const plus = score(1, [beat('H', 0, 0)])
const clockwise = score(1, [beat('H', 0, 0), beat('S', 0, 1)])
const cases: Study[] = [
  {
    name: '两轨 · 符号相反的 Bell 态',
    a: bell,
    b: flipChoice(bell)!.b,
    detail: 'A 为正相 Bell 态，B 给 11 分量加一个负号。试试把两轨一起从 Z 换到 X。',
  },
  {
    name: '单轨 · 四分之一圈相位差',
    a: plus,
    b: clockwise,
    detail: 'A 是 H，B 在 H 后加 S。两态有重叠，即使选择最好的测量，也可能猜错。',
  },
  {
    ...hiddenSign,
    name: '两轨 · 真值表相同的两种翻转',
    detail:
      'A 是受控翻转，B 把目标轨两次旋转的方向对换。所有 0、1 输入都得到同一个真值表。试着加入 +，再找能分清两者的读出。',
  },
]
function choicesFor(source: CompareSource, r: RollState): Study[] {
  const choices: Study[] = [],
    { a, b, origin } = source
  if (validScore(a)) {
    if (b && validScore(b) && a.n === b.n && origin !== 'truth') {
      const same = axisName(a) === axisName(b)
      choices.push({
        a,
        b,
        find: origin === 'omit',
        name:
          origin === 'omit'
            ? '拆门试听 · 原稿与新稿'
            : origin === 'rotation'
              ? '调参复测 · 单轨 RY'
              : origin === 'sweep'
                ? '调参实验 · 两种解'
                : origin === 'assistant'
                  ? '原稿与助教草稿'
                  : origin === 'study'
                    ? '相位判别 · A 与 B'
                    : '实验簿中的 A 与 B',
        detail:
          (origin === 'omit'
            ? 'A 是原稿，B 暂停了所选的门。已优先选用能拉开差别且装得下的共同输入，再按这组输入选基。'
            : origin === 'rotation'
              ? 'A 旋转 120°，B 旋转 240°。'
              : origin === 'sweep'
                ? 'A 是推荐角度，B 是另一个解。'
                : origin === 'assistant'
                  ? 'A 是原稿，B 是新稿。'
                  : 'A、B 沿用两份记录的制备门。') +
          (same
            ? '两者采用相同的读出方向。'
            : '原读出分别为 ' +
              axisName(a) +
              ' 与 ' +
              axisName(b) +
              '。先将两者统一按 ' +
              axisName(a) +
              ' 读出。'),
      })
    }
    const flip = flipChoice(a)
    if (flip)
      choices.push({
        a,
        b: flip.b,
        name: (b ? 'A' : '当前谱面') + ' 与相位翻转版',
        detail:
          'B 只在 A 的 Q' + flip.wire + ' 末尾追加 Z。两版全测 Z 时概率一样，换一组方向能看出差别吗？',
      })
    for (const v of r.versions) {
      const b = v.score
      if (b.n === a.n && validScore(b) && asKey(a) !== asKey(b))
        choices.push({
          a,
          b,
          name: '对照作品 · ' + v.name,
          detail:
            'A 是' +
            (source.b ? '第一份谱面' : '当前谱面') +
            '，B 是作品架的「' +
            v.name +
            '」。先统一按 ' +
            axisName(a) +
            ' 读出。',
        })
    }
  }
  if (origin === 'truth') return [{ ...cases[2], signCase: source.signCase }, ...cases.slice(0, 2)]
  return [...choices, ...cases]
}
function Game({ exp }: { exp: Experiment }) {
  type Draw = { side: string; index: number; answer?: string }
  const [d, save] = useState<Draw>()
  const dice = useRef<HTMLButtonElement>(null)
  function draw() {
    const side = randomSeed() & 1 ? 'A' : 'B'
    const p = exp.rules.map((x) => (side === 'A' ? x.pa : x.pb))
    save({ side, index: sampleFrequencies(p, 1, randomSeed()).indexOf(1) })
  }
  const v = d && exp.rules[d.index]
  return (
    <div className="basis-draw">
      <div className="s-between wrap">
        <b>只看一个读数</b>
        <button className="s-link" ref={dice} onClick={draw}>
          <Dices size={16} />
          {d ? '再抽一次' : '抽一次'}
        </button>
      </div>
      {d && v ? (
        <div className="basis-guess">
          <span className="basis-word">{v.word}</span>
          {!d.answer ? (
            <div className="s-inline">
              {['A', 'B'].map((side) => (
                <button
                  key={side}
                  className="s-button"
                  onClick={() => {
                    save({ ...d, answer: side })
                    dice.current?.focus()
                  }}
                >
                  猜 {side}
                </button>
              ))}
            </div>
          ) : (
            <span role="status">
              {d.side === d.answer ? '猜对了' : '这次没猜中'}，来自 {d.side}。
              {v.even ? '对这一读数，两版机会相同。' : '看到它时，更可能来自 ' + v.guess + '。'}
            </span>
          )}
        </div>
      ) : (
        <small>等概率随机选 A 或 B，理想测量一次。你能猜出来自哪份谱面吗？</small>
      )}
    </div>
  )
}
const success = (x: number) =>
  x > 0.5 && x < 0.50005 ? '> 50.00%' : x > 0.99995 && x < 1 ? '< 100%' : pct(x, 2)
function shownProb(p: number, v: Experiment['rules'][number]) {
  if (v.even || pct(v.pa, 2) !== pct(v.pb, 2)) return pct(p, 2)
  for (let digits = 3; digits <= 7; digits++)
    if (pct(v.pa, digits) !== pct(v.pb, digits)) return pct(p, digits)
  return (100 * p).toPrecision(13) + '%'
}
function DecisionChart({
  exp,
  all,
  change,
}: {
  exp: Experiment
  all: boolean
  change: (v: boolean) => void
}) {
  const useful = exp.rules.filter((v) => v.pa + v.pb > 1e-13)
  const rows = all
    ? exp.rules
    : [...useful]
        .sort(
          (a, b) =>
            Math.round(Math.abs(b.delta) * 1e12) - Math.round(Math.abs(a.delta) * 1e12) ||
            b.pa + b.pb - a.pa - a.pb,
        )
        .slice(0, 8)
        .sort((a, b) => a.index - b.index)
  const scale = Math.max(...exp.rules.flatMap((v) => [v.pa, v.pb]))
  return (
    <div className="basis-rows">
      <div className="s-between wrap">
        <b>每种读数来自哪一边</b>
        {exp.rules.length > rows.length || all ? (
          <button className="s-link" onClick={() => change(!all)}>
            {all ? '收起' : '所有 ' + exp.rules.length + ' 项'}
            <ChevronDown size={14} />
          </button>
        ) : null}
      </div>
      <div className="basis-table" role="region" aria-label="两条线路的理想读出规则" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>读数</th>
              <th>A 概率</th>
              <th>B 概率</th>
              <th>判断</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.word}>
                <th>{v.word}</th>
                {[v.pa, v.pb].map((p, i) => (
                  <td key={i}>
                    <span style={{ '--fraction': pct(p / scale, 6) } as CSSProperties}>
                      {shownProb(p, v)}
                    </span>
                  </td>
                ))}
                <td>
                  {v.pa + v.pb < 1e-13 ? (
                    '—'
                  ) : v.even ? (
                    '平局'
                  ) : (
                    <b className={'guess-' + v.guess}>{v.guess}</b>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        {!all && useful.length > 8 ? '先看差异最大的八项。' : ''}
        色条按最高概率缩放。按未舍入的概率判断，平局固定猜 A。
      </small>
    </div>
  )
}
function Work({ study, r, leave }: { study: Study; r: RollState; leave?: () => void }) {
  const scan = useMemo(() => probeInputs(study.a, study.b), [study])
  const initial = study.signCase === undefined ? undefined : signSchedule[study.signCase]
  const [pattern, prepare] = useState<string>(
    initial?.[0] ??
      (study.find && scan.zero.distance < 1e-8 && scan.available.distance >= 1e-8
        ? scan.available.pattern
        : scan.zero.pattern),
  )
  const view = useMemo(() => scan.inspect(pattern), [scan, pattern])
  const a = view.prepared[0]!,
    b = view.prepared[1]!,
    n = a.n
  const plan = useMemo(() => rankReadouts(a, b), [a, b])
  const [basis, setBasis] = useState<string>(
    initial?.[1] ?? (study.find ? plan.options[0].basis : axisName(a)),
  )
  const caseIndex = signSchedule.findIndex(([text, axes]) => text === pattern && axes === basis)
  const aligns = useMemo(
    () =>
      n === 3 &&
      fidelity(state(a, false), state(phasePlan.a, false)) > 1 - 1e-11 &&
      fidelity(state(b, false), state(phasePlan.b, false)) > 1 - 1e-11,
    [a, b, n],
  )
  const exp = useMemo(() => inspectBasis(plan, basis), [plan, basis])
  const best = plan.options[0]
  const [all, expand] = useState(false)
  const [shots, count] = useState(r.data.shots)
  const [trial, sample] = useState<PairTrial>(),
    [error, warn] = useState('')
  const test = trial?.exp === exp && shots === trial.a.shots ? trial : undefined
  const summary = test?.judgement
  const result = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (summary) result.current?.scrollIntoView({ block: 'nearest' })
  }, [summary])
  const recall = plan.options.findIndex((t) => t.basis === basis)
  const active = exp.tv >= best.tv - 1e-12
  const select = (v: string) => {
    if (v === basis) return
    setBasis(v)
    sample(undefined)
    warn('')
  }
  const change = (text: string, find = false) => {
    if (find) select(scan.inspect(text).prediction.options[0].basis)
    if (text === pattern) return
    prepare(text)
    sample(undefined)
    warn('')
  }
  const run = () => {
    try {
      sample(tryBasis(exp, shots))
      warn('')
    } catch {
      warn('本地采样未完成。仍可导出读出方向和理想分布。')
    }
  }
  const save = () => {
    if (test && !r.journalPair(test.a, test.b)) warn('浏览器暂时无法保存。请先导出对照文件。')
  }
  const report = () =>
    download(
      'qits-discrimination.json',
      JSON.stringify(comparisonReport(plan, exp, test), null, 2),
      'application/json',
    )
  return (
    <div className="basis-work">
      <div className="basis-info">{study.detail}</div>
      <InputPicker
        scan={scan}
        view={view}
        change={change}
        example={study.a === hiddenSign.a || (!!study.find && pattern !== scan.zero.pattern)}
      />
      {study.a === hiddenSign.a && leave && (
        <div>
          <a
            href={'#research/truth?case=' + (caseIndex < 0 ? 5 : caseIndex)}
            className="s-link"
            onClick={leave}
          >
            {caseIndex < 0
              ? '这一组合未实测，查看 0+ / XX 对照'
              : '查看 ' + pattern + ' / ' + basis + ' 的真机对照'}{' '}
            <ArrowRight size={14} />
          </a>
        </div>
      )}
      <div className="basis-body">
        <div className="basis-controls">
          <div className="s-between wrap">
            <b>试一组共同读出</b>
            <div className="s-inline">
              {['X', 'Y', 'Z'].map((axis) => (
                <button className="s-link" key={axis} onClick={() => select(axis.repeat(n))}>
                  全 {axis}
                </button>
              ))}
            </div>
          </div>
          <div className="basis-picker">
            {a.axes.map((_, q) => (
              <div key={q} role="group" aria-label={'选择 Q' + q + ' 的读出'}>
                <span>Q{q}</span>
                {['X', 'Y', 'Z'].map((ax) => (
                  <button
                    key={ax}
                    aria-pressed={basis[n - q - 1] === ax}
                    onClick={() => select(basis.slice(0, n - q - 1) + ax + basis.slice(n - q))}
                  >
                    {ax}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="basis-summary">
            <div className="s-between">
              <span>单次判对率 · 理想</span>
              <b>{basis}</b>
            </div>
            <div className="basis-rate">
              <strong>{success(exp.accuracy)}</strong>
              <span>盲猜 50%</span>
            </div>
            <div className="basis-gauge" aria-hidden="true">
              <i style={{ width: pct(exp.tv, 5) }} />
              <b style={{ left: pct(2 * plan.bound - 1, 5) }} />
            </div>
            <div className="s-between wrap">
              <span>
                总变差距离 {exp.tv > 0 && exp.tv < 0.0005 ? '< 0.001' : <Num v={exp.tv} d={3} />}{' '}
              </span>
              <span>理论上限 {success(plan.bound)}</span>
            </div>
          </div>
          <button className="s-button basis-best" onClick={() => select(best.basis)}>
            <Focus size={16} />
            {active ? '已达逐轨最优' : '自动选基'} · {plan.options.length} 组比较
          </button>
          <Game key={pattern + basis} exp={exp} />
        </div>
        <DecisionChart exp={exp} all={all} change={expand} />
      </div>
      <div className="basis-batch">
        <div className="s-between wrap">
          <label className="s-inline">
            每份谱面
            <select
              aria-label="每份谱面采样次数"
              value={shots}
              onChange={(e) => {
                count(+e.target.value)
                sample(undefined)
              }}
            >
              {shotsList.map((v) => (
                <option key={v} value={v}>
                  {v} 次
                </option>
              ))}
            </select>
          </label>
          <button className="s-primary" onClick={run}>
            <Play size={14} fill="currentColor" />
            {test ? '重新采样' : '本地跑一组对照'}
          </button>
          {test && (
            <button className="s-button" disabled={r.blocked} onClick={save}>
              <BookOpenCheck size={15} />
              存入实验簿
              <ArrowRight size={14} />
            </button>
          )}
          <button className="s-link" onClick={report}>
            <Download size={15} />
            导出 JSON
          </button>
        </div>
        {summary ? (
          <div ref={result} className="s-between wrap" role="status">
            <b>
              判对 {summary.correct} / {summary.total} · {pct(summary.accuracy, 2)}
            </b>
            <span>
              A 判对 {summary.hitA} 次，B 判对 {summary.hitB} 次，含平局 {summary.ties} 次。
            </span>
          </div>
        ) : (
          <small>只做本地模拟。先固定判断规则，再分别采样，两份使用独立种子。原作品保持不变。</small>
        )}
        {test && r.data.rows.length > 38 && (
          <small>存入两条对照后只保留最近 40 条编排记录。可先导出。</small>
        )}
      </div>
      {error && <Help alert>{error}</Help>}
      <details className="basis-method">
        <summary>读出排名、实验谱面和判对率的计算方法</summary>
        <div className="s-stack compact">
          <p>
            两份谱面都从全零态开始，若选择了其他输入，制备该输入的门已加在开头。随机选 A 或
            B，各占一半。拿到一次读数时，选择更容易给出这个读数的版本。最佳判对率为 (1 + TV) / 2，TV
            是两份理想概率差的绝对值之和的一半。
          </p>
          <p>
            穷举每条轨分别测 X、Y 或 Z 的 {plan.options.length} 种组合。差异相同时，优先少改 A
            的读出方向。当前 {basis} 在列表中排第 {recall + 1}。方向串最右是 Q0。
          </p>
          <div className="basis-options">
            {plan.options.slice(0, 8).map((opt) => (
              <button
                key={opt.basis}
                className="s-button"
                onClick={() => select(opt.basis)}
                aria-pressed={basis === opt.basis}
              >
                {opt.basis} · {success(0.5 + 0.5 * opt.tv)}
              </button>
            ))}
          </div>
          <p>
            允许对单份量子态做任意联合测量时，纯态判对率上限为 (1 + √(1 − F)) / 2。F
            为两份读出前理想态的保真度，这里是 <Num v={plan.overlap} d={7} />
            。上限用未舍入的态矢量计算，逐轨测量可能达不到。相同输入上的结果也不足以判断两条线路对所有输入都等价。
          </p>
          <div className="basis-scores">
            {[a, b].map((v, i) => (
              <div key={i}>
                <b>
                  {i ? 'B' : 'A'} · 原读出 {axisName(v)}
                </b>
                <pre tabIndex={0} role="region" aria-label={(i ? 'B' : 'A') + ' 实验谱面，可滚动'}>
                  {textScore(v)}
                </pre>
              </div>
            ))}
          </div>
        </div>
      </details>
      {study.a !== hiddenSign.a && leave && (
        <div>
          <a
            className="s-link"
            href={'#research/decision' + (aligns && basis === 'ZZZ' ? '?axis=ZZZ' : '')}
            onClick={leave}
          >
            三轨相位判别 · 查看仿真和真机读数 <ArrowRight size={14} />
          </a>
          <small>
            {aligns
              ? '两份制备态与归档目标一致。具体门序及物理位请查看原线路。'
              : '独立案例，比较 001 和 110 的 7 比 3 叠加，相位为正负 90°。'}
          </small>
        </div>
      )}
    </div>
  )
}
export function ChooseBasis({ r, source, close }: Props) {
  const [studies] = useState(() => choicesFor(source, r))
  const [index, set] = useState(0)
  return (
    <Dialog title="选基对照" wide onClose={close}>
      <div className="basis-lab">
        <div className="s-between wrap">
          <div className="s-inline wrap">
            <ScanSearch size={18} />
            <h3>只测一次，能分出 A 和 B 吗？</h3>
            <Tag kind="gray">理论推演</Tag>
          </div>
          <select aria-label="选择对照谱面" value={index} onChange={(e) => set(+e.target.value)}>
            {studies.map((t, i) => (
              <option key={i} value={i}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        {source.origin === 'score' && studies.length === cases.length && (
          <small>
            {source.a.notes.length >= maxEvents || endOf(source.a) >= maxSteps
              ? '原稿已占满 64 门或最后一拍，无法在末尾追加 Z。'
              : '原稿中只有一个占据的计算基态，末尾加 Z 不会改变读数。'}
            先从下方示例开始。
          </small>
        )}
        <Work
          study={studies[index]}
          key={index}
          r={r}
          leave={
            source.origin !== 'study' && source.origin !== 'truth' && source.origin !== 'omit'
              ? close
              : undefined
          }
        />
      </div>
    </Dialog>
  )
}
