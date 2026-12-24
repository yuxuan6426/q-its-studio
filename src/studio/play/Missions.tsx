import { useState, type CSSProperties } from 'react'
import {
  ArrowRight,
  Award,
  Check,
  ChevronRight,
  ChevronDown,
  Flag,
  Lightbulb,
  Music2,
  RotateCcw,
  Target,
  X,
} from 'lucide-react'
import { AssistantIcon } from '../icons.tsx'
import { pct } from '../../lab/engine.ts'
import { aim, puzzles, solve } from '../../composer/puzzles.ts'
import type { RollState } from '../../composer/session.ts'
import type { StudioState } from '../../lab/workspace.ts'
import { Num, Tag } from '../parts.tsx'
const labels = ['独立完成', '用过提示', '辅助完成']
const number = (i: number) => String(i + 1).padStart(2, '0')
export function MissionBar({ r, s }: { r: RollState; s: StudioState }) {
  const [more, expand] = useState(false)
  const {
    mission: t,
    trail: { level: i, help, hints },
    data: { score },
    cleared,
  } = r
  if (!t || i === null) return null
  const { passed, tv, overlap, c, blockers } = solve(t, score)
  const next = i < puzzles.length - 1 ? i + 1 : null
  const ready = passed && !cleared
  return (
    <section
      className={'mission-bar s-card' + (cleared ? ' won' : passed ? ' ready' : '')}
      aria-label="当前编排挑战"
    >
      <div className="mission-brief">
        <div className="mission-num">
          <b>{cleared ? <Award size={22} /> : number(i)}</b>
        </div>
        <div>
          <div className="s-inline wrap">
            <h2>{t.title}</h2>
            <Tag kind={c.total <= t.gates ? 'gray' : 'amber'}>
              门数 {c.total} / {t.gates}
            </Tag>
            {t.depth && (
              <Tag kind={c.depth <= t.depth ? 'gray' : 'amber'}>
                深度 {c.depth} / {t.depth}
              </Tag>
            )}
            {t.adjacent && <Tag>仅邻轨</Tag>}
            <small aria-live="polite">
              {cleared ? labels[help] : ready ? '已达标，试跑验收' : blockers[0]}
            </small>
          </div>
          <p>{t.brief}</p>
        </div>
      </div>
      <div className="mission-actions">
        <button
          className="s-icon"
          title="重置本关"
          aria-label="重置本关"
          onClick={() => {
            r.begin(i)
            expand(false)
          }}
        >
          <RotateCcw size={15} />
        </button>
        <button className="s-button" aria-expanded={more} onClick={() => expand(!more)}>
          <Lightbulb size={15} />
          {more ? '收起' : '提示'}
          <ChevronDown size={13} />
        </button>
        {cleared ? (
          <button
            className="s-primary"
            onClick={() => {
              if (next === null) s.go('quest', 'compose')
              else r.begin(next)
              expand(false)
            }}
          >
            {next === null ? '查看进度' : '下一关'}
            <ArrowRight size={15} />
          </button>
        ) : (
          <button className="s-primary" disabled={!passed || r.busy} onClick={r.finish}>
            <Flag size={15} />
            试跑验收
          </button>
        )}
        <button
          className="s-icon"
          onClick={() => r.begin(null)}
          aria-label="退出闯关，回到原稿"
          title="退出闯关，回到原稿"
        >
          <X size={18} />
        </button>
      </div>
      {more && (
        <div className="mission-hints">
          <div>
            {t.clue.slice(0, hints).map((v, i) => (
              <p key={v}>
                <b>提示 {i + 1}　</b>
                {v}
              </p>
            ))}
            {!hints && <p>看输出图中目标虚线。先让概率对齐，再看相对相位和用门数量。</p>}
            <small>
              理想概率差距 TV <Num v={tv} d={5} /> · 测量前的目标态重合度 <Num v={overlap} d={6} />
            </small>
          </div>
          <div className="s-inline wrap">
            {hints < 2 && (
              <button className="s-link" onClick={() => r.assist('hint')}>
                看提示 {hints + 1} / 2
              </button>
            )}
            <button className="s-button" onClick={() => r.assist('answer')}>
              <AssistantIcon size={15} />
              载入参考解
            </button>
          </div>
          <small>
            看提示会标记为「用过提示」。载入现成谱面、参考解或使用助教会标记为「辅助完成」。通关按理想演化验收，采样会留在实验簿。退出后恢复闯关前的原稿。未验收的进度会留在关卡里，点重置才会清空本关草稿。
          </small>
        </div>
      )}
      {cleared && (
        <div className="mission-clear" role="status">
          <Check size={15} />
          理想态与读出复核通过，本地采样已存入实验簿。
          {help > 0 ? '可重置本关，试着独立完成。' : '本关已保存。'}
        </div>
      )}
    </section>
  )
}

