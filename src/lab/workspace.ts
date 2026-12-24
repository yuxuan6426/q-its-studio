import { useModel } from '../ai/session.ts'
import { pollDelay } from './simulators.ts'
import { readTimer, reconnectDelays } from './poll.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createLocalSessionStore, type LocalSessionStatus } from '../infra/localSessionStore.ts'
import {
  axesName,
  bell,
  exact,
  integer,
  isCounts,
  isNoise,
  shotsList,
  validDesign,
  type Design,
  type Noise,
  type Pair,
} from './engine.ts'
import { mayRecover, remember, validTickets, type Ticket } from './recovery.ts'
import {
  id,
  simulate,
  validSpec,
  validCapabilities,
  validTrial,
  platforms,
  messages,
  type Trial,
  type Capabilities,
  type JobSpec,
  type Job,
  type Spec,
} from './runs.ts'
import { goals, grade, validGame, newGame, play, mysteries, type Game } from './challenges.ts'
import { libraryRows } from './stability.ts'
import { countId } from './evidence.ts'
export const bookKey = 'qits.studio.2'
const maxTrials = 80
export type Page = 'play' | 'studio' | 'research' | 'quest' | 'book'
export type Result = { t: Trial; imported: boolean; note: string; forecast: number | null }
export type Workspace = {
  tickets?: Ticket<JobSpec>[]
  d: Design
  shots: number
  noise: Noise
  rows: Result[]
  seen: string
  game: Game
  wins: number[]
  solved: (Design | null)[]
  quest: number | null
  pending: { request: JobSpec; forecast: number | null; view: string } | null
}
const initial = (): Workspace => ({
  d: bell(0),
  shots: 512,
  noise: [0, 0],
  rows: [],
  seen: '20-26:pair:bell.0.XX',
  game: newGame(),
  wins: [],
  solved: goals.map(() => null),
  quest: null,
  pending: null,
})
const forecastOK = (x: unknown) => x === null || integer(x, 0, 100)
const validResult = (x: unknown): x is Result =>
  exact(x, ['t', 'imported', 'note', 'forecast']) &&
  validTrial(x.t) &&
  typeof x.imported === 'boolean' &&
  typeof x.note === 'string' &&
  x.note.length <= 1800 &&
  forecastOK(x.forecast)
export function isWorkspace(v: unknown): v is Workspace {
  const keys = ['d', 'shots', 'noise', 'rows', 'seen', 'game', 'wins', 'solved', 'quest', 'pending']
  if (v && typeof v === 'object' && 'tickets' in v) {
    if (!validTickets(v.tickets, false)) return false
    keys.push('tickets')
  }
  return (
    exact(v, keys) &&
    validDesign(v.d) &&
    typeof v.shots === 'number' &&
    shotsList.includes(v.shots) &&
    isNoise(v.noise) &&
    typeof v.seen === 'string' &&
    v.seen.length <= 100 &&
    Array.isArray(v.rows) &&
    v.rows.length <= maxTrials &&
    v.rows.every(validResult) &&
    new Set(v.rows.map((r) => r.t.id)).size === v.rows.length &&
    validGame(v.game) &&
    Array.isArray(v.wins) &&
    v.wins.length <= mysteries.length &&
    new Set(v.wins).size === v.wins.length &&
    v.wins.every((x) => integer(x, 0, mysteries.length - 1)) &&
    Array.isArray(v.solved) &&
    v.solved.length === goals.length &&
    v.solved.every((d, i) => d === null || (validDesign(d) && grade(i, d).correct)) &&
    (v.quest === null || integer(v.quest, 0, goals.length - 1)) &&
    (v.pending === null ||
      (exact(v.pending, ['request', 'forecast', 'view']) &&
        typeof v.pending.view === 'string' &&
        v.pending.view.length < 2048 &&
        validSpec(v.pending.request, false) &&
        forecastOK(v.pending.forecast)))
  )
}
function provider() {
  const storage = window.localStorage
  const slot = (k: string) => (k.endsWith('.backup') ? bookKey + '.backup' : bookKey)
  return {
    getItem: (k: string) => storage.getItem(slot(k)),
    setItem: (k: string, v: string) => storage.setItem(slot(k), v),
  }
}
const store = createLocalSessionStore(isWorkspace, provider)
const zero: Capabilities = {
  cloud: false,
  model: false,
  hardware: false,
  simLeft: 0,
  ceiling: 0,
  remaining: 0,
}
function pageFor(): Page {
  const v = location.hash.split('/')[0].slice(1)
  return v === 'studio' || v === 'research' || v === 'quest' || v === 'book' ? v : 'play'
}
export function filename(d: Design) {
  return axesName(d.axes).replaceAll(' / ', '-').replaceAll('°', 'd')
}

