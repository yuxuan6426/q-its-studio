import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/noto-serif-sc'
import { ScrollCraft } from './studio/ScrollCraft.tsx'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpenText,
  Check,
  ChevronRight,
  CircleHelp,
  FlaskConical,
  History,
  Info,
  Layers,
  Maximize2,
  Minimize2,
  NotebookText,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  WifiOff,
  Zap,
} from 'lucide-react'
import { chapterOf, chapters, modes, paths, titles, type Step, type Mode } from './domain/lesson.ts'
import {
  allowed,
  current,
  historyLimit,
  initial,
  isLedger,
  reduce,
  started,
  type Ledger,
} from './domain/session.ts'
import {
  createLocalSessionStore,
  LOCAL_SESSION_KEY,
  type LocalSessionStatus,
} from './infra/localSessionStore.ts'
import { Orbital } from './components/Orbital.tsx'
import { Dialog, Tip } from './components/Common.tsx'
import { Inquiry } from './components/Inquiry.tsx'
import { Help, Manual } from './components/Manual.tsx'
import { Notebook, Summary, Exports } from './components/Results.tsx'

const store = createLocalSessionStore<Ledger>(isLedger)
const loaded = store.load()
const first = loaded.payload ?? initial()
const pages = [
  ['lab', '实验台', FlaskConical],
  ['manual', '实验手册', BookOpenText],
  ['record', '实验记录', NotebookText],
] as const
type Page = (typeof pages)[number][0]
type Modal = 'help' | 'restart' | 'storage'
const bad: Partial<Record<LocalSessionStatus, string>> = {
  unavailable: '浏览器不允许访问本地存储。',
  corrupt: '现有存档无法读取，已保留原文件。',
  conflict: '另一个页面更改了进度。为保护两份记录，此页已停止保存。',
  'write-failed': '本地写入失败，可能是存储空间不足。',
  'unsupported-version': '现有存档使用不同版本，已停止写入。',
  'too-large': '存档超出本地安全容量，已停止写入。',
  'invalid-payload': '当前记录未通过校验，已停止写入。',
}
const chapterNames = ['观察预测', '换基验证', '真机排查', '迁移挑战', '实验报告']
const heroText = [
  ['相同的读数，同一个量子态？', '对比两组测量结果，看看一张直方图能告诉我们什么。'],
  ['换个方向，读数会变吗？', '用新制备的样本，检验三种不同的解释。'],
  ['真机上的读数怎么了？', '从天衍 176 的两份实测记录出发，一步步排查异常。'],
  ['换一组读数，独立判断', '用新的情境检验你的思路。提交后再看解析。'],
  ['回顾你的实验', '从首次判断到独立挑战，逐项对照证据。'],
]
function useLedger() {
  const [ledger, act] = useReducer(reduce, first)
  const [status, setStatus] = useState<LocalSessionStatus>(loaded.status)
  const last = useRef(ledger)
  useLayoutEffect(() => {
    if (ledger === last.current) return
    last.current = ledger
    setStatus(store.save(ledger).status)
  }, [ledger])
  useEffect(() => {
    function conflict(e: StorageEvent) {
      if (e.key === null || e.key === LOCAL_SESSION_KEY) setStatus('conflict')
    }
    window.addEventListener('storage', conflict)
    return () => window.removeEventListener('storage', conflict)
  }, [])
  return { ledger, act, status }
}
function App() {
  const { ledger, act, status } = useLedger()
  const a = ledger.tracks[ledger.active]
  const mode = ledger.active,
    live = current(a)
  const [page, setPage] = useState<Page>('lab'),
    [past, setPast] = useState<Step>(),
    [modal, setModal] = useState<Modal>()
  const [online, setOnline] = useState(navigator.onLine),
    [cacheFail, setFail] = useState(false)
  const [project, setProject] = useState(false)
  const main = useRef<HTMLElement>(null)
  const step = past && allowed(a, past) ? past : live
  const challenge = live === 'transfer',
    review = step !== live,
    ch = chapterOf(step)
  const firstLoad = useRef(true)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine),
      fail = () => setFail(true)
    window.addEventListener('offline', update)
    window.addEventListener('online', update)
    window.addEventListener('qits-cache-failed', fail)
    return () => {
      window.removeEventListener('offline', update)
      window.removeEventListener('online', update)
      window.removeEventListener('qits-cache-failed', fail)
    }
  }, [])
  useLayoutEffect(() => {
    const label = pages.find((p) => p[0] === page)![1]
    document.title = (page === 'lab' ? titles[step] : label) + ' · Q-ITS 量子实验室'
    if (!firstLoad.current) {
      main.current?.focus({ preventScroll: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    firstLoad.current = false
  }, [page, mode, step])
  function navigate(to: Page) {
    if (challenge && to !== 'lab') return
    setPage(to)
    setPast(undefined)
  }
  function go(path: Mode) {
    act({ type: 'switch', mode: path })
    navigate('lab')
  }
  function restart() {
    act({ type: 'restart', mode })
    setModal(undefined)
    navigate('lab')
  }
  function stepButton(i: number) {
    if (challenge) return
    if (i === chapterOf(live)) {
      setPast(undefined)
      return
    }
    const target = paths[mode].find((x) => chapterOf(x) === i)
    if (target && allowed(a, target)) setPast(target)
  }
  const open = step === 'observe' || step === 'reason'
  const saveIssue = bad[status]
  const saveText = saveIssue
    ? '保存异常'
    : !online
      ? '离线模式'
      : status === 'empty'
        ? '本地存档'
        : status === 'recovered-backup'
          ? '已恢复备份'
          : '已保存至本地'
  const prev = paths[mode][paths[mode].indexOf(step) - 1]
  const after = paths[mode][paths[mode].indexOf(step) + 1]
  return (
    <div className={'app' + (project ? ' project' : '')}>
      <a className="skip" href="#main">
        跳至实验内容
      </a>
      <header className="topbar j-masthead">
        <div className="shell top-inner">
          <div className="brand-lockup">
            <button className="brand" aria-label="Q-ITS 实验台" onClick={() => navigate('lab')}>
              <strong>Q-ITS</strong>
            </button>
            <span className="j-sub" aria-hidden="true">
              Guided Lesson
            </span>
          </div>
          <nav className="primary-nav" aria-label="主导航">
            {pages.map(([id, label, Icon]) => (
              <button
                key={id}
                aria-current={page === id ? 'page' : undefined}
                onClick={() => navigate(id)}
                disabled={challenge && id !== 'lab'}
              >
                <Icon size={18} />
                {label}
              </button>
            ))}
          </nav>
          <div className="head-tools">
            {!challenge && (
              <>
                <a href="/" className="lesson-return" title="返回工坊" aria-label="返回工坊">
                  <ArrowLeft size={14} aria-hidden="true" /> <span>工坊</span>
                </a>
                <a
                  href="/#research/fringe"
                  className="j-ext lesson-research"
                  title="查看天衍 176 真机研究笔记"
                >
                  真机研究
                  <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              </>
            )}
            <button
              className={'local-status' + (saveIssue ? ' warning' : !online ? ' offline' : '')}
              title={saveText + ' · 进度与存储'}
              aria-label={saveText + '，进度与存储'}
              onClick={() => setModal('storage')}
            >
              {saveIssue ? <TriangleAlert size={15} /> : !online ? <WifiOff size={15} /> : <i aria-hidden="true" />}
            </button>
            <span className="header-divider" />
            <button
              className="icon-btn"
              title={project ? '退出投影模式' : '投影模式'}
              aria-label={project ? '退出投影模式' : '投影模式'}
              aria-pressed={project}
              onClick={() => setProject((x) => !x)}
            >
              {project ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
            </button>
            <button
              className="icon-btn"
              title="使用帮助"
              aria-label="使用帮助"
              onClick={() => setModal('help')}
            >
              <CircleHelp size={21} />
            </button>
          </div>
        </div>
      </header>
      <main className="shell" id="main" ref={main} tabIndex={-1}>
        {(saveIssue || cacheFail || status === 'recovered-backup') && (
          <div className="notice" role="status">
            <Info size={17} />
            <span>
              {saveIssue
                ? saveIssue + ' 请在离开前导出当前记录。'
                : cacheFail
                  ? '离线缓存未能启用，请保持预览服务运行。'
                  : '已从上一份有效备份恢复，请核对实验进度。'}
            </span>
            <button className="text-link" onClick={() => setModal('storage')}>
              查看详情
              <ChevronRight size={15} />
            </button>
          </div>
        )}
        {page === 'manual' ? (
          <Manual a={a} back={() => navigate('lab')} />
        ) : page === 'record' ? (
          <Notebook
            ledger={ledger}
            back={() => navigate('lab')}
            restart={() => setModal('restart')}
            switchTo={go}
          />
        ) : (
          <>
            <section className={'hero' + (open ? '' : ' slim')} aria-labelledby="hero-title">
              <Orbital />
              <div className="hero-copy">
                <div className="eyebrow">
                  <span>
                    <Layers size={14} />
                    实验 01
                  </span>
                  <i />
                  量子测量
                </div>
                <h1 id="hero-title">{heroText[ch][0]}</h1>
                <p>{heroText[ch][1]}</p>
                {open && (
                  <div className="routes" role="group" aria-label="选择实验路径">
                    <button aria-pressed={mode === 'quick'} onClick={() => go('quick')}>
                      <Zap size={15} />
                      快速导览<span>3 分钟</span>
                    </button>
                    <button aria-pressed={mode === 'full'} onClick={() => go('full')}>
                      <BookOpenText size={15} />
                      完整探究
                    </button>
                  </div>
                )}
              </div>
              {!open && !challenge && (
                <div className="slim-route">
                  {mode === 'quick' ? <Zap size={15} /> : <BookOpenText size={15} />}
                  {modes[a.mode]}
                </div>
              )}
            </section>
            <nav aria-label="实验进度" className="progress">
              {chapters.map((c, i) => (
                <div
                  className={'stage ' + (i === ch ? 'active' : i < chapterOf(live) ? 'done' : '')}
                  key={c.title}
                >
                  {i > 0 && <div className="connector" />}
                  <button
                    type="button"
                    onClick={() => stepButton(i)}
                    disabled={i > chapterOf(live) || challenge}
                    aria-current={ch === i ? 'step' : undefined}
                  >
                    <span>
                      {i < chapterOf(live) && i !== ch ? <Check size={16} strokeWidth={2.5} /> : i + 1}
                    </span>
                    {chapterNames[i]}
                  </button>
                </div>
              ))}
            </nav>
            {review && (
              <div className="notice review">
                <History size={17} />
                <span>正在回看「{titles[step]}」，已提交的回答会保留。</span>
                <button className="text-link" onClick={() => setPast(undefined)}>
                  回到{titles[live]}
                  <ArrowRight size={16} />
                </button>
              </div>
            )}
            <div className="sr-only" role="status">
              {titles[step]}，{modes[mode]}
            </div>
            {step === 'summary' ? (
              <Summary attempt={a} again={() => setModal('restart')} switchTo={go} />
            ) : (
              <Inquiry
                key={mode + step}
                attempt={a}
                step={step}
                review={review}
                resume={() => setPast(undefined)}
                choose={(key, value) => {
                  if (!review) act({ type: 'choose', step, mode, key, value })
                }}
                next={() => {
                  if (!review) act({ type: 'commit', step, mode })
                }}
              />
            )}
            <div className="below">
              {prev && !challenge ? (
                <button className="text-link muted" onClick={() => setPast(prev)}>
                  <ArrowLeft size={15} />
                  回看{titles[prev]}
                </button>
              ) : (
                <span>
                  <ShieldCheck size={15} />
                  {challenge ? '独立作答中，提交后开放解析' : '使用归档数据，无需消耗量子机时'}
                </span>
              )}
              {review && after ? (
                <button className="text-link" onClick={() => setPast(after === live ? undefined : after)}>
                  {titles[after]}
                  <ArrowRight size={15} />
                </button>
              ) : started(a) && step !== 'summary' ? (
                <button className="text-link muted" onClick={() => setModal('restart')}>
                  <RotateCcw size={14} />
                  重新开始
                </button>
              ) : null}
            </div>
          </>
        )}
      </main>
      {modal === 'help' && (
        <Dialog title="使用帮助" onClose={() => setModal(undefined)}>
          <Help transfer={challenge} />
        </Dialog>
      )}
      {modal === 'storage' && (
        <Dialog title="进度与存储" onClose={() => setModal(undefined)}>
          <div className="prose">
            <h3>{saveIssue ? '保存需要注意' : '当前进度仅保存在此浏览器'}</h3>
            <p>
              {saveIssue
                ? saveIssue + ' 当前页面还可以继续实验，离开前请先导出。'
                : '选择和正式作答会自动写入本机。两种路径分开记录，重新开始后保留最近 12 次尝试。'}
            </p>
            <p>若同时打开多个实验页，请只在一处作答。检测到其他页面更新时，本页停止覆盖原记录。</p>
            {status === 'conflict' && (
              <button className="secondary" onClick={() => location.reload()}>
                刷新并加载已保存的版本
              </button>
            )}
            {(!challenge || saveIssue) && (
              <>
                <h3>导出当前进度</h3>
                <Exports a={a} />
              </>
            )}
            <Tip>
              首次打开时请让本地预览完成加载。离线仍可使用实验与规则提示。大模型追问需要网络连接。
            </Tip>
          </div>
        </Dialog>
      )}
      {modal === 'restart' && (
        <Dialog title="重新开始这条路径？" onClose={() => setModal(undefined)}>
          <p>
            当前的「{modes[mode]}」会移入过往尝试。另一条路径不受影响。
            {ledger.past.length >= historyLimit ? '记录已达到上限，最早的一次将被替换。' : ''}
          </p>
          <div className="actions end">
            <button className="secondary" onClick={() => setModal(undefined)}>
              取消
            </button>
            <button className="primary" onClick={restart}>
              保留记录并重新开始
            </button>
          </div>
        </Dialog>
      )}
      <ScrollCraft />
    </div>
  )
}
export default App
