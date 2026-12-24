import { useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  FlaskConical,
  Music2,
  RefreshCcw,
  ScanSearch,
} from 'lucide-react'
import {
  controlsFor,
  decision,
  decisionReport,
  evenRule,
  matched,
  phaseStudy,
  referenceRule,
  theory,
  type Selection,
} from '../../lab/phaseEvidence.ts'
import { phaseAxes, type StudyAxis } from '../../composer/phaseStudy.ts'
import { asLogical, runReport } from '../../composer/records.ts'
import { shapeOf } from '../../composer/distribution.ts'
import { axisName, word } from '../../composer/score.ts'
import { pct } from '../../lab/engine.ts'
import { platforms } from '../../lab/runs.ts'
import { Code, Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import { Form, useChoice, useIndex, type View } from './shared.tsx'
import '../../assets/decision.css'

const paths = (n: number) => phaseStudy[n].path.map((q) => 'Q' + q).join(' → ')
const time = (s: string) => s.slice(0, 19).replace('T', ' ') + ' UTC'
const interval = (x: number[]) => x.map((v) => pct(v, 1)).join(' 至 ')
const turn = (letter: string) => (letter === 'A' ? 'B' : 'A')
const cards = ['全振幅', '真机首轮', '真机复测']
const file = (name: string, data: unknown) =>
  download('qits-' + name + '.json', JSON.stringify(data, null, 2), 'application/json')
type Row = (typeof phaseStudy)[number]['records'][number]
type Detail = { index: number; row: Row }

function Result({ index, axis, rule }: { index: number; axis: StudyAxis; rule: string }) {
  const { obs, intervalA, intervalB } = decision(index, axis, rule)!
  const { hitA, hitB, shots } = obs
  const cells = [
    [hitA, shots - hitA],
    [shots - hitB, hitB],
  ]
  return (
    <section className="decision-stats">
      <div className="s-between wrap">
        <h3>实际判对</h3>
        <Tag>{cards[index]}</Tag>
      </div>
      <div className="decision-number" aria-live="polite">
        <b>{pct(obs.accuracy, 2)}</b>
        <span>
          {obs.correct} / {obs.total}
        </span>
      </div>
      <table aria-label="真实制备与判定结果">
        <thead>
          <tr>
            <th>制备</th>
            <th>判为 A</th>
            <th>判为 B</th>
          </tr>
        </thead>
        <tbody>
          {cells.map((row, i) => (
            <tr key={i}>
              <th>{i ? 'B' : 'A'}</th>
              {row.map((v, j) => (
                <td key={j} className={i === j ? 'hit' : ''}>
                  {i === j && <Check size={13} />}
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div>
        <small>
          A 的判对率 {pct(hitA / shots)}　B 的判对率 {pct(hitB / shots)}
        </small>
      </div>
      <details className="receipt-detail">
        <summary>两类判对率的 95% 区间</summary>
        <p>
          A　{interval(intervalA)}
          <br />
          B　{interval(intervalB)}
        </p>
        <small>
          Wilson
          区间分别按各类独立重复采样计算。规则看过计数后再改，区间仅供描述。没有估计系统误差或批间漂移。
        </small>
      </details>
    </section>
  )
}

function Evidence({ show }: { show: (value: Detail) => void }) {
  const controls = controlsFor(2)
  return (
    <div className="s-card r-card phase-follow">
      <div className="s-between wrap">
        <h2>
          <FlaskConical size={17} /> 是哪一步开始偏离？
        </h2>
        <Tag kind="amber">首轮之后追加</Tag>
      </div>
      <p>
        把相位实验换成理想读数确定的线路。在同一条物理路径上，用两种门序分别制备 001 和 110。每条测 512
        次，点下方数字查看实际的 8 格计数。
      </p>
      <div className="decision-controls">
        {['001', '110'].map((w) => (
          <div key={w}>
            <h3>目标 {w}</h3>
            {controls
              .filter((v) => v.word === w)
              .sort((a, b) => Number(a.linked) - Number(b.linked))
              .map((v) => (
                <button
                  key={v.branch}
                  onClick={() =>
                    show({ index: 2, row: phaseStudy[2].records.find((r) => r.branch === v.branch)! })
                  }
                >
                  <span className="sr-only">{w} </span>
                  <span>{v.linked ? '带两次 CX' : '直接制备'}</span>
                  <span className="d-bar">
                    <i style={{ width: pct(v.rate!, 2) }} />
                  </span>
                  <b>{v.correct} / 512</b>
                  <span className="sr-only">，查看原始计数</span>
                  <ChevronRight size={14} />
                </button>
              ))}
          </div>
        ))}
      </div>
      <Help>
        直接制备 001 时，命中 {controls[0].correct}
        /512，说明偏差在没有双比特门时就能出现。直接制备时，逻辑上空闲的轨道仍有成对抵消的脉冲。两种门序的深度与单轨操作也不同，差值无法归到某一个
        CZ。
      </Help>
      <Form title="查看两条没有返回计数的路径" info="保留全部 16 条失败记录">
        <p>
          首轮和原路径复测使用 Q13 → Q20 → Q26。另一组使用 Q8 → Q14 → Q21，全部失败。之后追加 Q56 → Q62 →
          Q57，平台仍显示运行失败。未公布具体原因，未将失败计作 0 次命中。
        </p>
        {phaseStudy.slice(3).map((b) => (
          <div key={b.index} className="decision-fail">
            <b>{paths(b.index)}</b>
            <small>
              提交于 {time(b.submitted)} · 8 条 · 计划每条 {b.shots} 次
            </small>
            <div className="s-inline wrap">
              {b.records.map((row) => (
                <button
                  className="s-link"
                  key={row.branch + row.axis}
                  onClick={() => show({ index: b.index, row })}
                >
                  {nameOf(row)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </Form>
    </div>
  )
}

function nameOf(t: Row) {
  if (t.branch === 'A' || t.branch === 'B') return t.branch + ' · ' + t.axis
  return (t.branch.startsWith('linked') ? '联动' : '直接') + ' ' + t.branch.slice(-3)
}

function Inspect({ item, ctx, close }: { item: Detail; ctx: View; close: () => void }) {
  const { index, row } = item
  const { s, roll } = ctx
  const { record, score } = row
  const b = phaseStudy[index]
  const filename = 'phase-' + (index + 1) + '-' + b.backend + '-' + row.branch + '-' + row.axis
  function load() {
    close()
    roll.loadFree(score, shapeOf(score))
    if (!roll.mission) s.notify('已载入逻辑线路与目标。可撤销或从作品架恢复原稿。')
  }
  return (
    <Dialog title={nameOf(row) + ' · 线路和计数'} onClose={close}>
      <div className="s-stack">
        <div className="s-inline wrap">
          <Tag>{platforms[b.backend]}</Tag>
          <Tag kind={record ? 'teal' : 'amber'}>{record ? '已完成' : '运行失败'}</Tag>
          <Tag>{axisName(score)}</Tag>
        </div>
        <p>
          逻辑 Q0 → Q1 → Q2 对应 {paths(index)}。关闭读出校正。
          <br />
          提交于 {time(b.submitted)}
          {b.received && (
            <>
              <br />
              回读于 {time(b.received)}
            </>
          )}
        </p>
        {record ? (
          <div>
            <h3>逻辑位序 · Q2 Q1 Q0</h3>
            <div className="raw-bins">
              {asLogical(record).map((v, i) => (
                <span key={i}>
                  <b>{word(i, 3)}</b>
                  {v}
                </span>
              ))}
            </div>
            <small>共 {b.shots} 次。下载后可导入实验簿与另一次运行比较。</small>
          </div>
        ) : (
          <Help alert>本次计划采样 {b.shots} 次，平台没有返回可用结果。下面保留原指令。</Help>
        )}
        <Code text={row.qcis} file={filename + '.qcis'} />
        {roll.mission && <Help>本关会暂停并保留进度。这份谱面在自由编排中打开，可撤销。</Help>}
        <div className="s-between wrap">
          {record && (
            <button className="s-button" onClick={() => file('reading-' + filename, runReport(record))}>
              <Download size={15} />
              下载记录 JSON
            </button>
          )}
          <button className="s-primary" onClick={load}>
            <Music2 size={16} />
            载入编排台
          </button>
        </div>
      </div>
    </Dialog>
  )
}

export function Decision({ ctx }: { ctx: View }) {
  const [axis, pick] = useChoice<StudyAxis>('axis', 'YXX', phaseAxes)
  const rows = useRef<HTMLDivElement>(null)
  const [index, select] = useIndex('batch', 3, 1)
  const [settings, write] = useState<Record<StudyAxis, string>>(() => {
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '')
    const value = (x: StudyAxis) => {
      const v = q.get('rule' + x)
      return v && /^[AB]{8}$/.test(v) ? v : referenceRule(x)
    }
    return { ZZZ: value('ZZZ'), YXX: value('YXX') }
  })
  const rule = settings[axis],
    ref = referenceRule(axis)
  const change = (next: string) => {
    const [path, raw] = location.hash.split('?'),
      q = new URLSearchParams(raw)
    if (next === ref) q.delete('rule' + axis)
    else q.set('rule' + axis, next)
    history.replaceState(null, '', path + (q.size ? '?' + q.toString() : ''))
    write({ ...settings, [axis]: next })
  }
  const { exp, original, expected } = theory(axis, rule)
  const [detail, show] = useState<Detail>()
  const { a, b } = decision(index, axis, rule)!
  const group = phaseStudy[index]
  const base = matched(index, axis)!
  const switchAt = (i: number) => change(rule.slice(0, i) + turn(rule[i]) + rule.slice(i + 1))
  const view = (branch: Selection) =>
    show({ index, row: group.records.find((t) => t.axis === axis && t.branch === branch)! })
  return (
    <div className="decision s-stack">
      <section className="s-card r-card decision-pad">
        <div className="s-between wrap">
          <div className="s-inline wrap">
            <h2>用一次读数分出 A 和 B</h2>
            <Tag kind={original ? 'teal' : 'amber'}>{original ? '预先确定的规则' : '探索性规则'}</Tag>
          </div>
          <Segments
            label="选择判别读出"
            value={axis}
            set={pick}
            choices={phaseAxes.map((t) => [t, t] as const)}
          />
        </div>
        <div className="decision-intro">
          <div>
            <b>A</b>
            <span>001 占 70%　110 占 30%</span>
            <strong>+90°</strong>
          </div>
          <div>
            <b>B</b>
            <span>001 占 70%　110 占 30%</span>
            <strong>−90°</strong>
          </div>
        </div>
        <p>
          两份谱面的 Z 概率相同，110 相对 001 的相位相反。假设 A 和 B
          出现的机会各占一半。每批为两种制备安排相同的采样次数。
          {axis === 'YXX'
            ? '现在 Q2 测 Y，Q1、Q0 测 X。预设规则把偶数个 1 判为 A，奇数个 1 判为 B。'
            : '三条轨道都测 Z，理想概率无法区分两种制备。预设规则在平局时统一判 A。'}
        </p>
        <div className="s-between wrap">
          <Segments
            label="回放采集批次"
            value={index}
            set={select}
            choices={cards.map((label, i) => [i, label] as const)}
          />
          <button
            className="s-link"
            onClick={() => ctx.roll.chooseContrast({ a: base.a.score, b: base.b.score, origin: 'study' })}
          >
            <ScanSearch size={16} />
            试验全部 27 组读出
          </button>
        </div>
        <div className="decision-work" ref={rows}>
          <div className="decision-desk">
            <div className="s-between wrap">
              <b>点 A / B 改变判断</b>
              <button
                className="s-link"
                aria-disabled={original}
                onClick={() => {
                  if (!original) change(ref)
                }}
              >
                <RefreshCcw size={13} />
                恢复预设
              </button>
            </div>
            <table aria-label="每种读数的判断规则">
              <thead>
                <tr>
                  <th>读数</th>
                  <th>理想 A</th>
                  <th>理想 B</th>
                  <th>实测 A</th>
                  <th>实测 B</th>
                  <th>判为</th>
                </tr>
              </thead>
              <tbody>
                {exp.rules.map(({ word, pa, pb, guess }, i) => (
                  <tr key={word}>
                    <th>{word}</th>
                    <td>{pct(pa, 1)}</td>
                    <td>{pct(pb, 1)}</td>
                    <td>{a[i]}</td>
                    <td>{b[i]}</td>
                    <td>
                      <button
                        className={'decision-switch letter-' + guess}
                        onClick={() => switchAt(i)}
                        aria-label={'读到 ' + word + ' 判为 ' + guess + '，切换为 ' + turn(guess)}
                      >
                        {guess}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="s-inline wrap">
              <button className="s-link" onClick={() => change('AAAAAAAA')}>
                全判 A
              </button>
              <button className="s-link" onClick={() => change(evenRule)}>
                按奇偶判
              </button>
              <button className="s-link" onClick={() => change(rule.split('').map(turn).join(''))}>
                互换 A 和 B
              </button>
            </div>
          </div>
          <div className="decision-right">
            <div className="decision-ideal">
              <b>理想判对率</b>
              <strong>{pct(expected, 2)}</strong>
              <small>按相同规则预测 · {axis}</small>
            </div>
            <Result axis={axis} index={index} rule={rule} />
          </div>
        </div>
        <div className="s-between wrap">
          <div>
            <b>{paths(index)}</b>
            <small>
              {time(group.submitted)} 提交 · 每条 {group.shots} 次 · 无读出校正
            </small>
          </div>
          <div className="s-inline wrap">
            {(['A', 'B'] as const).map((x) => (
              <button key={x} className="s-button" onClick={() => view(x)}>
                看 {x} 的线路 <ArrowRight size={15} />
              </button>
            ))}
          </div>
        </div>
        {!original && (
          <Help alert>
            当前规则用于 {axis}{' '}
            的三批已有计数。链接保留批次和规则。若根据这些样本调整规则，判对率只能描述这批数据，预测表现还需要独立样本。
          </Help>
        )}
      </section>
      <section className="s-card r-card">
        <div className="s-between wrap">
          <h2>同一规则，换个后端</h2>
          <button
            className="s-button"
            onClick={() => file('decision-' + axis, decisionReport(axis, rule))}
          >
            <Download size={16} />
            导出判别 JSON
          </button>
        </div>
        <p>
          每组都按当前 {axis} 规则打分。真机首轮与原路径复测分批展示。点击一行，查看上方的计数和判断。
        </p>
        <div className="decision-compare">
          {cards.map((name, i) => {
            const { obs } = decision(i, axis, rule)!
            return (
              <button key={i} onClick={() => select(i)} aria-pressed={index === i}>
                <span>{name}</span>
                <span className="d-bar">
                  <i style={{ width: pct(obs.accuracy, 3) }} />
                  <em title={'理想 ' + pct(expected, 2)} style={{ left: pct(expected, 3) }} />
                </span>
                <span>
                  {obs.correct} / {obs.total}
                </span>
                <b>{pct(obs.accuracy, 2)}</b>
              </button>
            )
          })}
        </div>
        <div className="s-between wrap">
          <button
            className="s-link"
            onClick={() => {
              rows.current
                ?.querySelector<HTMLButtonElement>('.decision-switch')
                ?.focus({ preventScroll: true })
              rows.current?.scrollIntoView({ block: 'start' })
            }}
          >
            查看{cards[index]}计数 <ArrowRight size={14} />
          </button>
        </div>
        <small>深色短线标记相同规则的理想值。实测样本来自平台，与现场重复运行的结果可能不同。</small>
        <Form title="为什么 YXX 有用？" info="理想概率和判别规则">
          <p>
            测 Z 只能看到两种读数的权重。换到 YXX
            读出时，两条振幅在每种读数上相加或相减。两种制备的理想概率分别是 (1 + √0.84) / 8 和 (1 −
            √0.84) / 8，按位串中 1 的奇偶交换。将四个较大概率相加，理想判对率为{' '}
            {((100 * (1 + Math.sqrt(0.84))) / 2).toFixed(4)}%。在 27 种逐轨读出中，XXY、XYX、YXX 和 YYY
            同样达到这一理想上限。本实验预先选取 YXX。
          </p>
          <p>
            每种读数预先选择理想概率更大的制备，平局判 A。ZZZ 下全部打平。因为两类数量固定相等，全判 A
            恰好得到 50%，这不说明设备没有噪声。不能根据直方图差异事后改规则来估计新数据上的表现。
          </p>
        </Form>
      </section>
      <Evidence show={show} />
      {detail && <Inspect item={detail} ctx={ctx} close={() => show(undefined)} />}
    </div>
  )
}
