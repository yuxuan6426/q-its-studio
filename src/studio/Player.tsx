import { LoadGuard } from '../components/LoadGuard.tsx'
import { useEffect, useState, lazy, Suspense } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  FolderOpen,
  LayoutGrid,
  LoaderCircle,
  ChartSpline,
  Save,
  SlidersHorizontal,
  Sparkles,
  Target,
  X,
} from 'lucide-react'
import type { StudioState } from '../lab/workspace.ts'
import { asKey } from '../composer/score.ts'
import type { RollState } from '../composer/session.ts'
import { Dismiss, Help } from './parts.tsx'
import { Stage } from './play/Stage.tsx'
import { MissionBar } from './play/Missions.tsx'
import { Output } from './play/Output.tsx'
import { Assistant } from './play/Assistant.tsx'
import { CodeDialog, editName, Library } from './play/Library.tsx'
import { RailToggleIcon } from './icons.tsx'
import type { SweepStart } from '../composer/sweepIntent.ts'
const OmitPanel = lazy(() => import('./play/OmitPanel.tsx'))
const Sweep = lazy(() => import('./play/Sweep.tsx'))
const Moves = lazy(() => import('./play/Moves.tsx'))
const Compile = lazy(() => import('./play/Compile.tsx').then((module) => ({ default: module.Compile })))
const Interferometer = lazy(() =>
  import('./play/Interferometer.tsx').then((module) => ({ default: module.Interferometer })),
)
const Designer = lazy(() =>
  import('./play/Designer.tsx').then((module) => ({ default: module.Designer })),
)
export function Player({ r, s }: { r: RollState; s: StudioState }) {
  const [modal, open] = useState<
    | 'omit'
    | 'sweep'
    | 'cloud'
    | 'code'
    | 'templates'
    | 'shelf'
    | 'save'
    | 'compile'
    | 'design'
    | 'interference'
    | 'moves'
  >()
  const [cursor, jump] = useState(-1)
  const [removed, select] = useState<number[]>([])
  const [pinnedPreview, setPinnedPreview] = useState<string | null>(null)
  const [hoverPreview, setHoverPreview] = useState<string | null>(null)
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [welcomeHidden, setWelcomeHidden] = useState(() => {
    try {
      return localStorage.getItem('qits-welcome-dismissed') === '1'
    } catch {
      return false
    }
  })
  const dismissWelcome = () => {
    setWelcomeHidden(true)
    try {
      localStorage.setItem('qits-welcome-dismissed', '1')
    } catch {
      /* ignore storage failure */
    }
  }
  const showWelcome =
    !welcomeHidden &&
    !r.mission &&
    r.data.rows.length === 0 &&
    s.w.rows.length === 0 &&
    r.turns.length === 0
  const omit = (off: number[]) => {
    select(off)
    open('omit')
  }
  const [sweep, prepare] = useState<SweepStart>()
  const scan = (spec: SweepStart) => {
    prepare(spec)
    open('sweep')
  }
  const close = () => open(undefined)
  const scoreKey = asKey(r.data.score)
  useEffect(() => {
    jump(-1)
  }, [r.latest?.r.id])
  useEffect(() => {
    setPinnedPreview(null)
    setHoverPreview(null)
  }, [scoreKey])
  const activePreviewId = pinnedPreview ?? hoverPreview
  const activePreviewTurn = activePreviewId
    ? r.turns.find((t) => t.id === activePreviewId && t.answer.score && !t.run)
    : undefined
  const preview = activePreviewTurn?.answer.score
    ? {
        id: activePreviewTurn.id,
        score: activePreviewTurn.answer.score,
        title: activePreviewTurn.question,
        pinned: pinnedPreview === activePreviewTurn.id,
      }
    : null
  const clearPreview = () => {
    setPinnedPreview(null)
    setHoverPreview(null)
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        (e.target as HTMLElement)?.closest('input,textarea,select,dialog,[contenteditable]') ||
        document.querySelector('dialog[open]')
      )
        return
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
        e.preventDefault()
        r.undo(e.shiftKey || e.key.toLowerCase() === 'y')
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        open('save')
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [r])
  return (
    <div className="play-root">
      {r.blocked && (
        <Help alert>
          存档{r.status === 'conflict' ? '与另一窗口冲突' : '暂时受限'}
          ，本页修改留在内存。云提交已暂停，请先导出谱面和实验记录。
        </Help>
      )}
      {r.status === 'recovered-backup' && <Help>已从上一次备份恢复编排台。请检查最近的操作。</Help>}
      <div className="play-title">
        <div className="s-inline">
          <h1 tabIndex={-1}>{r.mission ? '编排挑战' : editName(r)}</h1>
          <div className="s-inline play-sources">
            <button className="template-btn" onClick={() => open('templates')}>
              <LayoutGrid size={15} />
              换个谱面
              <ChevronDown size={13} />
            </button>
            {!r.mission && (
              <button className="template-btn play-sketch" onClick={() => open('design')}>
                <ChartSpline size={16} />
                {r.data.objective ? '改目标' : '画目标'}
              </button>
            )}
          </div>
        </div>
        <div className="play-tools">
          <button className="s-button" onClick={() => open('shelf')}>
            <FolderOpen size={16} />
            作品架
          </button>
          <button className="s-button" onClick={() => open('save')}>
            <Save size={15} />
            保存
          </button>
          <button className="s-button" onClick={() => open('compile')}>
            <SlidersHorizontal size={15} />
            编译检查
          </button>
          <button className="s-button" onClick={() => s.go('quest', 'compose')}>
            <Target size={16} />
            闯关
          </button>
          {railCollapsed && (
            <button
              className="s-button rail-reopen"
              onClick={() => setRailCollapsed(false)}
              title="展开编排助教栏"
            >
              <RailToggleIcon collapsed size={15} />
              展开助教栏
            </button>
          )}
        </div>
      </div>
      {showWelcome && (
        <div className="popsci-banner" role="region" aria-label="科普新手引导">
          <div className="popsci-banner-body">
            <Sparkles size={13} aria-hidden="true" />
            <span>初次接触量子计算？</span>
            <a href="/?lesson=1" className="popsci-link">
              3 分钟看懂量子测量 <ArrowUpRight size={12} aria-hidden="true" />
            </a>
            <span className="popsci-dot" aria-hidden="true">
              ·
            </span>
            <button
              className="popsci-link"
              onClick={() => {
                dismissWelcome()
                r.begin(0)
              }}
            >
              玩第 1 关「点亮左灯」 <ArrowRight size={12} aria-hidden="true" />
            </button>
          </div>
          <button
            className="popsci-close"
            aria-label="关闭新手引导"
            title="关闭新手引导"
            onClick={dismissWelcome}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}
      {r.error && (
        <Dismiss close={() => r.warn('')}>
          <AlertTriangle size={16} />
          {r.error}
        </Dismiss>
      )}
      {r.data.pending && (
        <div className="roll-job">
          <LoaderCircle className="spinning" size={17} />
          {r.stage || '正在核对原回执'} · {r.data.pending.shots}{' '}
          次，结果将写入实验簿。可继续编辑其他线路。
        </div>
      )}
      {r.mission && <MissionBar key={r.trail.level} r={r} s={s} />}
      <div className={'play-grid' + (railCollapsed ? ' rail-collapsed' : '')}>
        <Stage
          omit={omit}
          scan={(index) => scan({ source: r.data.score, index })}
          paused={!!modal || !!r.contrast}
          key={r.trail.level ?? 'free'}
          r={r}
          cursor={cursor}
          jump={jump}
          showCode={() => open('code')}
          preview={preview}
          clearPreview={clearPreview}
        />
        {!railCollapsed && (
          <Assistant
            omit={omit}
            scan={scan}
            r={r}
            plan={() => open('moves')}
            propose={(goal) => {
              r.update({ objective: goal })
              jump(-1)
              if (goal.n === r.data.score.n) open('moves')
              else s.notify('已把草稿设为 ' + goal.n + ' 轨创作目标，在输出区可新建对应轨数的空谱。')
            }}
            connected={s.caps.model}
            book={(id) => {
              r.inspect(id)
              s.go('book', 'scores')
            }}
            inspect={() => open('compile')}
            previewId={pinnedPreview}
            onTogglePreview={(id) => setPinnedPreview((cur) => (cur === id ? null : id))}
            onHoverPreview={setHoverPreview}
            onCollapse={() => setRailCollapsed(true)}
          />
        )}
        <Output
          scan={() => scan({ source: r.data.score })}
          r={r}
          otherBusy={!!s.w.pending}
          notify={s.notify}
          plan={() => open('moves')}
          explore={() => open('interference')}
          design={() => open('design')}
          cursor={cursor}
          jump={jump}
          cloud={() => open('cloud')}
          book={(id) => {
            r.inspect(id)
            s.go('book', 'scores')
          }}
          preview={preview}
        />
      </div>
      <div className="work-footer">
        <span>
          点门改参数，播放试听量子态；进阶可用「干涉 / 调参 / 选基」观察相位与测量方向。
        </span>
        <a className="s-link" href="#research/fringe">
          探索天衍 176 真机研究 <ArrowRight size={14} />
        </a>
      </div>
      <LoadGuard key={modal ?? 'editor'} close={close}>
        <Suspense
          fallback={
            <div role="status" className="s-toast">
              正在载入编排工具…
            </div>
          }
        >
          {modal === 'omit' && !r.mission && (
            <OmitPanel
              key={asKey(r.data.score)}
              r={r}
              initial={removed}
              close={close}
              done={(message) => {
                jump(-1)
                close()
                s.notify(message)
              }}
            />
          )}
          {modal === 'sweep' && sweep && !r.mission && (
            <Sweep
              r={r}
              init={sweep}
              close={close}
              done={(message) => {
                jump(-1)
                close()
                s.notify(message)
              }}
            />
          )}
          {modal === 'moves' && r.data.objective && !r.mission && (
            <Moves
              r={r}
              close={close}
              design={() => open('design')}
              done={(message) => {
                jump(-1)
                close()
                s.notify(message)
              }}
            />
          )}
          {modal === 'interference' && (
            <Interferometer r={r} cursor={cursor} close={close} reset={() => jump(-1)} />
          )}
          {modal === 'design' && (
            <Designer r={r} ready={!!s.caps.qiskit} close={close} reset={() => jump(-1)} />
          )}
          {modal === 'templates' || modal === 'shelf' || modal === 'save' ? (
            <Library r={r} init={modal === 'templates' ? 'examples' : modal} close={close} />
          ) : modal === 'compile' || modal === 'cloud' ? (
            <Compile key={asKey(r.data.score)} s={s} r={r} close={close} cloud={modal === 'cloud'} />
          ) : modal === 'code' ? (
            <CodeDialog r={r} close={close} />
          ) : null}
        </Suspense>
      </LoadGuard>
    </div>
  )
}
