import { facts, fallback } from '../src/lab/guide.ts'
import { boundedBody, modelOptions } from './model.mjs'
import { decode, instructor } from '../src/ai/teaching.ts'
export { decode } from '../src/ai/teaching.ts'
export async function askGuide(q, { config, transport = fetch, timeout = 22000, signal } = {}) {
  const local = () => fallback(q)
  if (!config) return local()
  const limit = AbortSignal.timeout(timeout),
    abort = signal ? AbortSignal.any([limit, signal]) : limit
  try {
    const response = await transport(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: abort,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.key },
      body: JSON.stringify({
        model: config.model,
        ...modelOptions(config.model, true),
        temperature: 0.25,
        max_tokens: 1360,
        stream: false,
        messages: [
          { role: 'system', content: instructor },
          {
            role: 'user',
            content: JSON.stringify({ experiment: facts(q), history: q.history, question: q.question }),
          },
        ],
      }),
    })
    const result = await boundedBody(response, abort)
    return abort.aborted ? local() : decode(result?.choices?.[0]?.message?.content, q) || local()
  } catch {
    return local()
  }
}
