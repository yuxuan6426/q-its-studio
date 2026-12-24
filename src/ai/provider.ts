export type Access = { base: string; key: string }
export type Provider = Access & { model: string }
export type PromptBody = {
  model: string
  temperature: number
  max_tokens: number
  stream: false
  messages: { role: 'system' | 'user'; content: string }[]
}
export type DirectTask = { access: Access; body?: PromptBody }
export type DirectResponse = { error?: string; models?: string[]; answer?: string }

export function apiBase(raw: string): string | null {
  const text = raw.trim()
  if (text.length > 512 || !/^https:\/\/[^\s?#\\]+$/i.test(text) || /%2f|%5c/i.test(text)) return null
  try {
    const url = new URL(text)
    const host = url.hostname
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !host.includes('.') ||
      host.endsWith('.') ||
      /(?:^|\.)(?:localhost|local|internal|lan|home|arpa)$|^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      !host.split('.').every((x) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))
    )
      return null
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/i, '')
    if (url.pathname === '/') url.pathname = '/v1'
    return url.href.replace(/\/+$/, '')
  } catch {
    return null
  }
}
export const validKey = (s: unknown): s is string => typeof s === 'string' && /^[!-~]{1,2048}$/.test(s)
export const validModel = (s: unknown): s is string =>
  typeof s === 'string' &&
  s.trim() === s &&
  s.length > 0 &&
  s.length <= 192 &&
  !/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(s)
export function modelList(raw: unknown) {
  const rows = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && 'data' in raw
      ? raw.data
      : null
  if (!Array.isArray(rows)) return []
  const found = new Set<string>()
  for (const row of rows) {
    const value = typeof row === 'string' ? row : row?.id
    if (validModel(value)) found.add(value)
    if (found.size === 10000) break
  }
  return [...found].sort()
}
export async function directRequest(
  { access, body }: DirectTask,
  transport: typeof fetch = fetch,
): Promise<DirectResponse> {
  const { base, key } = access
  if (apiBase(base) !== base || !validKey(key) || (body && !validModel(body.model)))
    return { error: '请核对接口地址、Key 和模型名称。' }
  const limit = body ? 65536 : 2097152
  const signal = AbortSignal.timeout(body ? 23500 : 10000)
  try {
    const response = await transport(base + (body ? '/chat/completions' : '/models'), {
      method: body ? 'POST' : 'GET',
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: {
        Authorization: 'Bearer ' + key,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      return {
        error: [401, 403].includes(response.status)
          ? '平台拒绝认证，请检查 Key 和访问权限。'
          : response.status === 429
            ? '平台限流或额度不足，请稍后重试。'
            : !body && response.status === 404
              ? '该地址未提供模型列表，可手动填写模型 ID。'
              : '请求没有成功，请检查接口路径与模型权限。',
      }
    }
    const reader = response.body.getReader(),
      decode = new TextDecoder()
    let size = 0,
      raw = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        return { error: '平台返回的内容过大。' }
      }
      raw += decode.decode(value, { stream: true })
    }
    const value = JSON.parse(raw + decode.decode())
    if (body) {
      const answer = value?.choices?.[0]?.message?.content
      if (typeof answer === 'string' && answer.length <= 10000 && !answer.includes(key)) return { answer }
      return { error: '模型没有返回可用的文本。' }
    }
    const models = modelList(value).filter((x) => !x.includes(key))
    return models.length ? { models } : { error: '没有找到可选模型，可手动填写模型 ID。' }
  } catch {
    return {
      error: signal.aborted
        ? '平台响应超时，请重试。'
        : '无法读取结果。请检查地址、网络和平台的浏览器跨域权限（CORS）。',
    }
  }
}
