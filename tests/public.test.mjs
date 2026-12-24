import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, readFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { start, close } from '../server/app.mjs'
import { publicAccess, publicSettings } from '../server/public.mjs'
import { broker } from '../server/cloud.mjs'
import { available } from '../src/domain/coach.ts'
import { bell } from '../src/lab/engine.ts'
import { validCapabilities } from '../src/lab/runs.ts'
import { goal, prepare, standard } from '../src/composer/targets.ts'
import { identity, compileDirect } from '../src/composer/compiler.ts'

const origin = 'https://qits.example.test',
  host = 'qits.example.test'
const config = {
  model: 'fixture-model-67',
  endpoint: 'https://example.invalid/v1/chat/completions',
  key: 'fixture-shared-104',
}
const guestKey = 'demo-personal-92'
const id = (i) => i.toString(16).padStart(32, '0')
const chip = (i) => ({
  id: id(i),
  backend: 'tianyan176',
  pair: [1, 7],
  d: bell(),
  noise: [0, 0],
  shots: 128,
})
const score = prepare(goal('cat', 3))
const perf = (i) => ({
  id: id(i),
  backend: 'tianyan_sw',
  score,
  path: identity(3),
  shots: 128,
  noise: [0, 0],
  program: compileDirect(score),
})
const scratch = () => {
  const base = realpathSync(tmpdir()),
    root = mkdtempSync(join(base, 'qits-public-test-'))
  return {
    root,
    remove() {
      assert.equal(realpathSync(root), root)
      assert.equal(dirname(root), base)
      assert.ok(basename(root).startsWith('qits-public-test-'))
      rmSync(root, { force: true, recursive: true, maxRetries: 3 })
    },
  }
}
const options = (root, more = {}) =>
  publicSettings({ QITS_PUBLIC_ORIGIN: origin, QITS_PUBLIC_STATE: root, ...more })
const local = async (more, check) => {
  const tmp = scratch()
  const policy = options(tmp.root, more)
  const completions = new Map()
  let server,
    port,
    finish,
    launched = 0,
    asked = 0,
    now = Date.now()
  async function restart() {
    if (server) await close(server)
    const cloud = broker(
      { root: join(tmp.root, 'jobs'), key: 'fixture-tianyan', limit: policy.caps.shots[0] },
      (_, spec, _path, update, complete) => {
        launched++
        update('waiting')
        finish = () => complete({ counts: [spec.shots, ...Array(2 ** (spec.score?.n ?? 2) - 1).fill(0)] })
        completions.set(spec.id, finish)
      },
    )
    const svc = await start({
      publicGate: publicAccess(policy, () => now),
      cloud,
      config,
      guideConfig: config,
      transport: async (url, init) => {
        asked++
        assert.equal(url, config.endpoint)
        assert.equal(init.headers.Authorization, 'Bearer ' + config.key)
        return Response.json({ choices: [{ message: { content: available('match')[0] } }] })
      },
    })
    server = svc.server
    port = server.address().port
  }
  const send = (path, cookie = '', body, extra = {}) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path,
          method: body ? 'POST' : 'GET',
          headers: {
            host,
            origin,
            'content-type': 'application/json',
            'x-real-ip': '192.0.2.14',
            'x-forwarded-proto': 'https',
            cookie,
            ...extra,
          },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (part) => (text += part))
          res.on('end', () => {
            const set = res.headers['set-cookie']?.[0]
            if (path.startsWith('/api/'))
              assert.doesNotMatch(text, /fixture-|example\.invalid|demo-personal/)
            resolve({
              code: res.statusCode,
              headers: res.headers,
              body: res.headers['content-type'].includes('json') ? JSON.parse(text) : text,
              cookie: set?.split(';')[0] || cookie,
            })
          })
        },
      )
      req.on('error', reject)
      req.end(body ? JSON.stringify(body) : undefined)
    })
  try {
    await restart()
    await check({
      send,
      restart,
      finish: (i) => (i === undefined ? finish : completions.get(id(i)))(),
      counts: () => [launched, asked],
      day: () => {
        now += 86400000
      },
    })
  } finally {
    for (const complete of completions.values()) complete()
    if (server) await close(server)
    tmp.remove()
  }
}
test('public origin, copied settings and budget bounds fail closed', () => {
  for (const item of [
    undefined,
    '',
    'http://qits.test',
    'https://127.0.0.1',
    'https://test:123',
    'https://qits.test/other',
    'https://qits.test/',
    'https://usr:p@qits.test',
  ]) {
    assert.throws(() => options(tmpdir(), { QITS_PUBLIC_ORIGIN: item }))
  }
  for (const item of ['1.5', '-1', 'Infinity', '999999999', '1e3', '']) {
    assert.throws(() => options(tmpdir(), { QITS_PUBLIC_MODEL: item }))
  }
  assert.throws(() => options('relative'))
  assert.equal(options(tmpdir(), { QITS_PUBLIC_SHOTS: '0' }).caps.shots[0], 0)
})
test('published health and capabilities honour the TLS proxy, same origin and isolated cookie', () =>
  local({}, async ({ send }) => {
    for (const headers of [
      { host: 'other.test' },
      { origin: 'https://other.test' },
      { 'sec-fetch-site': 'cross-site' },
      { 'x-real-ip': 'invalid' },
      { 'x-forwarded-proto': 'http' },
    ]) {
      assert.equal((await send('/api/capabilities', '', null, headers)).code, 403)
    }
    const reply = await send('/api/capabilities')
    assert.match(
      reply.headers['set-cookie'][0],
      /^__Host-qits=.+; Path=\/; Secure; HttpOnly; SameSite=Strict/,
    )
    assert.ok(validCapabilities(reply.body) && reply.body.public)
    assert.equal(reply.body.remaining, 512)
    assert.equal(reply.body.simLeft, 4)
    assert.equal(reply.body.jobsLeft, 1)
    assert.equal(reply.body.modelLeft, 12)
    const assets = JSON.parse(readFileSync('dist/build.json', 'utf8')).assets
    const worker = assets.find((a) => a.startsWith('assets/direct.worker-'))
    assert.ok(worker)
    assert.match((await send('/')).headers['content-security-policy'], /connect-src 'self';/)
    assert.match((await send('/' + worker)).headers['content-security-policy'], /connect-src https:/)
    for (const path of [
      '/server/start.mjs',
      '/.env',
      '/visitors.sqlite',
      '/src/ai/session.ts',
      '/api/providers',
    ]) {
      assert.equal((await send(path)).code, 404)
    }
    assert.equal((await send('/api/jobs', '', chip(1))).body.error, 'session')
    assert.equal((await send('/api/jobs', reply.cookie + 'x', chip(1))).body.error, 'session')
    assert.equal((await send('/api/coach', reply.cookie, { reason: 'match', key: guestKey })).code, 400)
  }))
