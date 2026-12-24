import { useSyncExternalStore } from 'react'
import type { Round } from './review.ts'
import type { Ask } from '../composer/copilot.ts'
import { validIdea } from '../composer/copilot.ts'
import type { Message, Query } from '../lab/guide.ts'
import { actions, facts } from '../lab/guide.ts'
import type { Reason } from '../domain/lesson.ts'
import { prompt } from '../domain/coach.ts'
import type { DirectTask, DirectResponse, Provider, PromptBody } from './provider.ts'

type Mode = 'shared' | 'personal' | 'local'
type Choice = { mode: Mode; model?: string; origin?: string; expired?: boolean; revision: number }
const storage = 'qits.model.mode'
function initial(): Choice {
  try {
    const name = sessionStorage.getItem(storage)
    if (name === 'local' || name === 'personal')
      return { mode: 'local', expired: name === 'personal', revision: 0 }
  } catch {
    // If we cannot distinguish a previous personal session, do not select a paid source implicitly.
    return { mode: 'local', revision: 0 }
  }
  return { mode: 'shared', revision: 0 }
}
let choice = initial(),
  provider: Provider | undefined,
  life = new AbortController()
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
const read = () => choice
export const useModel = () => useSyncExternalStore(subscribe, read)
export function chooseModel(option: 'shared' | 'local' | Provider) {
  life.abort()
  life = new AbortController()
  provider = typeof option === 'string' ? undefined : { ...option }
  choice = {
    mode: typeof option === 'string' ? option : 'personal',
    model: provider?.model,
    origin: provider ? new URL(provider.base).origin : undefined,
    revision: choice.revision + 1,
  }
  // A marker prevents a reload silently changing a personal session into a shared one.
  try {
    sessionStorage.setItem(storage, choice.mode)
  } catch {
    /* never store a credential */
  }
  for (const fn of listeners) fn()
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (provider) {
      life.abort()
      life = new AbortController()
      provider = undefined
      choice = { mode: 'local', expired: true, revision: choice.revision + 1 }
      for (const fn of listeners) fn()
    }
  })
}

export function personalRequest(task: DirectTask, signal: AbortSignal): Promise<DirectResponse> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve({})
    const worker = new Worker(new URL('./direct.worker.ts', import.meta.url), { type: 'module' })
    const stop = () => finish({})
    function finish(value: DirectResponse) {
      signal.removeEventListener('abort', stop)
      worker.terminate()
      resolve(value)
    }
    worker.onmessage = (event: MessageEvent<DirectResponse>) => finish(event.data)
    worker.onerror = (e) => {
      e.preventDefault()
      finish({ error: '浏览器未能启动直连，请刷新页面后重试。' })
    }
    signal.addEventListener('abort', stop, { once: true })
    worker.postMessage(task)
  })
}

async function shared(
  endpoint: string,
  data: unknown,
  signal: AbortSignal,
  retry = false,
  report?: (r: Round) => void,
) {
  const response = await fetch('/api/' + endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(report ? { Accept: 'application/x-ndjson' } : {}),
      ...(retry ? { 'X-Qits-Repair': '1' } : {}),
    },
    body: JSON.stringify(data),
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
  })
  if (!response.ok) throw Error()
  if (report && response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    const { validRound } = await import('./review.ts')
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    let count = 0,
      size = 0,
      buf = ''
    try {
      for (;;) {
        const { value, done } = await reader.read()
        signal.throwIfAborted()
        if (done || (size += value.length) > 65536) throw Error()
        const rows = (buf + value).split('\n')
        buf = rows.pop()!
        for (const line of rows) {
          const event = JSON.parse(line)
          if (event.result) return event.result
          if (++count > 3 || !validRound(event.round)) throw Error()
          report(event.round)
        }
      }
    } finally {
      void reader.cancel().catch(() => {})
    }
  }
  const result = await response.json()
  signal.throwIfAborted()
  return result
}
function scope(signal: AbortSignal) {
  if (choice.mode === 'local' || !navigator.onLine) throw Error()
  return AbortSignal.any([signal, life.signal])
}
// Only UI messages defined in the worker are allowed through here, never raw provider bodies.
export class PersonalError extends Error {}
async function personal(
  access: Provider,
  params: Omit<PromptBody, 'stream' | 'model'>,
  signal: AbortSignal,
) {
  const { answer, error } = await personalRequest(
    { access, body: { ...params, stream: false, model: access.model } },
    signal,
  )
  signal.throwIfAborted()
  if (error) throw new PersonalError(error)
  return answer
}
export async function suggest(q: Ask, stop: AbortSignal, retry = false, report?: (r: Round) => void) {
  const signal = scope(stop),
    access = provider
  const { review, labels } = await import('./review.ts')
  type Step = keyof typeof labels
  const trace: Step[] = []
  if (!access) {
    const { idea, trace: steps } = await shared(
      'arrange',
      q,
      signal,
      retry,
      q.mode === 'draft' ? report : undefined,
    )
    if (Array.isArray(steps))
      for (const step of steps.slice(0, 4)) {
        if (typeof step === 'string' && Object.hasOwn(labels, step)) trace.push(step as Step)
      }
    return { idea: validIdea(idea) ? idea : undefined, trace }
  }
  const idea = await review(
    q,
    (params) => personal(access, params, signal),
    signal,
    retry && q.mode === 'draft' ? 2 : 1,
    trace,
    undefined,
    report,
  )
  return { idea: idea ?? undefined, trace }
}
export async function explain(q: Query, stop: AbortSignal): Promise<Message | null> {
  const signal = scope(stop),
    access = provider
  const { history, question, archiveId } = q
  const { decode, instructor } = await import('./teaching.ts')
  if (!access) {
    const msg = await shared('guide', archiveId ? { archiveId, history, question } : q, signal)
    if (msg?.source !== 'model' || !actions(q.spec.d).some((a) => a.key === msg.action)) return null
    return decode(JSON.stringify({ answer: msg.answer, question: msg.question, action: msg.action }), q)
  }
  const answer = await personal(
    access,
    {
      temperature: 0.25,
      max_tokens: 1360,
      messages: [
        { role: 'system', content: instructor },
        { role: 'user', content: JSON.stringify({ experiment: facts(q), history, question }) },
      ],
    },
    signal,
  )
  return decode(answer, q)
}
export async function followup(reason: Reason, stop: AbortSignal) {
  const signal = scope(stop),
    access = provider
  if (!access) {
    const msg = await shared('coach', { reason }, signal)
    return msg?.source === 'model' ? msg.question : null
  }
  const response = await personal(
    access,
    { temperature: 0.2, max_tokens: 180, messages: [{ role: 'user', content: prompt(reason) }] },
    signal,
  )
  return response?.trim()
}

export async function resumePersonal(signal: AbortSignal): Promise<DirectResponse> {
  if (!provider) return { error: '请重新连接。' }
  return personalRequest({ access: provider }, AbortSignal.any([signal, life.signal]))
}
export function changePersonalModel(model: string) {
  if (provider) chooseModel({ ...provider, model })
}