const viewKey = (v: Workspace) => JSON.stringify([v.d, v.shots, v.noise, v.seen, v.quest])
export function useStudio() {
  const [loaded] = useState(() => store.load())
  const [w, update] = useState<Workspace>(() => loaded.payload ?? initial())
  const ref = useRef(w)
  const [status, setStatus] = useState<LocalSessionStatus>(loaded.status)
  const [page, setPage] = useState(pageFor),
    [siteCaps, setCaps] = useState(zero)
  const modelChoice = useModel()
  const caps = {
    ...siteCaps,
    compiler: modelChoice.mode === 'shared' && siteCaps.compiler,
    qiskit: modelChoice.mode === 'shared' && siteCaps.qiskit,
    model:
      modelChoice.mode === 'personal'
        ? navigator.onLine
        : modelChoice.mode === 'shared' && siteCaps.model,
  }
  const [navigation, nextNavigation] = useState(0)
  const [pairFocus, focusPair] = useState('')
  const [route, setRoute] = useState(location.hash.split('/')[1] ?? '')
  const [note, notify] = useState(''),
    [stage, setStage] = useState(''),
    [failure, setFailure] = useState('')
  const [past, setPast] = useState<Design[]>([]),
    [future, setFuture] = useState<Design[]>([])
  const [forecast, predict] = useState<number | null>(null)
  const blocked = [
    'conflict',
    'corrupt',
    'invalid-payload',
    'too-large',
    'unsupported-version',
    'unavailable',
    'write-failed',
  ].includes(status)
  const [mapped, mapPair] = useState<Pair>()
  const lastEvent = useRef(0)
  function change(fields: Partial<Workspace> | ((before: Workspace) => Partial<Workspace>)) {
    const before = ref.current
    const after = { ...before, ...(typeof fields === 'function' ? fields(before) : fields) }
    ref.current = after
    update(after)
    const result = store.save(after)
    setStatus(result.status)
    return result.status === 'saved'
  }
  const main = useRef<HTMLElement>(null)
  const latestCheck = useRef<AbortController | null>(null)
  const refresh = () => {
    latestCheck.current?.abort()
    if (!navigator.onLine || import.meta.env.DEV) {
      setCaps({ ...zero })
      return
    }
    const ctrl = (latestCheck.current = new AbortController())
    let attempt = 0
    const timer = readTimer(check)
    ctrl.signal.addEventListener('abort', timer.close, { once: true })
    async function check() {
      try {
        const response = await fetch('/api/capabilities', {
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(9000)]),
        })
        if (response.status >= 500 || response.status === 408) throw Error('service')
        const x = response.ok ? await response.json() : null
        if (ctrl.signal.aborted) return
        setCaps(validCapabilities(x) ? x : zero)
        timer.close()
      } catch {
        if (ctrl.signal.aborted) return
        setCaps(zero)
        const wait = reconnectDelays[attempt++]
        if (wait !== undefined) timer.after(wait)
        else timer.close()
      }
    }
    void check()
  }
  useEffect(() => {
    const routeChange = () => {
      setPage(pageFor())
      setRoute(location.hash.split('/')[1] ?? '')
      nextNavigation((n) => n + 1)
    }
    const conflict = (e: StorageEvent) => {
      if (e.key === bookKey || e.key === null) setStatus('conflict')
    }
    window.addEventListener('hashchange', routeChange)
    window.addEventListener('storage', conflict)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    refresh()
    return () => {
      latestCheck.current?.abort()
      window.removeEventListener('hashchange', routeChange)
      window.removeEventListener('storage', conflict)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => notify(''), 5200)
    return () => clearTimeout(t)
  }, [note])
  useLayoutEffect(() => {
    if (page !== 'book' || route !== 'pairs') focusPair('')
    document.title =
      {
        play: '量子编排台',
        studio: '双比特工坊',
        research: '真机研究',
        quest: '推理挑战',
        book: '实验簿',
      }[page] + ' · Q-ITS 量子实验室'
    window.scrollTo({ top: 0, behavior: 'instant' })
    main.current?.focus({ preventScroll: true })
  }, [page, route, navigation])
  function go(p: Page, tab = '') {
    const v = '#' + p + (tab ? '/' + tab : '')
    if (location.hash !== v) location.hash = v
    setPage(p)
    setRoute(tab)
  }
  function edit(d: Design, seen = '', fields: Partial<Workspace> = {}) {
    if (!validDesign(d)) return
    const before = ref.current.d
    if (JSON.stringify(d) !== JSON.stringify(before)) {
      setPast((p) => [before, ...p].slice(0, 48))
      setFuture([])
      predict(null)
    }
    change({ d, seen, ...fields })
  }
  function undo(reverse = false) {
    const stack = reverse ? future : past
    if (!stack.length) return
    ;(reverse ? setPast : setFuture)((s) => [w.d, ...s])
    ;(reverse ? setFuture : setPast)(stack.slice(1))
    change({ d: stack[0], seen: '' })
    predict(null)
  }
  function load(d: Design, seen = '', extra: Partial<Workspace> = {}) {
    edit(d, seen, { noise: [0, 0], quest: null, ...extra })
    go('studio')
  }
  function add(t: Trial, imported = false, prediction: number | null = null, ticket?: string) {
    change((prev) => {
      const current =
        JSON.stringify(t.d) === JSON.stringify(prev.d) &&
        (!prev.pending || prev.pending.request.id !== t.id || prev.pending.view === viewKey(prev))
      const r = { t, imported, note: '', forecast: prediction }
      return {
        rows: [r, ...prev.rows.filter((x) => x.t.id !== t.id)].slice(0, maxTrials),
        ...(ticket && prev.tickets
          ? { tickets: prev.tickets.filter((v) => v.request.id !== ticket) }
          : {}),
        ...(current && !imported ? { seen: t.id } : {}),
        ...(prev.pending?.request.id === t.id ? { pending: null } : {}),
      }
    })
  }
  function local() {
    if (performance.now() - lastEvent.current < 250 && lastEvent.current > 0) return
    lastEvent.current = performance.now()
    add(simulate(w.d, w.shots, w.noise), false, forecast)
    notify('已完成 ' + w.shots + ' 次本地采样，结果已加入实验簿。')
  }
  const inFlight = useRef(false)
  function unresolved(request: JobSpec, code: keyof typeof messages) {
    const archive = request.backend === 'tianyan176' && mayRecover(code)
    change({ pending: null, ...(archive ? { tickets: remember(ref.current.tickets, request) } : {}) })
    setStage('')
    setFailure(
      (messages[code] || messages.uncertain) +
        (archive ? ' 已把线路和读出设置转入实验簿的「天衍补录」。' : ''),
    )
  }
  async function launch(spec: Spec) {
    if (inFlight.current || ref.current.pending || blocked) return
    const request = { ...spec, id: id() }
    if (!validSpec(request, false)) return
    inFlight.current = true
    setFailure('')
    setStage('正在连接')
    if (!change({ pending: { request, forecast, view: viewKey(w) } })) {
      change({ pending: null })
      setStage('')
      setFailure('回执无法保存，没有向平台提交。')
      inFlight.current = false
      return
    }
    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(15000),
      })
      const x = await res.json()
      if (x.error && !x.id) {
        unresolved(request, x.error as keyof typeof messages)
      }
    } catch {
      setStage('正在核对任务回执')
    } finally {
      inFlight.current = false
      refresh()
    }
  }
  useEffect(() => {
    const pending = w.pending
    if (!pending) return
    let ignore = false
    const req = pending.request
    const timer = readTimer(poll)
    const again = timer.after
    let absent = 0,
      delay = 2400
    async function poll() {
      if (ignore || !pending) return
      if (inFlight.current) {
        again(600)
        return
      }
      try {
        const r = await fetch('/api/jobs/' + req.id, {
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        })
        const x: Job = await r.json()
        if (ignore) return
        if (x.at) delay = pollDelay(x.at, 2400)
        if (x.error === 'missing' && absent++ < 2) {
          again(1000)
          return
        }
        if (x.stage === 'failed' || x.error) {
          unresolved(req, x.error ?? 'uncertain')
          refresh()
          return
        }
        if (x.id === req.id && x.stage === 'completed') {
          if (!isCounts(x.counts, req.shots)) {
            unresolved(req, 'readout')
            refresh()
            return
          }
          const result: Trial = { ...req, at: x.at, counts: x.counts, seed: null }
          if (!validTrial(result)) {
            unresolved(req, 'readout')
            refresh()
            return
          }
          add(result, false, pending.forecast)
          setStage('')
          notify(platforms[req.backend] + ' 已回读。可在实验簿查看本次线路与原始计数。')
          refresh()
          return
        }
        setStage(
          x.stage === 'waiting'
            ? '平台排队或执行中'
            : x.stage === 'submitting'
              ? '正在提交'
              : '正在检查设备',
        )
      } catch {
        if (ignore) return
        setStage('连接中断，正在查询原任务')
        delay = Math.min(60000, delay * 2)
      }
      again(delay)
    }
    again(450)
    return () => {
      ignore = true
      timer.close()
    }
  }, [w.pending])
  function game(x: Game) {
    const won = x.pick !== null && play(x).solved
    change({ game: x, wins: won ? [...new Set([...w.wins, x.level])] : w.wins })
  }
  const archive = libraryRows.find((x) => countId(x) === w.seen)
  const trial = w.rows.find((x) => x.t.id === w.seen)
  return {
    w,
    update: change,
    go,
    main,
    pairFocus,
    focusPair,
    status,
    page,
    route,
    navigation,
    caps,
    siteCaps,
    browserCompiler: modelChoice.mode !== 'shared' || siteCaps.public === true,
    modelChoice,
    note,
    notify,
    edit,
    load,
    blocked,
    stage,
    launch,
    mapped,
    mapPair,
    local,
    add,
    archive,
    trial,
    forecast,
    predict,
    failure,
    setFailure,
    undo,
    canUndo: !!past.length,
    canRedo: !!future.length,
    game,
    refresh,
  }
}
export type StudioState = ReturnType<typeof useStudio>
