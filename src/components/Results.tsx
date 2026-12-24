import { useState } from 'react'
import {
  ArrowRight,
  BookCheck,
  BookOpenText,
  Check,
  ChevronRight,
  Download,
  FileJson2,
  FileText,
  Flag,
  History,
  ListChecks,
  Printer,
  RotateCcw,
  ScanSearch,
} from 'lucide-react'
import { assess, modes, revisionNote, titles, type Mode } from '../domain/lesson.ts'
import { answersOf, complete, current, started, type Attempt, type Ledger } from '../domain/session.ts'
import { buildReport, markdown, reading } from '../domain/report.ts'
import { Chip, CountTable, Dialog, PanelHead, Tip } from './Common.tsx'
import { prepA, prepB, pair, control, hardwareStats, percent, version } from '../domain/physics.ts'

export function download(a: Attempt, format: 'md' | 'json') {
  const text = format === 'md' ? markdown(a) : JSON.stringify(buildReport(a), null, 2) + '\n'
  const blob = new Blob([text], {
    type: (format === 'md' ? 'text/markdown' : 'application/json') + ';charset=utf-8',
  })
  const url = URL.createObjectURL(blob),
    el = document.createElement('a')
  el.href = url
  el.download = 'Q-ITS-' + a.mode + (complete(a) ? '-report' : '-progress') + '.' + format
  document.body.append(el)
  el.click()
  el.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export function Exports({ a }: { a: Attempt }) {
  return (
    <div className="exports">
      <button className="secondary" onClick={() => download(a, 'md')}>
        <FileText size={17} />
        Markdown
      </button>
      <button className="secondary" onClick={() => download(a, 'json')}>
        <FileJson2 size={17} />
        JSON
      </button>
    </div>
  )
}
function Score({ a }: { a: Attempt }) {
  const results = assess(answersOf(a))
  const picks = reading(a)
    .find((e) => e.step === 'transfer')!
    .responses.map((x) => x.answer)
  const response = [
    picks[0],
    picks[1],
    picks[2] + '。Ψ⁺ 预期' + picks[3] + '，经典混合预期' + picks[4] + '。',
  ]
  return (
    <div className="assessment">
      {results.map((r, i) => (
        <div key={r.dimension} className="assessment-item">
          <div className="row">
            <h3>{r.dimension}</h3>
            <Chip kind={r.supported ? 'good' : 'rethink'}>
              {r.supported ? <Check size={14} /> : <ScanSearch size={14} />}
              {r.supported ? '证据充分' : '有待补充'}
            </Chip>
          </div>
          <div className="answered">
            <span>你的回答</span>
            {response[i]}
          </div>
          <p>{r.explanation}</p>
        </div>
      ))}
      <p className="small">按这道题的三项要求分别核对，只描述本次作答，不推断学习效果。</p>
    </div>
  )
}
function Observations() {
  const h = hardwareStats()
  return (
    <section className="report-data">
      <h3>回到原始读数</h3>
      <CountTable
        caption="两组仿真与天衍 176 实测记录"
        showRate
        series={[
          { name: '仿真 A', counts: prepA.counts },
          { name: '仿真 B', counts: prepB.counts },
          { name: '176 控制', counts: control.counts },
          { name: '176 关联', counts: pair.counts },
        ]}
      />
      <p className="small">
        天衍 176 关联实验的同值率为 {h.same}/128。按独立同分布采样估计，95% Wilson 区间为{' '}
        {h.interval.map((x) => percent(x)).join(' 至 ')}。交换位序不改变同值率，单凭这批读数无法定位故障。
      </p>
      <p className="small">
        归档版本 <code>{version}</code> · Z 基记录 · 未开启读出矫正
      </p>
    </section>
  )
}
function Timeline({ a, all = false }: { a: Attempt; all?: boolean }) {
  return (
    <div className="timeline">
      {reading(a).map((r, i) => (
        <details key={r.step} data-step={r.step} open={all || ['observe', 'verify'].includes(r.step)}>
          <summary>
            <span>{String(i + 1).padStart(2, '0')}</span>
            {r.title}
          </summary>
          <div>
            {r.responses.map((v, j) => (
              <div className="answer-pair" key={j}>
                <div>{v.question}</div>
                <b>{v.answer}</b>
              </div>
            ))}
            {r.details.map((detail) => (
              <p className="small" key={detail}>
                {detail}
              </p>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}
export function Summary({
  attempt: a,
  again,
  switchTo,
}: {
  attempt: Attempt
  again: () => void
  switchTo: (m: Mode) => void
}) {
  const [show, set] = useState(false)
  return (
    <div className="lab-grid report">
      <section className="panel">
        <PanelHead
          icon={Flag}
          aside={
            <Chip kind="good">
              <Check size={15} />
              {modes[a.mode]}已完成
            </Chip>
          }
        >
          迁移挑战解析
        </PanelHead>
        <Score a={a} />
        <Observations />
        <div className="actions">
          {a.mode === 'quick' && (
            <button className="primary" onClick={() => switchTo('full')}>
              进入完整探究
              <ArrowRight size={17} />
            </button>
          )}
          <button className="secondary" onClick={again}>
            <RotateCcw size={16} />
            再做一次
          </button>
        </div>
        <div className="lesson-next-bridge" role="navigation" aria-label="下一步前往真实实验室">
          <div className="lesson-bridge-label">下一步 · 进入真实交互实验室</div>
          <p>已经看懂测量基与相位？去亲手搭建第一条量子线路，或翻阅天衍 176 真机实测笔记。</p>
          <div className="lesson-bridge-links">
            <a href="/#play" className="lesson-bridge-primary">
              去量子编排台动手试手 <ArrowRight size={15} aria-hidden="true" />
            </a>
            <a href="/#quest" className="lesson-bridge-secondary">
              挑战第 1 关：点亮左灯
            </a>
            <a href="/#research/fringe" className="lesson-bridge-secondary">
              阅读天衍 176 真机研究
            </a>
          </div>
        </div>
      </section>
      <section className="panel">
        <PanelHead
          icon={BookCheck}
          aside={
            <button className="text-link" onClick={() => window.print()}>
              <Printer size={16} />
              打印
            </button>
          }
        >
          你的实验记录
        </PanelHead>
        <p className="panel-intro">{revisionNote(answersOf(a))}</p>
        <button className="details-btn" onClick={() => set(!show)}>
          <BookOpenText size={16} />
          {show ? '恢复摘要' : '展开全部作答'}
        </button>
        <Timeline a={a} all={show} />
        <hr />
        <h3 className="export-heading">
          <Download size={17} />
          导出匿名报告
        </h3>
        <p className="small">Markdown 便于阅读，JSON 保留原始计数、测量角度和复算依据。</p>
        <Exports a={a} />
      </section>
    </div>
  )
}
export function Notebook({
  ledger: s,
  switchTo,
  back,
  restart,
}: {
  ledger: Ledger
  switchTo: (m: Mode) => void
  back: () => void
  restart: () => void
}) {
  const [past, set] = useState<Attempt>()
  return (
    <div className="secondary-page">
      <div className="page-title">
        <div>
          <h1>实验记录</h1>
          <p>两条路径分别保存。记录只留在当前浏览器，可以随时导出。</p>
        </div>
        <button className="secondary" onClick={back}>
          回到实验台
          <ArrowRight size={16} />
        </button>
      </div>
      <div className="duo">
        {Object.values(s.tracks).map((a) => (
          <section className="panel saved" key={a.mode}>
            <PanelHead icon={ListChecks} aside={s.active === a.mode ? <Chip>当前路径</Chip> : null}>
              {modes[a.mode]}
            </PanelHead>
            <h3>
              {!started(a) ? '尚未开始' : complete(a) ? '已完成' : '进行至「' + titles[current(a)] + '」'}
            </h3>
            <p className="small">
              {a.mode === 'quick'
                ? '认识测量基、比较真机记录，完成独立迁移。'
                : '增加测量方案设计、逐项预测和真机对照设计。'}
            </p>
            <div className="actions">
              <button className="primary" onClick={() => switchTo(a.mode)}>
                {complete(a) ? '查看报告' : started(a) ? '继续实验' : '开始实验'}
                <ArrowRight size={16} />
              </button>
              {started(a) && (
                <button className="secondary" onClick={() => set(a)}>
                  查看与导出
                </button>
              )}
              {s.active === a.mode && started(a) && (
                <button className="text-link muted" onClick={restart}>
                  <RotateCcw size={15} />
                  重新开始
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
      <section className="panel history">
        <PanelHead icon={History}>过往尝试</PanelHead>
        {!s.past.length ? (
          <p>重新开始后，原记录会出现在这里。最多保留最近 12 份。</p>
        ) : (
          s.past.map((a, i) => (
            <button className="history-item" key={i} onClick={() => set(a)}>
              <span>#{s.past.length - i}</span>
              <strong>{modes[a.mode]}</strong>
              <span>{complete(a) ? '已完成' : '至' + titles[current(a)]}</span>
              <ChevronRight size={18} />
            </button>
          ))
        )}
      </section>
      <Tip>
        浏览器隐私模式、清理站点数据或切换预览地址可能使本地记录不可见。匿名文件包含作答内容与课程数据，不包含身份或密钥。
      </Tip>
      {past && (
        <Dialog title={modes[past.mode] + ' · 实验记录'} onClose={() => set(undefined)}>
          {!past.entries.length ? (
            <p>还没有正式提交的作答，JSON 保留当前草稿。</p>
          ) : (
            <Timeline a={past} all />
          )}
          {complete(past) && <Score a={past} />}
          <Exports a={past} />
        </Dialog>
      )}
    </div>
  )
}
