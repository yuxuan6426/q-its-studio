// The read-only part of the cqlib-tianyan 0.1.1 protocol. Only the Python
// submitter can start a circuit. No account URLs, tokens or IDs leave here.
const origin = 'https://qc.zdxlz.com'
const login = '/qccp-auth/oauth2/sdk/opnId'
const devices = '/qccp-quantum/sdk/quantumComputer/list'
const results = '/qccp-quantum/sdk/experiment/result/find'
const exposed = ['tianyan_sw', 'tianyan_swn', 'tianyan_tn', 'tianyan_s', 'tianyan_sa', 'tianyan176']
const invalid = () => ({ error: 'readout' })

// Order follows the SDK: the first measured column is the least significant bit.
// Refuse probability-only replies. Rounding a histogram can invent observations.
export function rawReadout(rows, { reference, pair, shots }) {
  if (!Array.isArray(rows) || rows.length > 1) return invalid()
  if (!rows.length) return null
  const row = rows[0]
  if (!row || String(row.experimentTaskId ?? row.query_id ?? row.queryId) !== reference) return invalid()
  const data = row.resultStatus
  if (data == null && row.probability == null) return null
  if (
    !Array.isArray(data) ||
    data.length !== shots + 1 ||
    !Array.isArray(data[0]) ||
    data[0].length !== pair.length ||
    !data[0].every((q, i) => q === pair[i])
  )
    return invalid()
  const counts = Array(1 << pair.length).fill(0)
  for (const sample of data.slice(1)) {
    if (
      !Array.isArray(sample) ||
      sample.length !== pair.length ||
      !sample.every((bit) => bit === 0 || bit === 1)
    )
      return invalid()
    counts[sample.reduce((k, bit, i) => k + (bit << i), 0)]++
  }
  return { counts }
}

class ExpiredSession extends Error {}
class RejectedRun extends Error {}

async function decode(response, isReadout = false) {
  const ceiling = 2_000_000
  if (response.status !== 200 || Number(response.headers.get('content-length')) > ceiling) {
    await response.body?.cancel()
    if ([401, 403].includes(response.status)) throw new ExpiredSession()
    throw Error('upstream')
  }
  const parts = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    if (bytes > ceiling) throw Error('size')
    parts.push(chunk)
  }
  // A numeric task ID can be wider than Number.MAX_SAFE_INTEGER.
  const responseData = JSON.parse(Buffer.concat(parts).toString('utf8'), (name, value, ctx) =>
    ['experimentTaskId', 'query_id', 'queryId'].includes(name) && typeof value === 'number'
      ? ctx.source
      : value,
  )
  if ([401, 403, '401', '403'].includes(responseData?.code)) throw new ExpiredSession()
  if (responseData?.code !== 0 || !responseData.data) {
    const message = responseData?.message ?? responseData?.msg
    if (
      isReadout &&
      typeof message === 'string' &&
      /^(运行失败|Run failure)[。.!！]?$/.test(message.trim())
    )
      throw new RejectedRun()
    throw Error('service')
  }
  return responseData.data
}

export function tianyanReader(key, transport = fetch, now = Date.now) {
  const stopping = new AbortController()
  let token,
    signing,
    expires = 0,
    nextAuth = 0,
    catalog,
    loading,
    refresh = 0
  const call = (path, init) =>
    transport(origin + path, {
      ...init,
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(10000)]),
    })
  async function authenticate() {
    if (token && now() < expires) return token
    if (signing) return signing
    if (!key || stopping.signal.aborted || now() < nextAuth) throw Error('offline')
    nextAuth = now() + 30000
    signing = (async () => {
      const data = await decode(
        await call(login, {
          method: 'POST',
          body: new URLSearchParams({ grant_type: 'openId', openId: key, account_type: 'member' }),
        }),
      )
      const value = data.access_token
      if (typeof value !== 'string' || !value || value.length > 8192 || stopping.signal.aborted)
        throw Error('auth')
      token = value
      expires = now() + 90 * 60000
      return token
    })()
    try {
      return await signing
    } finally {
      signing = null
    }
  }
  async function read(path, body) {
    const value = await authenticate()
    const headers = { basicToken: value, Authorization: 'Bearer ' + value }
    if (body) headers['Content-Type'] = 'application/json'
    const response = await call(path, {
      headers,
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    })
    try {
      return await decode(response, path === results)
    } catch (error) {
      if (error instanceof ExpiredSession && token === value) token = null
      throw error
    }
  }
  async function resources() {
    if (loading) return loading
    if (now() < refresh || stopping.signal.aborted) return catalog ?? null
    loading = (async () => {
      try {
        const all = await read(devices)
        if (!Array.isArray(all)) throw Error('catalog')
        const states = {}
        for (const code of exposed) {
          const device = all.find((d) => d?.code === code)
          states[code] = device?.isToll === 1 && device.status === 0
        }
        catalog = { at: new Date(now()).toISOString(), states }
        refresh = now() + 300000
      } catch {
        catalog = null
        refresh = now() + 60000
      }
      return catalog
    })()
    try {
      return await loading
    } finally {
      loading = null
    }
  }
  async function query(ticket) {
    if (!/^[0-9]{1,25}$/.test(ticket.reference)) return invalid()
    try {
      const data = await read(results, { query_ids: [ticket.reference] })
      return rawReadout(data.experimentResultModelList, ticket)
    } catch (error) {
      if (error instanceof RejectedRun) return { error: 'rejected' }
      throw error
    }
  }
  function close() {
    stopping.abort()
    token = null
  }
  return { query, resources, close }
}