test('model, simulator and hardware counters persist across restarts, deduplicate and isolate receipts', () =>
  local(
    {
      QITS_PUBLIC_MODEL_GUEST: '1',
      QITS_PUBLIC_SIM_GUEST: '1',
      QITS_PUBLIC_MODEL: '2',
    },
    async ({ send, restart, counts, finish, day }) => {
      const caps = (cookie) => send('/api/capabilities', cookie)
      const a = (await caps()).cookie,
        b = (await caps()).cookie
      assert.notEqual(a, b)
      const coach = (c) => send('/api/coach', c, { reason: 'match' })
      assert.equal((await coach(a)).body.source, 'model')
      assert.equal((await coach(a)).body.source, 'local')
      assert.equal((await caps(a)).body.modelLeft, 0)
      const submit = (c, j) => send('/api/jobs', c, j)
      const get = (c, i) => send('/api/jobs/' + id(i), c)
      assert.equal((await submit(a, { ...chip(1), shots: 2048 })).body.error, 'budget')
      assert.equal((await submit(a, chip(1))).body.stage, 'waiting')
      assert.equal((await submit(a, chip(1))).body.stage, 'waiting')
      assert.equal((await submit(b, chip(1))).body.error, 'stale')
      assert.equal((await get(b, 1)).body.error, 'missing')
      assert.equal((await submit(b, chip(2))).body.error, 'busy')
      assert.equal((await caps(b)).body.jobsLeft, 1)
      finish()
      assert.deepEqual((await get(a, 1)).body.counts, [128, 0, 0, 0])
      assert.equal((await submit(a, chip(3))).body.error, 'budget')
      assert.equal((await send('/api/perform', a, perf(4))).body.stage, 'waiting')
      finish()
      assert.equal((await send('/api/perform', a, perf(5))).body.error, 'budget')
      await restart()
      assert.equal((await submit(a, chip(1))).body.stage, 'completed')
      assert.equal((await get(b, 1)).body.error, 'missing')
      assert.equal((await get(a, 4)).body.counts.length, 8)
      assert.equal((await caps(a)).body.remaining, 0)
      assert.equal((await caps(a)).body.simLeft, 0)
      assert.equal((await coach(a)).body.source, 'local')
      assert.equal((await coach(b)).body.source, 'model')
      assert.equal((await coach((await caps()).cookie)).body.source, 'local')
      assert.deepEqual(counts(), [2, 2])
      day()
      assert.equal((await coach(b)).body.source, 'model')
      assert.equal((await caps(a)).body.simLeft, 1)
      assert.equal((await caps(a)).body.jobsLeft, 1)
      assert.equal((await submit(a, chip(1))).body.stage, 'completed')
      assert.deepEqual(counts(), [2, 3])
    },
  ))
