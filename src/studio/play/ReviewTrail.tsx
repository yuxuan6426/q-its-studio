import { Check, ChevronDown, RotateCcw, CircleHelp } from 'lucide-react'
import { labels, type Round } from '../../ai/review.ts'
import { diffScores } from '../../composer/scoreDiff.ts'
import type { Score } from '../../composer/score.ts'
import { textScore } from '../../composer/text.ts'
import { state, probabilityEntries } from '../../composer/wave.ts'
import type { RollState } from '../../composer/session.ts'
import { memo } from 'react'

type Turn = RollState['turns'][number]
const sources = {
  circuit: '模型门序',
  target: '模型目标 · 本地合成',
  branches: '模型分支 · 本地合成',
  answer: '文字答复',
  unknown: '模型回复',
}
function Delta({ before, score }: { before: Score; score: Score }) {
  const d = diffScores(before, score)
  const peaks = probabilityEntries(state(score, false))
    .filter((p) => p.p > 1e-10)
    .sort((a, b) => b.p - a.p)
  return (
    <>
      <div className="rt-diff">
        {before.n !== score.n && (
          <span>
            {before.n} → {score.n} 轨
          </span>
        )}
        {d.chips.map((x, i) => (
          <span key={i} data-change={x.kind}>
            {x.text}
          </span>
        ))}
        {!d.chips.length && before.n === score.n && '门序与读出未变'}
      </div>
      <div className="rt-caption">测量前 · 相位以 {peaks[0]?.name} 为基准</div>
      {peaks.slice(0, 6).map((x) => (
        <div className="rt-bar" key={x.name}>
          <code>{x.name}</code>
          <meter aria-label={x.name + ' 的概率'} min={0} max={1} value={Math.min(1, x.p)} />
          <span>{+(100 * x.p).toFixed(2)}%</span>
          <span>{+(((x.phase - peaks[0].phase + 540) % 360) - 180).toFixed(2)}°</span>
        </div>
      ))}
      {peaks.length > 6 && <div>另有 {peaks.length - 6} 项</div>}
      <details>
        <summary>完整门序与读出</summary>
        <pre>{textScore(score)}</pre>
      </details>
    </>
  )
}
function Row({ r, n, prior, base }: { r: Round; n: number; prior: Score; base: string }) {
  const ok = r.step === 'passed' || r.step === 'local'
  const clarify = ok && !r.score
  const d = r.score ? diffScores(prior, r.score) : null
  return (
    <li data-state={clarify ? 'neutral' : ok ? 'ok' : 'retry'}>
      <span className="rt-mark">{clarify ? <CircleHelp /> : ok ? <Check /> : <RotateCcw />}</span>
      <div>
        <b>
          第 {n} 轮 ·{' '}
          {clarify ? '需确认需求' : r.step === 'local' ? '候选通过，保留更优本地稿' : labels[r.step]}
        </b>
        <div>{sources[r.kind]}</div>
        {ok && r.score && (
          <div className="rt-hint">
            {r.score.notes.length} 个门 · {[...r.score.axes].reverse().join('')} 读出 · 已复核编译等价性
          </div>
        )}
        {r.hint && <div className="rt-hint">{r.hint}</div>}
        {r.score && d && (
          <details>
            <summary>
              对比{base} · 新增 {d.added.length}　修改 {d.modified.length + d.axisChanges.length}　移除{' '}
              {d.removed.length}
            </summary>
            <Delta before={prior} score={r.score} />
          </details>
        )}
      </div>
    </li>
  )
}
export const ReviewTrail = memo(function ReviewTrail({ turn }: { turn: Turn }) {
  const rounds = turn.rounds
  if (!rounds?.length) return null
  let prior = turn.before,
    base = '原稿'
  const final = turn.answer.score,
    program = turn.proposals?.[0]
  const fallback = turn.answer.source !== 'model'
  return (
    <section className="rt-box" aria-label="逐轮校验">
      <details open={rounds.length > 1 || rounds[0].step !== 'passed'}>
        <summary>
          <ChevronDown size={15} />
          改稿记录 · {rounds.length} 轮
          <span>{turn.run ? '本地已试跑' : program ? '编译通过' : '待确认'}</span>
        </summary>
        <ol>
          {rounds.map((r, i) => {
            const item = <Row key={i} r={r} n={i + 1} prior={prior} base={base} />
            if (r.score) {
              prior = r.score
              base = '第 ' + (i + 1) + ' 轮'
            }
            return item
          })}
        </ol>
        <div className="rt-final">
          <b>{final ? (fallback ? '本地方案' : '最终草稿') : '未生成可执行草稿'}</b>
          {final && program && (
            <div>
              {final.notes.length} 个逻辑门 → {program.size} 个原生门 · 深度 {program.depth}
              <br />
              等价误差 {program.error.toExponential(1)}
            </div>
          )}
          {final && (fallback || !rounds.at(-1)?.score || textScore(final) !== textScore(prior)) && (
            <details>
              <summary>最终门序与{base}对比</summary>
              <Delta before={prior} score={final} />
            </details>
          )}
          {turn.run ? (
            <div>已按本地理想分布采样 {turn.run.shots} 次</div>
          ) : program ? (
            <div>采用后本地试跑，天衍任务需另行提交。</div>
          ) : null}
        </div>
      </details>
    </section>
  )
})
export function LiveReview({ rounds }: { rounds: Round[] }) {
  return rounds.length ? (
    <div className="rt-live">
      {rounds.map((r, i) => (
        <div key={i}>
          第 {i + 1} 轮 · {labels[r.step]}
          {r.score ? ' · ' + r.score.notes.length + ' 门' : ''}
        </div>
      ))}
    </div>
  ) : null
}
