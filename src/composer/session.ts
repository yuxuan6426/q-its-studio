import type { Round } from '../ai/review.ts'
import { PersonalError, suggest } from '../ai/session.ts'
import { pollDelay } from '../lab/simulators.ts'
import { readTimer } from '../lab/poll.ts'
import { useEffect, useRef, useState } from 'react'
import { createLocalSessionStore } from '../infra/localSessionStore.ts'
import { exact, integer, shotsList, type Noise } from '../lab/engine.ts'
import { mayRecover, remember, validTickets, type Ticket } from '../lab/recovery.ts'
import { id, isId, messages, platforms, type ErrorCode } from '../lab/runs.ts'
import type { StudioState } from '../lab/workspace.ts'
import { asKey, validScore, type Score } from './score.ts'
import {
  answerFor,
  badge,
  blankTrail,
  changeLevel,
  puzzles,
  solve,
  validTrail,
  type Trail,
} from './puzzles.ts'
import { tableInput } from './branches.ts'
import { checkShape, isSketch, type Sketch } from './distribution.ts'
import { isMix, settingsFrom, validSettings, type Snapshot, type Settings } from './project.ts'
import type { Mix } from './music.ts'
import { starter, standard, type Limits } from './targets.ts'
import { processOverlap } from './wave.ts'
import { isCodeRequest, readoutChanges } from './requests.ts'
import { constraints, draftReference, plan, validAsk, type Ask, type Suggestion } from './copilot.ts'
import { bare, compileDirect, rankPrograms, verify, type Verified } from './compiler.ts'
import {
  localRun,
  validRecord,
  validRun,
  verifiedRun,
  type PageRun,
  type RecordRun,
  type RunRequest,
} from './records.ts'

export type CompareSource = {
  a: Score
  b?: Score
  signCase?: number
  origin: 'score' | 'book' | 'assistant' | 'study' | 'sweep' | 'rotation' | 'truth' | 'omit'
}
export const rollKey = 'qits.roll.1'
const maxRuns = 40,
  maxVersions = 20
