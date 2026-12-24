import { useState } from 'react'
import {
  ArrowRight,
  Atom,
  BookOpenText,
  ChevronRight,
  ClipboardList,
  Compass,
  Cpu,
  Database,
  FileJson2,
  Layers,
  LockKeyhole,
  Radio,
  Rotate3d,
} from 'lucide-react'
import { answersOf, type Attempt } from '../domain/session.ts'
import { runs, backends, sources, percent, matchRate, type Run } from '../domain/physics.ts'
import { Chip, Dialog, PanelHead, Tip } from './Common.tsx'
import { MathText, PhaseMath, PrepCards, RunDetail } from './Science.tsx'

export function Help({ transfer = false }: { transfer?: boolean }) {
  return (
    <div className="prose">
      {transfer ? (
        <p>
          独立挑战共有五项，全部完成后可一次提交。此时暂停提示、路径切换、步骤回看和手册访问，刷新页面仍会保留进度。若要放弃本次挑战，可从实验台底部重新开始。
        </p>
      ) : (
        <>
          <h3>如何开始</h3>
          <p>
            先比较两组直方图，选择判断并提交理由。进入换基环节后，拖动角度滑杆，或直接点「X 基 ·
            90°」。到真机排查时，先试着交换左右位。
          </p>
          <h3>两条路径</h3>
          <p>
            快速导览约 3
            分钟，保留核心操作。完整探究还要求设计测量、独立预测三组结果、比较真机异常的两个假设。两条路径分别保存。
          </p>
          <h3>回看与独立作答</h3>
          <p>
            顶部步骤可回看已提交的内容。答案提交后锁定，允许在后续环节修订判断。迁移挑战期间收起手册、回看与追问，提交后生成报告。
          </p>
          <h3>存档与隐私</h3>
          <p>
            无需登录。作答保存在此浏览器，本地规则可以独立完成全程。仅点「换个问法」时，服务才会根据预设理由类别向大模型开放平台请求追问。不会附上原始记录或完整作答。
          </p>
        </>
      )}
      <h3>键盘与投影</h3>
      <p>
        用 Tab 在控件间移动，方向键调整单选项和滑杆，空格或回车激活按钮，Esc
        关闭弹窗。右上角可开启投影模式，放大字号和图表。
      </p>
      <a href="/LICENSES.txt" download="Q-ITS-LICENSES.txt">
        查看第三方许可与署名
      </a>
    </div>
  )
}
const tabs = [
  ['basics', '实验指南', BookOpenText],
  ['principle', '原理与推导', Atom],
  ['archive', '数据档案', Database],
] as const
type Tab = (typeof tabs)[number][0]
function Intro() {
  return (
    <article className="panel prose manual-paper">
      <PanelHead icon={Compass}>实验 01　两张相似的直方图</PanelHead>
      <p>
        想象有人给你两张记录表，却没告诉你量子比特是怎样制备的。你有一次机会改变测量方式。怎样用它来排除一些解释？
      </p>
      <h3>先看清四个标签</h3>
      <div className="bit-grid">
        {['00', '01', '10', '11'].map((k, i) => (
          <div key={k}>
            <b>{k}</b>
            <span>{i === 0 || i === 3 ? '同值' : '异值'}</span>
          </div>
        ))}
      </div>
      <p>
        一次测量返回左右两个读数。比如读到 01，左边是 0，右边是 1。表中 01 对应的频数加
        1。把四格的次数相加，就得到总采样次数。
      </p>
      <h3>把频数换成比例</h3>
      <p>
        把 00 和 11 两格的次数相加，再除以总次数，得到同值率。比如另一个实验测了 10 次，结果依次为
        3、2、1、4 次，同值率就是 7/10。
      </p>
      <h3>什么是测量基？</h3>
      <p>
        对一个量子比特，测量基决定用哪一对正交状态来区分结果。在 Z 基下，0 和 1 对应 |0⟩ 和 |1⟩。在 X
        基下，0 和 1 对应 |+⟩ 和 |−⟩。
      </p>
      <MathText tex="|\pm\rangle=(|0\rangle\pm|1\rangle)/\sqrt{2}" />
      <p>每次改用新的测量基，都要按相同方法重新制备。测量后的状态已经改变，旧表不能替代新的实验。</p>
      <h3>为什么从一对读数开始？</h3>
      <p>
        可以先回想 EMLab
        的斯特恩–格拉赫实验。屏幕上的两束落点提醒我们，记录一个结果与解释制备过程是两步。这里借用这种观察顺序，束斑间距和半经典轨迹无法直接换算成双比特振幅。
      </p>
      <Tip>本课使用已有的仿真与真机记录。可以离线比较数据，实验台不会排队、提交任务或消耗量子机时。</Tip>
    </article>
  )
}
function Archive({ all }: { all: boolean }) {
  const [filter, select] = useState('all')
  const [active, show] = useState<Run>()
  const visible = runs.filter((r) => all || r.kind !== 'hardware')
  const subset = visible.filter((r) => filter === 'all' || filter === r.kind)
  return (
    <section className="panel manual-paper">
      <PanelHead icon={Database} aside={<Chip>{subset.length} 份记录</Chip>}>
        天衍测量档案
      </PanelHead>
      <p>2026 年 12 月 23 日 · 每组 128 次 · ZZ 测量 · 读出矫正关闭。选择记录查看计数、线路和 QCIS。</p>
      <div className="filters" role="group" aria-label="按来源筛选">
        {[['all', '全部'], ...Object.entries(sources)]
          .filter(([k]) => all || k !== 'hardware')
          .map(([k, name]) => (
            <button key={k} aria-pressed={k === filter} onClick={() => select(k)}>
              {name}
            </button>
          ))}
      </div>
      <div className="archive-list">
        {subset.map((r) => (
          <button key={r.id} className="archive-row" onClick={() => show(r)}>
            <span className={'archive-icon ' + r.kind}>
              {r.kind === 'hardware' ? (
                <Cpu size={20} />
              ) : r.kind === 'noisy' ? (
                <Radio size={20} />
              ) : (
                <Layers size={19} />
              )}
            </span>
            <span>
              <strong>{backends[r.backend]}</strong>
              <small>
                {r.program === 'pair' ? '关联实验' : '翻转控制'} · {r.backend}
              </small>
            </span>
            <code>{r.counts.join(' / ')}</code>
            <span className="rate">
              {percent(matchRate(r.counts))}
              <small>同值率</small>
            </span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
      <p className="small">
        计数顺序为 00、01、10、11。仿真器之间的线路也有差别，不宜把结果差异归结为后端优劣。带噪仿真只对 Q0
        增加了双向 2% 的读出翻转。
      </p>
      {!all ? (
        <Tip>提交换基判断后，将开放两份天衍 176 真机记录。</Tip>
      ) : (
        <a className="secondary" href="/runs.json" download="Q-ITS-runs.json">
          <FileJson2 size={17} />
          下载全部归档
        </a>
      )}
      {active && (
        <Dialog title="记录详情" onClose={() => show(undefined)}>
          <RunDetail run={active} />
        </Dialog>
      )}
    </section>
  )
}
export function Manual({ a, back }: { a: Attempt; back: () => void }) {
  const [tab, setTab] = useState<Tab>('basics')
  const known = answersOf(a)
  return (
    <div className="secondary-page">
      <div className="page-title">
        <div>
          <h1>实验手册</h1>
          <p>查阅读数方法、制备原理和可复核的天衍记录。</p>
        </div>
        <button className="secondary" onClick={back}>
          回到实验台
          <ArrowRight size={16} />
        </button>
      </div>
      <div className="manual-layout">
        <aside>
          <nav aria-label="手册章节">
            {tabs.map(([key, title, Icon]) => (
              <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
                <Icon size={18} />
                {title}
                {key !== 'basics' && !known.reason && <LockKeyhole size={14} />}
              </button>
            ))}
          </nav>
          <div className="manual-note">
            <ClipboardList size={19} />
            <h3>阅读顺序</h3>
            <p>先做判断，再对照制备。新内容会随实验进度开放。</p>
          </div>
        </aside>
        {tab === 'basics' ? (
          <Intro />
        ) : !known.reason ? (
          <section className="panel locked">
            <LockKeyhole size={30} />
            <h2>先写下你的判断和理由</h2>
            <p>提交首答后，手册会开放制备线路与仿真档案。</p>
            <button className="primary" onClick={back}>
              回到实验台
              <ArrowRight size={16} />
            </button>
          </section>
        ) : tab === 'archive' ? (
          <Archive all={!!known.verify} />
        ) : (
          <article className="panel manual-paper">
            <PanelHead icon={Rotate3d}>三种理想制备</PanelHead>
            <PrepCards result />
            {known.forecast || a.mode === 'quick' ? (
              <PhaseMath />
            ) : (
              <Tip>提交对 X 基的预测后，推导过程会显示在这里。</Tip>
            )}
          </article>
        )}
      </div>
    </div>
  )
}
