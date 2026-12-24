import { boundedBody, modelOptions } from './model.mjs'
import { review } from '../src/ai/review.ts'
export { parseIdea, questionFor } from '../src/ai/arrangement.ts'
export async function arrange(
  q,
  { config, transport = fetch, signal, attempts = 2, timeout = 24000, trace = [], report, reserve } = {},
) {
  if (!config) return null
  const until = AbortSignal.timeout(timeout),
    abort = signal ? AbortSignal.any([signal, until]) : until
  try {
    return await review(
      q,
      async (params) => {
        const body = {
          ...params,
          ...modelOptions(config.model, true),
          model: config.model,
          stream: false,
        }
        const r = await transport(config.endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: abort,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.key },
          body: JSON.stringify(body),
        })
        const out = await boundedBody(r, abort)
        return out?.choices?.[0]?.message?.content
      },
      abort,
      attempts,
      trace,
      reserve,
      report,
    )
  } catch {
    trace.push('unavailable')
    return null
  }
}