function Motif({ index }: { index: number }) {
  const target = aim(puzzles[index])
  const active = target.flatMap((v, i) => (v > 1e-7 ? [i] : []))
  const selected =
    target.length <= 16
      ? target.map((_, i) => i)
      : Array.from({ length: 16 }, (_, i) => Math.round((i * (target.length - 1)) / 15))
  const width = 196 / selected.length,
    max = Math.max(...target)
  return (
    <svg className="level-bars" viewBox="0 0 200 52" aria-hidden="true">
      <path
        d="M2 46.5h196 M2 25.5h196 M2 4.5h196"
        stroke="currentColor"
        strokeDasharray="2 4"
        opacity=".21"
      />
      {selected.map((j, i) => {
        const value = target[j],
          h = value === 0 ? 2 : (42 * value) / max,
          w = Math.min(24, width * 0.6)
        return (
          <rect
            key={j}
            x={2 + (i + 0.5) * width - w / 2}
            y={47 - h}
            width={w}
            height={h}
            rx={Math.min(3, w * 0.22)}
            fill="currentColor"
            opacity={active.includes(j) ? 1 : 0.32}
          />
        )
      })}
    </svg>
  )
}
export function LevelSelect({ r, s }: { r: RollState; s: StudioState }) {
  const { wins, level } = r.trail
  const next = wins.findIndex((x) => !x),
    total = wins.filter(Boolean).length
  const paused = (i: number) => !!r.trail.paused?.some((t) => t.level === i)
  const first = level ?? r.trail.paused?.[0]?.level ?? (next < 0 ? 0 : next)
  const continuing = level !== null || paused(first)
  const start = (i: number) => {
    if (level === i) s.go('play')
    else r.begin(i)
  }
  return (
    <div className="s-stack">
      <section className="level-lead">
        <div>
          <div className="level-eyebrow">
            <Music2 size={16} /> 量子编排　/　{total} 个已完成
          </div>
          <h2>
            {!continuing
              ? next < 0
                ? '十二首全部完成'
                : '从「' + puzzles[first].title + '」开始'
              : '继续「' + puzzles[first].title + '」'}
          </h2>
          <p>把门放进谱面，让输出对准目标。每关都可以独立尝试、分步看提示，或让助教一起解。</p>
          <div className="s-inline wrap level-lead-actions">
            <button className="s-primary" onClick={() => start(first)}>
              {continuing ? '继续本关' : next < 0 ? '重玩第一关' : '进入第 ' + (first + 1) + ' 关'}
              <ArrowRight size={15} />
            </button>
            <button className="s-link" onClick={() => s.go('quest', 'fill')}>
              用自己的谱面出题 · 补全缺拍
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
        <div className="level-line">
          {wins.map((x, i) => (
            <button
              key={i}
              aria-current={i === first ? 'step' : undefined}
              aria-label={number(i) + ' · ' + puzzles[i].title + (x ? '，' + labels[x.help] : '')}
              title={puzzles[i].title}
              onClick={() => start(i)}
              className={x ? 'cleared' : ''}
            >
              {x ? <Check size={16} /> : number(i)}
            </button>
          ))}
        </div>
      </section>
      <div className="level-group">
        {['初次上手', '相位与概率', '并行与联动'].map((group, k) => (
          <section key={group}>
            <div className="s-between">
              <h2>
                <Target size={17} />
                {group}
              </h2>
              <small>{wins.slice(k * 4, k * 4 + 4).filter(Boolean).length} / 4</small>
            </div>
            <div className="level-grid">
              {puzzles.slice(k * 4, k * 4 + 4).map((p, j) => {
                const i = k * 4 + j,
                  win = wins[i],
                  active = i === level
                return (
                  <article
                    key={i}
                    className={'s-card level-card stagger-in' + (active ? ' selected' : '')}
                    style={{ '--stagger-i': j } as CSSProperties}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button, a')) return
                      start(i)
                    }}
                  >
                    <button className="level-enter" onClick={() => start(i)}>
                      <span className="s-between">
                        <b>
                          {number(i)}　{p.title}
                        </b>
                        <ChevronRight size={17} />
                      </span>
                      <Motif index={i} />
                      <span className="level-text">{p.brief}</span>
                      <span className="s-inline wrap">
                        <Tag kind="gray">
                          {p.start.n} 轨 · ≤ {p.gates} 个门
                        </Tag>
                        {active ? (
                          <Tag>进行中</Tag>
                        ) : paused(i) ? (
                          <Tag kind="amber">继续草稿</Tag>
                        ) : win ? (
                          <Tag kind="teal">
                            <Check size={12} />
                            {labels[win.help]}
                          </Tag>
                        ) : (
                          <span className="level-label">开始</span>
                        )}
                      </span>
                    </button>
                    {win && (
                      <button className="s-link level-review" onClick={() => r.loadFree(win.score)}>
                        <Award size={14} />
                        回看最佳谱面 · {win.score.notes.length} 个门
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      <small>
        虚线和缩略图对应理想概率，目标相位需另看指针。验收检验初态为全零时制备出的量子态，忽略整体相位。每关优先保留较少辅助的解，其次保留门数较少的解。
        {total
          ? '独立完成 ' + pct(wins.filter((x) => x?.help === 0).length / puzzles.length, 0) + '。'
          : ''}
      </small>
    </div>
  )
}
