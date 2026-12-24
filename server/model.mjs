import { acceptQuestion, prompt } from '../src/domain/coach.ts'
import { guidance } from '../src/domain/lesson.ts'

// Endpoint and model come only from the local host. The guided lesson sends fixed prompts.
// Fixed provider profile. Other compatible endpoints retain their original payload.
export function modelOptions(model, json = false) {
  if (!/^deepseek-v4[.]1-flash(?:-\d+)?$/i.test(model)) return {}
  return { thinking: { type: 'disabled' }, ...(json ? { response_format: { type: 'json_object' } } : {}) }
}
export function configuration(env = process.env) {
  const { QITS_MODEL_URL: base, QITS_MODEL_KEY: key, QITS_MODEL_NAME: model } = env
  if (!base || !key || !model) return null
  try {
    const url = new URL(base)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) return null
    url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions'
    return { endpoint: url.href, key, model }
  } catch {
    return null
  }
}
export function local(reason) {
  return { source: 'local', question: guidance[reason] }
}
export async function boundedBody(response, signal) {
  const parts = []
  let length = 0
  if (!response.ok || !response.body) throw Error('upstream unavailable')
  for await (const part of response.body) {
    signal.throwIfAborted()
    length += part.byteLength
    if (length > 32768) throw Error('oversize response')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}
export async function followup(
  reason,
  { config = configuration(), transport = fetch, timeout = 8500, signal } = {},
) {
  const fallback = local(reason)
  if (!config) return fallback
  const limit = AbortSignal.timeout(timeout)
  const abort = signal ? AbortSignal.any([signal, limit]) : limit
  try {
    abort.throwIfAborted()
    const response = await transport(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: abort,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.key },
      body: JSON.stringify({
        model: config.model,
        ...modelOptions(config.model),
        messages: [{ role: 'user', content: prompt(reason) }],
        max_tokens: 180,
        temperature: 0.2,
        stream: false,
      }),
    })
    const result = await boundedBody(response, abort)
    const value = result?.choices?.[0]?.message?.content
    if (abort.aborted || typeof value !== 'string' || !acceptQuestion(reason, value.trim()))
      return fallback
    return { source: 'model', question: value.trim() }
  } catch {
    // The raw upstream response and credentials never belong in a client message or log.
    return fallback
  }
}