type Version = Snapshot & { id: string; at: string; name: string }
export type RestorePoint = { id: string; at: string; score: Score; settings: Settings }
export type Roll = {
  history?: RestorePoint[]
  tickets?: Ticket<RunRequest>[]
  objective?: Sketch | null
  score: Score
  trail: Trail
  versions: Version[]
  rows: PageRun[]
  pending: RunRequest | null
  shots: number
  bpm: number
  muted: boolean
  mix?: Mix
}
type Turn = {
  id: string
  question: string
  history: string[]
  answer: Suggestion
  before: Score
  run?: RecordRun
  checkId?: string
  auto: boolean
  proposals?: Verified[]
  notice?: string
  rounds?: Round[]
}
const clean = (): Roll => ({
  objective: null,
  score: starter(),
  trail: blankTrail(),
  versions: [],
  rows: [],
  pending: null,
  shots: 512,
  bpm: 104,
  muted: false,
  mix: 'blend',
})
function validRoll(v: unknown): v is Roll {
  const columns = ['score', 'versions', 'rows', 'pending', 'shots', 'bpm', 'muted']
  if (v && typeof v === 'object' && 'history' in v) {
    const list = v.history
    if (
      !Array.isArray(list) ||
      list.length > 5 ||
      ![...list].every(
        (x) =>
          exact(x, ['id', 'at', 'score', 'settings']) &&
          isId(x.id) &&
          validScore(x.score, true) &&
          validSettings(x.settings) &&
          typeof x.at === 'string' &&
          x.at.length === 24 &&
          Number.isFinite(Date.parse(x.at)),
      ) ||
      new Set(list.map((x) => x.id)).size !== list.length
    )
      return false
    columns.push('history')
  }
  if (v && typeof v === 'object' && 'tickets' in v) {
    if (!validTickets(v.tickets, true)) return false
    columns.push('tickets')
  }
  return (
    (exact(v, columns) ||
      ((exact(v, [...columns, 'trail']) ||
        ((exact(v, [...columns, 'trail', 'objective']) ||
          (exact(v, [...columns, 'trail', 'objective', 'mix']) && isMix(v.mix))) &&
          (v.objective === null || isSketch(v.objective)))) &&
        validTrail(v.trail))) &&
    validScore(v.score, true) &&
    integer(v.bpm, 48, 180) &&
    typeof v.muted === 'boolean' &&
    typeof v.shots === 'number' &&
    shotsList.includes(v.shots) &&
    Array.isArray(v.versions) &&
    v.versions.length <= maxVersions &&
    v.versions.every(
      (x) =>
        (exact(x, ['id', 'at', 'score', 'name']) ||
          (exact(x, ['id', 'at', 'score', 'name', 'settings']) && validSettings(x.settings))) &&
        isId(x.id) &&
        typeof x.at === 'string' &&
        x.at.length === 24 &&
        Number.isFinite(Date.parse(x.at)) &&
        validScore(x.score, true) &&
        typeof x.name === 'string' &&
        x.name.length <= 60,
    ) &&
    Array.isArray(v.rows) &&
    v.rows.length <= maxRuns &&
    v.rows.every(
      (x) =>
        exact(x, ['r', 'note', 'imported']) &&
        validRecord(x.r) &&
        typeof x.imported === 'boolean' &&
        typeof x.note === 'string' &&
        x.note.length <= 1800,
    ) &&
    new Set(v.rows.map((x) => x.r.id)).size === v.rows.length &&
    new Set(v.versions.map((x) => x.id)).size === v.versions.length &&
    (v.pending === null || validRun(v.pending))
  )
}
const cache = createLocalSessionStore(validRoll, () => {
  const storage = window.localStorage
  const k = (s: string) => rollKey + (s.endsWith('.backup') ? '.backup' : '')
  return { getItem: (key) => storage.getItem(k(key)), setItem: (key, v) => storage.setItem(k(key), v) }
})
export async function buildPrograms(
  score: Score,
  priority: Limits['priority'],
  signal?: AbortSignal,
  browserOnly = false,
) {
  const instant = () => verify(score, compileDirect(score))
  if (browserOnly || import.meta.env.DEV || !navigator.onLine) return [instant()]
  try {
    const base = AbortSignal.timeout(42000)
    const res = await fetch('/api/compile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score, priority }),
      signal: signal ? AbortSignal.any([signal, base]) : base,
    })
    const { programs } = await res.json()
    if (Array.isArray(programs) && programs.length && programs.length <= 4) {
      return rankPrograms(
        programs.map((p) => verify(score, bare(p))),
        priority,
      )
    }
  } catch {
    /* No local service. The browser compiler is independent. */
  }
  return [instant()]
}
export function useRoll(s: StudioState) {
  const [loaded] = useState(() => cache.load())
  const [data, setData] = useState<Roll>(() => ({ ...clean(), ...loaded.payload })),
    ref = useRef(data)
  const [status, setStatus] = useState(loaded.status)
  const blocked = !['loaded', 'empty', 'saved', 'recovered-backup'].includes(status)
  const [past, setPast] = useState<Snapshot[]>([]),
    [future, setFuture] = useState<Snapshot[]>([])
  const freeHistory = useRef<{ past: Snapshot[]; future: Snapshot[] }>({ past: [], future: [] })
  const [turns, setTurns] = useState<Turn[]>([]),
    [progress, setProgress] = useState<Round[]>([]),
    [busy, setBusy] = useState(false)
  const [limits, limit] = useState<Limits>(standard)
  const [compilation, programs] = useState<{ key: string; list: Verified[] }>()
  const [stage, stageName] = useState(''),
    [error, warn] = useState('')
  const [focus, inspect] = useState('')
  const [contrast, chooseContrast] = useState<CompareSource>()
  const [paired, showPair] = useState<[string, string]>()
  const [cleared, mark] = useState('')
  const trail = data.trail,
    mission = trail.level === null ? null : puzzles[trail.level]
  const [last, highlight] = useState<string>(loaded.payload?.rows[0]?.r.id ?? '')
  const active = useRef<AbortController | null>(null),
    sending = useRef(false)
  useEffect(() => {
    cancel()
    setTurns([])
  }, [s.modelChoice.revision])
  const muted = useRef(data.muted)
  const latest = ref.current.rows.find((e) => e.r.id === last)
  const versions = data.versions
  const candidates = compilation?.key === asKey(data.score) ? compilation.list : undefined
  useEffect(() => {
    const listener = (e: StorageEvent) => {
      if (!e.key || e.key === rollKey) setStatus('conflict')
    }
    window.addEventListener('storage', listener)
    return () => {
      active.current?.abort()
      window.removeEventListener('storage', listener)
    }
  }, [])
  function update(props: Partial<Roll>) {
    const next = { ...ref.current, ...props }
    ref.current = next
    setData(next)
    const status = cache.save(next).status
    setStatus(status)
    return status === 'saved'
  }
  function snapshot(settings: boolean): Snapshot {
    return { score: ref.current.score, ...(settings ? { settings: settingsFrom(ref.current) } : {}) }
  }
  function edit(score: Score, settings?: Settings, archive = false) {
    if (!validScore(score, true)) {
      warn('这次改动无法放入谱面。请检查轨数、拍数和联动门。')
      return
    }
    const prev = ref.current.score
    if (
      asKey(prev) === asKey(score) &&
      prev.steps === score.steps &&
      (!settings || JSON.stringify(settings) === JSON.stringify(settingsFrom(ref.current)))
    )
      return
    warn('')
    const previous = snapshot(!!settings)
    setPast((list) => [previous, ...list].slice(0, 65))
    setFuture([])
    if (archive && ref.current.trail.level === null) {
      const point = {
        id: id(),
        at: new Date().toISOString(),
        score: prev,
        settings: settingsFrom(ref.current),
      }
      const history = [
        point,
        ...(ref.current.history ?? []).filter(
          (x) =>
            x.score.steps !== prev.steps ||
            asKey(x.score) !== asKey(prev) ||
            JSON.stringify(x.settings) !== JSON.stringify(point.settings),
        ),
      ].slice(0, 5)
      update({ score, ...settings, history })
    } else update({ score, ...settings })
  }
  function undo(redo = false) {
    const list = redo ? future : past
    if (!list.length) return
    const previous = snapshot(!!list[0].settings)
    ;(redo ? setPast : setFuture)((a) => [previous, ...a])
    ;(redo ? setFuture : setPast)(list.slice(1))
    warn('')
    update({ score: list[0].score, ...list[0].settings })
  }
  function begin(level: number | null) {
    const before = ref.current,
      task = before.trail
    if (level !== null && !puzzles[level]) return
    if (task.level === null && level !== null) freeHistory.current = { past, future }
    const next = changeLevel(
      task,
      before.score,
      settingsFrom(before),
      level,
      asKey(before.score) === cleared,
    )
    cancel()
    setPast(level === null ? freeHistory.current.past : [])
    setFuture(level === null ? freeHistory.current.future : [])
    warn('')
    mark('')
    update(next)
    s.go('play')
    requestAnimationFrame(() => s.main.current?.querySelector<HTMLElement>('h1')?.focus())
  }
  function loadFree(score: Score, objective: Sketch | null = null) {
    const task = ref.current.trail
    if (task.level !== null) begin(null)
    else cancel()
    edit(score, { ...settingsFrom(ref.current), objective }, true)
    highlight('')
    s.go('play')
    if (task.level !== null) s.notify('已回到自由编排。闯关进度保留在推理挑战里，撤销可恢复自由原稿。')
  }
  function assist(kind: 'hint' | 'answer' | 'agent') {
    const current = ref.current.trail
    if (current.level === null) return
    const help = kind === 'hint' ? Math.max(current.help, 1) : 2
    update({
      trail: {
        ...current,
        help,
        hints: kind === 'hint' ? Math.min(2, current.hints + 1) : current.hints,
      },
    })
    if (kind === 'answer') {
      cancel()
      edit(answerFor(puzzles[current.level]))
    }
  }
  function adopt(score: Score, settings?: Settings, archive = false) {
    assist('agent')
    edit(score, settings, archive)
  }
  function finish() {
    const { trail, score } = ref.current
    if (trail.level === null || !solve(puzzles[trail.level], score).passed) return
    if (!local(score)) return
    update({ trail: badge(trail, score) })
    mark(asKey(score))
  }
  function pin(title: string, score = ref.current.score) {
    if (ref.current.versions.length >= maxVersions) {
      warn('已保存 20 份作品。请先导出并移除一份作品。')
      return false
    }
    const v = {
      id: id(),
      at: new Date().toISOString(),
      name: title.trim().slice(0, 60) || '未命名作品',
      score,
      settings: settingsFrom(ref.current),
    }
    const ok = update({ versions: [v, ...ref.current.versions] })
    s.notify(ok ? '已存入作品架。' : '作品暂存在本页，请及时导出。')
    return true
  }
  function add(r: RecordRun, imported = false, ticket?: string) {
    if (!validRecord(r, true)) throw Error('记录未通过复算。')
    const before = ref.current
    const next = [{ r, imported, note: '' }, ...before.rows.filter((x) => x.r.id !== r.id)].slice(
      0,
      maxRuns,
    )
    update({
      rows: next,
      ...(ticket && before.tickets
        ? { tickets: before.tickets.filter((t) => t.request.id !== ticket) }
        : {}),
      ...(before.pending?.id === r.id ? { pending: null } : {}),
    })
    highlight(r.id)
  }
  function journalPair(a: RecordRun, b: RecordRun) {
    if (
      blocked ||
      a.id === b.id ||
      a.backend !== 'local' ||
      b.backend !== 'local' ||
      a.score.n !== b.score.n ||
      a.score.axes.join() !== b.score.axes.join() ||
      !validRecord(a, true) ||
      !validRecord(b, true)
    )
      return false
    const rows = [
      { r: a, note: '选基对照 · A', imported: false },
      { r: b, note: '选基对照 · B', imported: false },
      ...ref.current.rows.filter((x) => x.r.id !== a.id && x.r.id !== b.id),
    ].slice(0, maxRuns)
    if (!update({ rows })) return false
    inspect(a.id)
    showPair([a.id, b.id])
    chooseContrast(undefined)
    s.go('book', 'scores')
    return true
  }
  function local(score = ref.current.score, program?: Verified, noise: Noise = [0, 0], seed?: number) {
    if (!validScore(score)) {
      warn('还少一个联动目标。可再点一轨或点「调优并试跑」。')
      return
    }
    const p =
      program ??
      (compilation?.key === asKey(score) ? compilation.list[0] : undefined) ??
      verify(score, compileDirect(score))
    const r = localRun(score, p, ref.current.shots, noise, seed)
    warn('')
    add(r)
    return r
  }
  function checkAnswer(turnId: string) {
    const turn = turns.find((t) => t.id === turnId)
    const obs = turn?.answer.observation
    if (!turn || !obs || active.current) return
    const sample = local({ ...turn.before, axes: obs.axes })
    if (sample) setTurns((log) => log.map((t) => (t.id === turnId ? { ...t, checkId: sample.id } : t)))
  }
  function cancel() {
    active.current?.abort()
    active.current = null
    setBusy(false)
  }
  function applyTurn(turn: Turn) {
    const draft = turn.answer.score
    if (!draft || !validScore(draft) || !turn.proposals?.length || active.current) return
    const conflicts = constraints(draft, limits)
    if (
      (limits.keep || (turn.answer.limits.keep && turn.answer.intent !== 'keep')) &&
      processOverlap(ref.current.score, draft) < 1 - 1e-10
    )
      conflicts.push('原线路的逻辑变换或读出已锁定')
    if (conflicts.length) {
      warn('当前约束不允许采用这份草稿。' + conflicts.join('，') + '。')
      return
    }
    const list = turn.proposals
    adopt(draft)
    programs({ key: asKey(draft), list })
    const run = local(draft, list[0])
    setTurns((log) => log.map((t) => (t === turn ? { ...t, run, auto: true } : t)))
    if (run) s.notify('已采用新稿，并按本地理想分布试跑 ' + run.shots + ' 次。')
    return true
  }
  async function ask(request: string, mode: Ask['mode'], base?: Turn, retry = false) {
    const follows =
      !!readoutChanges(request) ||
      /(?:[XYZ]\s*基|改测|[XYZ]\s*读出|Q\d+\s*[=:：]\s*[XYZ]|等权|等概率|重排|顺序|排序|排列|同相|第[一二两三四五六七八九十零\d]+(?:个|项|支)|权重|保持比例|按原比例|测[XYZ]|读出|前者|后者|再加|继续|保持之前|其他要求|其余条件|改[为成到回]|调整到|相位|比例|^\s*\d+\s*[:：比])/i.test(
        request,
      )
    const fresh =
      /(?:GHZ|贝尔|Bell|W\s*态|簇态|均匀|猫态|全一|全零|[01]{2,}\s*(?:和|与|，|、)\s*[01]{2,})/i.test(
        request,
      )
    const carry =
      follows &&
      (!fresh ||
        /重排|顺序|排序|排列|(?:权重|比例|相位|相角|读出)(?:保持)?不变|保持相位|要求不变|保持.{0,4}(?:约束|限制)|之前的限制/.test(
          request,
        ))
    const adopted =
      mode === 'draft' && carry
        ? turns.findLast(
            (t) =>
              t.run &&
              t.answer.intent !== 'keep' &&
              t.answer.score &&
              asKey(t.answer.score) === asKey(ref.current.score),
          )
        : undefined
    const parent = mode === 'draft' ? (base ?? adopted) : undefined
    const before = parent?.answer.score ?? ref.current.score
    const reference = parent ? draftReference(parent.answer) : undefined
    const history = parent
      ? [...parent.history, parent.question].filter((q) => !isCodeRequest(q) && !tableInput(q)).slice(-3)
      : turns
          .filter((t) => !isCodeRequest(t.question) && !tableInput(t.question))
          .slice(-3)
          .map((x) => x.question)
    const q: Ask = { request, mode, score: before, limits, history, ...(reference ? { reference } : {}) }
    if (!validAsk(q)) {
      warn('请输入最多 480 字的实验需求，不要包含身份信息、链接或凭据。')
      return
    }
    if (active.current) return
    if (ref.current.trail.level !== null) assist(mode === 'hint' ? 'hint' : 'agent')
    const ctrl = new AbortController()
    active.current = ctrl
    warn('')
    setBusy(true)
    const rounds: Round[] = []
    setProgress([])
    let serviceNotice = ''
    const server = async () => {
      if (!s.caps.model || !navigator.onLine || isCodeRequest(request) || tableInput(request)) return
      try {
        return await suggest(
          q,
          AbortSignal.any([ctrl.signal, AbortSignal.timeout(27000)]),
          retry,
          (round) => {
            if (active.current === ctrl && !ctrl.signal.aborted) {
              rounds.push(round)
              setProgress([...rounds])
            }
          },
        )
      } catch (error) {
        if (error instanceof PersonalError) serviceNotice = error.message
      } finally {
        if (s.caps.public && s.modelChoice.mode === 'shared') s.refresh()
      }
    }
    try {
      const turnId = id(),
        message = server()
      let result = plan(q),
        run: RecordRun | undefined,
        auto = false,
        proposals: Verified[] | undefined
      let notice = ''
      async function compareShape(sketch: Sketch) {
        if (s.browserCompiler || !s.caps.qiskit || !navigator.onLine || ctrl.signal.aborted) return
        try {
          const response = await fetch('/api/prepare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(sketch),
            signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(20000)]),
          })
          if (!response.ok) return
          const { score } = await response.json()
          if (validScore(score) && checkShape(score, sketch).match) return score
        } catch {
          /* Offline decomposition is available independently. */
        }
      }
      const prepared = result.branches ? compareShape(result.branches.shape) : null
      const preview =
        mode === 'tune' && result.score
          ? buildPrograms(result.score, limits.priority, ctrl.signal, s.browserCompiler)
          : null
      if (mode === 'tune' && result.score) {
        // A deterministic equivalent edit can already be tried while the model
        // explains it. Late assistant responses never replace a later edit.
        edit(result.score)
        auto = true
        run = local(result.score)
        // The local measurement is already complete. Keep its paired result
        // visible and usable even when compilation is slow or gets cancelled.
        const first: Turn = { id: turnId, question: request, answer: result, before, run, auto, history }
        setTurns((a) => [...a.slice(-15), first])
      }
      const response = await message
      const idea = response?.idea
      if (ctrl.signal.aborted) return
      if (idea) {
        const remote = plan(q, idea)
        if (auto && result.score && (!remote.score || asKey(remote.score) !== asKey(result.score))) {
          notice = '保留已试跑的本地结果，模型候选与这次的门序不一致。'
        } else if (mode === 'draft' && remote.reason && result.score) {
          notice = '大模型的候选未通过本地约束，以下保留可复算的本地草稿。'
        } else if (
          mode === 'draft' &&
          !remote.score &&
          result.score &&
          (result.intent === 'circuit' || (result.intent === 'target' && !remote.reason))
        ) {
          notice = '已按明确的编辑指令或目标生成本地草稿。'
        } else result = remote
      } else if (s.caps.model && navigator.onLine && !isCodeRequest(request) && !tableInput(request))
        notice = serviceNotice
          ? serviceNotice + ' 本轮使用本地规则。'
          : '本轮未取得可复核的大模型建议，使用本地规则。'
      if (rounds.length && response?.trace.includes('budget'))
        notice = '追加额度不足，已停止修正。' + notice
      if (
        !rounds.length &&
        response?.trace.length &&
        (response.trace.length > 1 || response.trace[0] !== 'passed')
      ) {
        const { labels } = await import('../ai/review.ts')
        const details = response.trace.map((step) => labels[step]).join(' → ')
        notice = response.trace.includes('local')
          ? details + '。已保留本地草稿。'
          : [details, notice].filter(Boolean).join('。')
      }
      if (result.branches) {
        const other = await (prepared ?? compareShape(result.branches.shape))
        if (ctrl.signal.aborted) return
        if (other && checkShape(other, result.branches.shape).match) {
          result = plan(q, result.source === 'model' ? idea : undefined, other)
        }
        if (idea && result.source === 'local' && !notice) notice = '已采用按原顺序复核的本地目标表。'
      }
      if (result.score) {
        const list = await (preview ??
          buildPrograms(result.score, result.limits.priority, ctrl.signal, s.browserCompiler))
        if (ctrl.signal.aborted) return
        const key = asKey(result.score)
        proposals = list
        if (auto && asKey(ref.current.score) === key) programs({ key, list })
      }
      if (!ctrl.signal.aborted) {
        const turn: Turn = {
          id: turnId,
          question: request,
          answer: result,
          before,
          run,
          auto,
          proposals,
          notice,
          rounds,
          history,
        }
        setTurns((a) => (auto ? a.map((t) => (t.id === turnId ? turn : t)) : [...a.slice(-15), turn]))
      }
    } catch {
      if (!ctrl.signal.aborted) warn('未能完成本轮复算。可以保留当前谱面，再试一次。')
    } finally {
      if (active.current === ctrl) {
        active.current = null
        setBusy(false)
      }
    }
  }
  function unresolved(request: RunRequest, code: ErrorCode) {
    const archive = request.backend === 'tianyan176' && mayRecover(code)
    update({ pending: null, ...(archive ? { tickets: remember(ref.current.tickets, request) } : {}) })
    stageName('')
    warn(
      (messages[code] ?? messages.uncertain) +
        (archive ? ' 已把线路和读出设置转入实验簿的「天衍补录」。' : ''),
    )
  }
  async function launch(request: RunRequest) {
    if (sending.current || ref.current.pending || s.w.pending || blocked || !verifiedRun(request))
      return false
    warn('')
    sending.current = true
    stageName('等待提交回执')
    if (!update({ pending: request })) {
      update({ pending: null })
      stageName('')
      sending.current = false
      warn('无法安全保存任务回执，未发出提交。')
      return false
    }
    try {
      const r = await fetch('/api/perform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(18000),
      })
      const m = await r.json()
      if (m.error && !m.id) {
        unresolved(request, m.error as ErrorCode)
        return false
      }
    } catch {
      stageName('正在检查平台回执')
    } finally {
      sending.current = false
      s.refresh()
    }
    return true
  }
  useEffect(() => {
    const request = data.pending
    if (!request) return
    let off = false,
      absent = 0
    let waitMs = 2800
    const timer = readTimer(check)
    const again = (delay = waitMs) => timer.after(delay)
    async function check() {
      if (!request || off) return
      if (sending.current) {
        again(750)
        return
      }
      try {
        const response = await fetch('/api/jobs/' + request.id, {
          cache: 'no-store',
          signal: AbortSignal.timeout(6500),
        })
        const result = await response.json()
        if (off) return
        if (result.at) waitMs = pollDelay(result.at, 2800)
        if (result.error === 'missing' && absent++ < 2) {
          again(1400)
          return
        }
        if (result.error || result.stage === 'failed') {
          unresolved(request, (result.error ?? 'uncertain') as ErrorCode)
          s.refresh()
          return
        }
        if (result.id === request.id && result.stage === 'completed') {
          const v = { ...request, at: result.at, raw: result.counts, seed: null }
          if (!validRecord(v, true)) {
            unresolved(request, 'readout')
            return
          }
          add(v)
          stageName('')
          s.refresh()
          s.notify(platforms[v.backend] + ' 回读完成，已加入编排记录。')
          return
        }
        stageName(
          result.stage === 'waiting'
            ? '平台执行中'
            : result.stage === 'submitting'
              ? '正在提交'
              : '检查设备',
        )
      } catch {
        if (off) return
        stageName('正在重连原任务')
        waitMs = Math.min(60000, waitMs * 2)
      }
      again()
    }
    again(460)
    return () => {
      off = true
      timer.close()
    }
  }, [data.pending])
  return {
    trail,
    mission,
    begin,
    loadFree,
    assist,
    adopt,
    finish,
    cleared: !!mission && asKey(data.score) === cleared,
    data,
    versions,
    pin,
    update,
    status,
    blocked,
    edit,
    undo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    candidates,
    programs,
    stage,
    launch,
    error,
    warn,
    add,
    local,
    latest,
    highlight,
    muted,
    contrast,
    chooseContrast,
    journalPair,
    paired,
    showPair,
    limits,
    limit,
    turns,
    progress,
    siteCaps: s.siteCaps,
    modelChoice: s.modelChoice,
    refresh: s.refresh,
    busy,
    ask,
    applyTurn,
    checkAnswer,
    cancel,
    forget: () => {
      cancel()
      setTurns([])
    },
    inspect,
    focus,
  }
}
export type RollState = ReturnType<typeof useRoll>