test('a queued QPU job leaves simulation usable by another visitor without charging rejected requests', () =>
  local({}, async ({ send, finish, counts, restart }) => {
    const caps = async (c) => (await send('/api/capabilities', c)).body
    const next = async () => (await send('/api/capabilities')).cookie
    const a = await next(),
      b = await next(),
      c = await next()
    const submit = async (who, i) => (await send('/api/jobs', who, chip(i))).body
    const simulate = async (who, i) => (await send('/api/perform', who, perf(i))).body
    const get = async (who, i) => (await send('/api/jobs/' + id(i), who)).body
    assert.equal((await submit(a, 70)).stage, 'waiting')
    assert.equal((await simulate(a, 71)).error, 'busy')
    assert.equal((await simulate(b, 72)).stage, 'waiting')
    assert.equal((await simulate(b, 72)).stage, 'waiting')
    assert.equal((await submit(c, 73)).error, 'busy')
    assert.equal((await simulate(c, 74)).error, 'busy')
    assert.equal((await get(b, 70)).error, 'missing')
    assert.equal((await get(a, 72)).error, 'missing')
    assert.equal((await caps(a)).simLeft, 4)
    assert.equal((await caps(b)).simLeft, 3)
    assert.equal((await caps(c)).jobsLeft, 1)
    assert.equal((await caps(c)).simLeft, 4)
    assert.deepEqual(counts(), [2, 0])
    finish(72)
    assert.equal((await simulate(c, 74)).stage, 'waiting')
    finish(72) // a stale completion cannot release the next visitor's slot
    assert.equal((await simulate(b, 75)).error, 'busy')
    assert.equal((await get(a, 70)).stage, 'waiting')
    finish(70)
    assert.equal((await submit(c, 76)).error, 'busy')
    assert.equal((await submit(b, 77)).stage, 'waiting')
    finish(74)
    finish(77)
    await restart()
    assert.equal((await get(a, 70)).counts.length, 4)
    assert.equal((await get(b, 72)).counts.length, 8)
    assert.equal((await get(c, 74)).counts.length, 8)
    assert.equal((await get(b, 77)).counts.length, 4)
    assert.equal((await get(a, 77)).error, 'missing')
    assert.deepEqual(counts(), [4, 0])
  }))

test('clearing cookies and rotating IPv6 addresses cannot bypass the network or site gates', () =>
  local(
    {
      QITS_PUBLIC_MODEL_NETWORK: '1',
      QITS_PUBLIC_MODEL: '2',
      QITS_PUBLIC_JOBS: '0',
      QITS_PUBLIC_SIM: '0',
    },
    async ({ send, counts }) => {
      const use = (ip) => send('/api/coach', '', { reason: 'match' }, { 'x-real-ip': ip })
      assert.equal((await use('2001:db8:1:2::a')).body.source, 'model')
      assert.equal((await use('2001:db8:1:2:3:4:5:6')).body.source, 'local')
      assert.equal((await use('192.0.2.1')).body.source, 'model')
      assert.equal((await use('192.0.2.2')).body.source, 'local')
      const { body, cookie } = await send('/api/capabilities')
      assert.equal(body.hardware, false)
      assert.equal(body.simLeft, 0)
      assert.equal((await send('/api/jobs', cookie, chip(43))).body.error, 'budget')
      assert.equal((await send('/api/perform', cookie, perf(51))).body.error, 'budget')
      assert.deepEqual(counts(), [0, 2])
    },
  ))
test('a rejected arrangement does not double the shared charge or debit local compilation', () =>
  local({}, async ({ send, counts }) => {
    const { cookie } = await send('/api/capabilities')
    const q = {
      score,
      mode: 'draft',
      request: '做一对总是一起亮灭的双比特纠缠',
      history: [],
      limits: standard,
    }
    assert.equal((await send('/api/arrange', cookie, q)).body.idea, null)
    assert.equal((await send('/api/capabilities', cookie)).body.modelLeft, 11)
    assert.deepEqual(counts(), [0, 1])
  }))

test('explicit public repair consumes only separately admitted model calls', async () => {
  for (const quota of [1, 2])
    await local({ QITS_PUBLIC_MODEL_GUEST: String(quota) }, async ({ send, counts }) => {
      const { cookie } = await send('/api/capabilities')
      const q = {
        score,
        mode: 'draft',
        request: '做一对总是一起亮灭的双比特纠缠',
        history: [],
        limits: standard,
      }
      const value = (await send('/api/arrange', cookie, q, { 'x-qits-repair': '1' })).body
      assert.deepEqual(value.trace, ['format', quota === 1 ? 'budget' : 'repeat'])
      assert.deepEqual(counts(), [0, quota])
      assert.equal((await send('/api/capabilities', cookie)).body.modelLeft, 0)
    })
})
