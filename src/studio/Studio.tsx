import { useState, useEffect, lazy, Suspense } from 'react'
import { LoadGuard } from '../components/LoadGuard.tsx'
import { Runtime } from './Runtime.tsx'
import { Player } from './Player.tsx'
import { ScrollCraft } from './ScrollCraft.tsx'
import { useRoll } from '../composer/session.ts'
import {
  AudioLines,
  ArrowLeft,
  ArrowUpRight,
  CircleHelp,
  NotebookText,
  ScanLine,
  Workflow,
  ChevronRight,
  Check,
  Clock3,
  WifiOff,
  ArrowRight,
  TriangleAlert,
} from 'lucide-react'
import { AssistantIcon } from './icons.tsx'
import { type Page, type StudioState, useStudio } from '../lab/workspace.ts'
import { archiveContext, type Context } from '../lab/guide.ts'
import { physical, type Source } from '../lab/evidence.ts'
import { Guide, Dialog, Dismiss, Help } from './parts.tsx'
import { Workbench, studioContext } from './Workbench.tsx'
const Research = lazy(() => import('./Research.tsx').then((module) => ({ default: module.Research })))
const Challenges = lazy(() =>
  import('./Challenges.tsx').then((module) => ({ default: module.Challenges })),
)
const ChooseBasis = lazy(() =>
  import('./play/ChooseBasis.tsx').then((module) => ({ default: module.ChooseBasis })),
)
const Notebook = lazy(() => import('./Notebook.tsx').then((module) => ({ default: module.Notebook })))
const nav = [
  ['play', '编排台', AudioLines, 'create'],
  ['studio', '双比特', Workflow, 'create'],
  ['quest', '推理挑战', ScanLine, 'explore'],
  ['book', '实验簿', NotebookText, 'explore'],
] as const
function Intro({ s, close, status }: { s: StudioState; close: () => void; status: () => void }) {
  const tours: [string, string, Page, string][] = [
    [
      '编排台 · 动手搭第一条量子线路',
      '像音序器一样放门、点播放听三轨纠缠，或直接用自然语言让 AI 助教帮你编排。',
      'play',
      '',
    ],
    [
      '推理挑战 · 从第 1 关「点亮左灯」上手',
      '由浅入深 12 关编排闯关，外加黑箱测量与原生门构造挑战。',
      'quest',
      'compose',
    ],
    [
      '双比特工坊 · 细调相位并对照量子门代码',
      '滑动相位观察振幅干涉，一键查看 QCIS 代码并本地/云端对照采样。',
      'studio',
      '',
    ],
    [
      '真机研究（期刊笔记）· 探索天衍 176 实测',
      '收录 ' +
        physical.length +
        ' 条真实超导芯片记录，涵盖相位扫描、拓扑筛查、读出校正与九基层析。',
      'research',
      'fringe',
    ],
    [
      '实验簿 · 回放、对比并导出实验报告',
      '每次本地或云端运行自动留档，支持双组对比与匿名复算报告导出。',
      'book',
      '',
    ],
  ]
  return (
    <Dialog title="从这里开始" onClose={close}>
      <div className="s-stack">
        <p>
          零基础也能上手的量子交互实验室：推荐先用 3 分钟看懂量子测量，再动手编排线路、体验真实超导量子芯片数据。
        </p>
        <a href="/?lesson=1" className="s-link intro-lesson-cta">
          初次接触量子测量？打开 3 分钟引导课 <ArrowRight size={16} />
        </a>
        <div className="s-stack compact">
          {tours.map(([name, body, page, tab], i) => (
            <button
              className="s-linkrow"
              key={name}
              onClick={() => {
                s.go(page, tab)
                close()
              }}
            >
              <b>0{i + 1}</b>
              <div>
                <strong>{name}</strong>
                <small>{body}</small>
              </div>
              <ChevronRight size={17} />
            </button>
          ))}
        </div>
        <button className="s-link" onClick={status}>
          查看运行状态与离线缓存 <ArrowRight size={15} />
        </button>
        <Help>
          读数约定：最右一位为 Q0（对应最上方轨道）。线路与记录仅保存在本浏览器，离线时仍可完整本地实验；主动提交云实验或向助教提问时才会联网。
        </Help>
      </div>
    </Dialog>
  )
}
export default function Studio() {
  const s = useStudio()
  const r = useRoll(s)
  const [modal, open] = useState<'intro' | 'runtime' | Context>()
  const [online, onlineNow] = useState(navigator.onLine),
    [cacheFail, failure] = useState(false)
  useEffect(() => {
    const cache = () => failure(true),
      update = () => onlineNow(navigator.onLine)
    window.addEventListener('offline', update)
    window.addEventListener('online', update)
    window.addEventListener('qits-cache-failed', cache)
    return () => {
      window.removeEventListener('offline', update)
      window.removeEventListener('online', update)
      window.removeEventListener('qits-cache-failed', cache)
    }
  }, [])
  useEffect(() => {
    open(undefined)
    r.chooseContrast(undefined)
  }, [s.navigation])
  useEffect(() => {
    if (s.page !== 'book') r.showPair(undefined)
  }, [s.page])
  const close = () => open(undefined),
    guide = () => open(studioContext(s))
  const inspect = (v: Source) => open(archiveContext(v))
  const statusLabel = s.blocked
    ? '存档受限'
    : !online
      ? '离线模式'
      : s.caps.cloud
        ? s.caps.public
          ? '共享天衍'
          : '天衍已配置'
        : s.caps.model
          ? '模型可用'
          : '本地模式'
  const statusKind = s.blocked
    ? ' is-warn'
    : !online
      ? ' is-off'
      : s.caps.cloud
        ? ' is-cloud'
        : ' is-local'
  const bookCount = s.w.rows.length + r.data.rows.length
  const isJournal = s.page === 'research'
  return (
    <div className={'studio' + (isJournal ? ' is-journal' : '')}>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          s.main.current?.focus()
        }}
      >
        跳至主要内容
      </a>
      {isJournal ? (
        <header className="s-nav j-masthead">
          <div className="s-shell j-masthead-inner">
            <a className="j-brand" href="#research/fringe">
              <strong>Q-ITS Research</strong>
              <span aria-hidden="true">Tianyan-176 Empirical Notes</span>
            </a>
            <div className="nav-side j-tools">
              <a href="#play" className="j-return">
                <ArrowLeft size={13} aria-hidden="true" />
                返回实验室
              </a>
              <a href="/?lesson=1" className="j-ext" title="打开零基础量子测量引导课">
                引导课
                <ArrowUpRight size={12} aria-hidden="true" />
              </a>
              <span className="nav-sep" aria-hidden="true" />
              <button className="s-assist" onClick={guide}>
                <AssistantIcon size={14} />
                AI 助教
              </button>
              <button
                type="button"
                className={'online' + statusKind}
                title={statusLabel + ' · 查看运行状态与离线缓存'}
                aria-label={statusLabel + '，查看运行状态'}
                onClick={() => open('runtime')}
              >
                {s.blocked ? (
                  <TriangleAlert size={15} />
                ) : !online ? (
                  <WifiOff size={15} />
                ) : (
                  <i aria-hidden="true" />
                )}
              </button>
              <button
                className="s-icon"
                title="入门与说明"
                aria-label="入门与说明"
                onClick={() => open('intro')}
              >
                <CircleHelp size={17} />
              </button>
            </div>
          </div>
        </header>
      ) : (
        <header className="s-nav">
          <div className="s-shell nav-wrap">
            <a className="s-brand" href="#play" aria-label="Q-ITS 编排台">
              <img width="34" height="34" alt="" src="/qits.svg" />
              Q-ITS
            </a>
            <nav aria-label="实验室导航">
              {nav.map(([key, title, Icon, group], i) => (
                <span className="nav-item" key={key}>
                  {i > 0 && nav[i - 1][3] !== group && <span className="nav-sep" aria-hidden="true" />}
                  <a href={'#' + key} aria-current={s.page === key ? 'page' : undefined}>
                    <Icon size={17} />
                    {title}
                    {key === 'book' && bookCount > 0 && <i>{bookCount}</i>}
                  </a>
                </span>
              ))}
            </nav>
            <div className="nav-side">
              <a href="/?lesson=1" className="nav-lesson" title="打开零基础量子测量引导课">
                引导课
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
              {s.page !== 'quest' && s.page !== 'play' && (
                <button className="s-assist" onClick={guide}>
                  <AssistantIcon size={15} />
                  AI 助教
                </button>
              )}
              <span className="nav-sep" aria-hidden="true" />
              <button
                type="button"
                className={'online' + statusKind}
                title={statusLabel + ' · 查看运行状态与离线缓存'}
                aria-label={statusLabel + '，查看运行状态'}
                onClick={() => open('runtime')}
              >
                {s.blocked ? (
                  <TriangleAlert size={15} />
                ) : !online ? (
                  <WifiOff size={15} />
                ) : (
                  <i aria-hidden="true" />
                )}
              </button>
              <button
                className="s-icon"
                title="入门与说明"
                aria-label="入门与说明"
                onClick={() => open('intro')}
              >
                <CircleHelp size={17} />
              </button>
            </div>
          </div>
        </header>
      )}
      <main className="s-shell" id="content" ref={s.main} tabIndex={-1}>
        {(s.blocked || s.status === 'recovered-backup' || cacheFail) && (
          <div className="s-notice">
            <Help alert>
              {s.blocked
                ? s.status === 'conflict'
                  ? '另一窗口修改了实验簿，已暂停本页保存。请先导出当前记录。'
                  : '存档不可用，已保留原数据。仍可本地采样并导出，云端提交暂不可用。'
                : cacheFail
                  ? '离线资源暂未缓存，请保持服务连接。'
                  : '已从备份恢复，请检查最近的记录。'}
            </Help>
          </div>
        )}
        {s.w.pending && s.page !== 'studio' && (
          <button className="s-inline job-note" onClick={() => s.go('studio')}>
            <Clock3 size={16} />
            {s.stage || '正在查询原任务'} · {s.w.pending.request.shots} 次采样 <ChevronRight size={15} />
          </button>
        )}
        {s.failure && (
          <Dismiss close={() => s.setFailure('')}>
            <TriangleAlert size={17} />
            {s.failure}
          </Dismiss>
        )}
        {r.data.pending && s.page !== 'play' && (
          <button className="s-inline job-note" onClick={() => s.go('play')}>
            <Clock3 size={15} />
            {r.stage || '编排任务回读中'}
          </button>
        )}
        <LoadGuard key={s.page} back={s.page !== 'play' ? () => s.go('play') : undefined}>
          <Suspense
            fallback={
              <div role="status" className="q-loader">
                正在载入实验内容…
              </div>
            }
          >
            <div className="q-view-enter" key={s.page}>
              {s.page === 'play' ? (
                <Player s={s} r={r} />
              ) : s.page === 'studio' ? (
                <Workbench s={s} r={r} guide={guide} />
              ) : s.page === 'research' ? (
                <Research key={s.navigation} s={s} roll={r} ask={inspect} />
              ) : s.page === 'quest' ? (
                <Challenges s={s} r={r} />
              ) : (
                <Notebook key={s.navigation} s={s} r={r} />
              )}
            </div>
          </Suspense>
        </LoadGuard>
      </main>
      {s.note && (
        <div className="s-toast">
          <Dismiss close={() => s.notify('')}>
            <Check size={16} />
            {s.note}
          </Dismiss>
        </div>
      )}
      {r.contrast && (
        <LoadGuard close={() => r.chooseContrast(undefined)}>
          <Suspense
            fallback={
              <div className="s-toast" role="status">
                正在载入选基对照…
              </div>
            }
          >
            <ChooseBasis r={r} source={r.contrast} close={() => r.chooseContrast(undefined)} />
          </Suspense>
        </LoadGuard>
      )}
      {modal === 'intro' && <Intro s={s} close={close} status={() => open('runtime')} />}
      {modal === 'runtime' && <Runtime s={s} blocked={s.blocked || r.blocked} close={close} />}
      {typeof modal === 'object' && <Guide ctx={modal} studio={s} close={close} />}
      <ScrollCraft />
    </div>
  )
}
