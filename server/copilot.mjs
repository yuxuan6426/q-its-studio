import { boundedBody } from './model.mjs'
import { acceptIdea, questionFor, instruction } from '../src/ai/arrangement.ts'
export { parseIdea, questionFor } from '../src/ai/arrangement.ts'
export async function arrange(
  q,
  { config, transport = fetch, signal, attempts = 2, timeout = 24000 } = {},
) {
  if (!config) return null
  const until = AbortSignal.timeout(timeout),
    abort = signal ? AbortSignal.any([signal, until]) : until
  const input = questionFor(q)
  for (let i = 0; i < attempts; i++) {
    try {
      abort.throwIfAborted()
      const canRetry = i
        ? '上一次候选未通过格式或线路校验。请严格使用约定字段、目标、门名和角度。若有冲突，说明哪项约束无法满足。'
        : ''
      const body = {
        model: config.model,
        temperature: 0.18,
        max_tokens: 1900,
        stream: false,
        messages: [
          { role: 'system', content: instruction },
          { role: 'user', content: JSON.stringify({ ...input, validation: canRetry }) },
        ],
      }
      const r = await transport(config.endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: abort,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.key },
        body: JSON.stringify(body),
      })
      const out = await boundedBody(r, abort)
      if (abort.aborted) return null
      const a = acceptIdea(q, input, out?.choices?.[0]?.message?.content)
      if (a) return a
    } catch {
      return null
    }
  }
  return null
}
