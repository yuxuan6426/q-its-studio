import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { broker } from '../server/cloud.mjs'
import { rawReadout, tianyanReader } from '../server/tianyan.mjs'
import { convertCircuit, pollDelay, submittedCode } from '../src/lab/simulators.ts'
import { validSpec, describe } from '../src/lab/runs.ts'
import { verifiedRun, description } from '../src/composer/records.ts'
import { goal, prepare } from '../src/composer/targets.ts'
import { compileDirect, nativeCode, identity } from '../src/composer/compiler.ts'
import { bell, compile } from '../src/lab/engine.ts'

const make = (i = 1, backend = 'tianyan_s') => ({
  id: i.toString(16).padStart(32, '0'),
  backend,
  shots: 64,
  noise: [0, 0],
  pair: backend === 'tianyan176' ? [20, 26] : [0, 1],
  d: bell(),
})
const scoreSpec = (backend, score) => ({
  id: make().id,
  backend,
  score,
  path: identity(score.n),
  shots: 64,
  noise: [0, 0],
  program: compileDirect(score),
})
const fakeID = '9007199254740993123'
const pair = [0, 1]
const ticket = { reference: fakeID, shots: 64, pair }
const raw = (row = [1, 0]) => ({ experimentTaskId: fakeID, resultStatus: [pair, ...Array(64).fill(row)] })
const echo = (data) => Response.json({ code: 0, data })

test('stabilizer translation preserves the single-qubit matrix up to a single global phase', () => {
  const c = Math.SQRT1_2
  const combine = ([a, b], [x, y]) => [c * (a + x), c * (b + y)]
  const gate = (op, [a, [b, d]]) =>
    op === 'H' ? [combine(a, [b, d]), combine(a, [-b, -d])] : [a, [-d, b]]
  const angle = Math.PI / 2
  const cases = {
    X2P: [
      [c, 0],
      [0, -c],
      [0, -c],
      [c, 0],
    ],
    X2M: [
      [c, 0],
      [0, c],
      [0, c],
      [c, 0],
    ],
    Y2P: [
      [c, 0],
      [c, 0],
      [-c, 0],
      [c, 0],
    ],
    Y2M: [
      [c, 0],
      [-c, 0],
      [c, 0],
      [c, 0],
    ],
  }
  for (let k = -4; k <= 4; k++)
    cases['RZ ' + k * angle] = [
      [1, 0],
      [0, 0],
      [0, 0],
      [Math.cos(k * angle), Math.sin(k * angle)],
    ]
  for (const [tag, want] of Object.entries(cases)) {
    const [op, theta] = tag.split(' ')
    const lines = submittedCode('tianyan_s', op + ' Q0' + (theta ? ' ' + theta : '') + '\nM Q0').split(
      '\n',
    )
    assert.equal(lines.pop(), 'M Q0')
    const got = [
      [
        [1, 0],
        [0, 0],
      ],
      [
        [0, 0],
        [1, 0],
      ],
    ].flatMap((input) => lines.reduce((v, l) => gate(l[0], v), input))
    const [re, im] = got[0].map((x) => x / want[0][0])
    assert.ok(Math.abs(re * re + im * im - 1) < 1e-9)
    want.forEach(([x, y], i) =>
      assert.ok(Math.hypot(got[i][0] - re * x + im * y, got[i][1] - re * y - im * x) < 1e-9, tag),
    )
  }
})
test('workbench and composer export what each simulator actually receives', () => {
  const cat = prepare(goal('cat', 3)),
    skew = prepare(goal('duo', 3, ['001', '110'], 0.7))
  const c = scoreSpec('tianyan_s', cat)
  assert.ok(verifiedRun(c))
  const text = description({ ...c, raw: [32, 0, 0, 0, 0, 0, 0, 32] }).qcis
  assert.equal(text, submittedCode(c.backend, nativeCode(c.program)))
  assert.ok(text.split('\n').every((s) => /^(S|H|CZ|M) /.test(s)))
  const s = make()
  assert.ok(validSpec(s, false))
  assert.equal(
    describe({ ...s, counts: [32, 0, 0, 32] }).qcis,
    submittedCode(s.backend, compile(s.d, s.pair)),
  )
  assert.ok(!validSpec({ ...s, d: bell(45) }, false))
  assert.ok(!verifiedRun(scoreSpec('tianyan_s', skew)))
  assert.ok(verifiedRun(scoreSpec('tianyan_tn', skew)))
  assert.ok(!verifiedRun(scoreSpec('tianyan_sa', cat)))
  for (const backend of ['tianyan_s', 'tianyan_tn']) {
    assert.ok(!validSpec({ ...s, backend, noise: [0, 1] }))
    assert.ok(!validSpec({ ...s, backend, pair: [1, 2] }))
  }
  assert.equal(convertCircuit('tianyan_s', 'X2M Q0\n'.repeat(65) + 'M Q0').ok, false)
  assert.equal(convertCircuit('tianyan_s', 'RZ Q0 0.001\nM Q0').ok, false)
})
test('reader accepts only the complete table with the correct original task and column order', () => {
  assert.deepEqual(rawReadout([], ticket), null)
  assert.deepEqual(rawReadout([raw()], ticket), { counts: [0, 64, 0, 0] })
  assert.deepEqual(rawReadout([raw([0, 1])], ticket), { counts: [0, 0, 64, 0] })
  for (const data of [
    null,
    [null],
    [raw(), raw()],
    [{ ...raw(), experimentTaskId: '4' }],
    [{ experimentTaskId: fakeID, probability: '{"00":1}' }],
    [raw([false, 1])],
    [raw([0, 2])],
    [raw([0])],
    [{ ...raw(), resultStatus: raw().resultStatus.slice(0, -1) }],
    [{ ...raw(), resultStatus: [[1, 0], ...raw().resultStatus.slice(1)] }],
  ])
    assert.deepEqual(rawReadout(data, ticket), { error: 'readout' })
})
test('live catalog caches a free-only snapshot and the reader preserves a numeric 64-bit task ID', async () => {
  let clock = 1_000_000,
    logins = 0,
    catalogs = 0
  const paths = []
  const transport = async (url, init) => {
    const p = new URL(url)
    assert.equal(p.origin, 'https://qc.zdxlz.com')
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    paths.push(p.pathname)
    if (p.pathname.endsWith('/opnId')) {
      logins++
      return echo({ access_token: 'fixture-session' })
    }
    assert.equal(init.headers.basicToken, 'fixture-session')
    if (p.pathname.endsWith('/list')) {
      catalogs++
      return echo([
        { code: 'tianyan_s', status: 0, isToll: 1 },
        { code: 'tianyan_tn', status: 0, isToll: 2 },
        { code: 'tianyan176', status: 1, isToll: 1 },
        { code: 'tianyan-294', status: 0, isToll: 2 },
      ])
    }
    assert.ok(p.pathname.endsWith('/result/find'))
    assert.deepEqual(JSON.parse(init.body), { query_ids: [fakeID] })
    return new Response(
      JSON.stringify({ code: 0, data: { experimentResultModelList: [raw()] } }).replace(
        '"' + fakeID + '"',
        fakeID,
      ),
    )
  }
  const api = tianyanReader('fixture-key', transport, () => clock)
  const [one, two, counts] = await Promise.all([api.resources(), api.resources(), api.query(ticket)])
  assert.deepEqual(one, two)
  assert.deepEqual(counts, { counts: [0, 64, 0, 0] })
  assert.equal(logins, 1)
  assert.equal(catalogs, 1)
  assert.equal(one.states.tianyan_s, true)
  assert.equal(one.states.tianyan_tn, false)
  assert.equal(one.states.tianyan176, false)
  assert.ok(!Object.hasOwn(one.states, 'tianyan-294'))
  assert.deepEqual(one, await api.resources())
  assert.equal(catalogs, 1)
  clock += 91 * 60000
  await api.resources()
  assert.equal(logins, 2)
  assert.equal(catalogs, 2)
  assert.ok(!paths.some((p) => p.includes('submit')))
  api.close()
})
test('unavailable catalog does not produce login storms or forward tokens through redirects', async () => {
  let calls = 0
  const api = tianyanReader('fixture-key', async (_url, init) => {
    calls++
    assert.equal(init.redirect, 'error')
    return Response.redirect('https://example.invalid/')
  })
  assert.equal(await api.resources(), null)
  assert.equal(await api.resources(), null)
  assert.equal(calls, 1)
  api.close()
})
test('an expired read session can renew without resubmitting or relogging in a loop', async () => {
  let clock = 2_000_000,
    visits = 0
  const api = tianyanReader(
    'fixture-key',
    async (url) => {
      if (url.endsWith('opnId')) return echo({ access_token: 'fixture-' + ++visits })
      if (visits === 1) return Response.json({ code: 401, message: 'invalid session' })
      return echo({ experimentResultModelList: [raw()] })
    },
    () => clock,
  )
  await assert.rejects(api.query(ticket))
  await assert.rejects(api.query(ticket))
  assert.equal(visits, 1)
  clock += 30001
  assert.deepEqual(await api.query(ticket), { counts: [0, 64, 0, 0] })
  assert.equal(visits, 2)
  api.close()
})
test('only an explicit execution failure finishes a failed run; other service errors can retry', async () => {
  let message = 'service unavailable'
  const api = tianyanReader('fixture-key', async (url) =>
    url.endsWith('opnId')
      ? echo({ access_token: 'fixture' })
      : Response.json({ code: 500, msg: message }),
  )
  await assert.rejects(api.query(ticket))
  for (message of ['运行失败', 'Run failure.']) {
    assert.deepEqual(await api.query(ticket), { error: 'rejected' })
  }
  api.close()
  await isolated(async ({ start, tick, submits, timers }) => {
    const service = start(() => ({ error: 'rejected' }))
    service.submit(make())
    await tick()
    assert.equal(service.get(make().id).error, 'rejected')
    assert.equal(timers.size, 0)
    assert.equal(submits(), 1)
  })
})
async function isolated(fn) {
  const base = realpathSync(tmpdir())
  const root = mkdtempSync(join(base, 'qits-receipt-test-'))
  const opts = { root, limit: 512, handoff: true, key: 'fixture-key' }
  let now = Date.now(),
    sent = 0
  const timers = new Map(),
    services = [],
    read = []
  function start(query, change = (f) => f) {
    const open = broker(
      opts,
      (_o, req, p, stage, done) => {
        sent++
        const row = change({
          time: new Date().toISOString(),
          job: req.id,
          ids: [fakeID],
          pair: req.pair,
          backend: req.backend,
          shots: req.shots,
        })
        writeFileSync(p, JSON.stringify(row))
        stage('waiting')
        done({ handoff: true })
      },
      {
        now: () => now,
        later: (f, ms) => {
          timers.set(f, ms)
          return f
        },
        clear: (f) => timers.delete(f),
        client: {
          close() {},
          query: async (ticket) => {
            read.push(ticket)
            return query(ticket)
          },
        },
      },
    )
    services.push(open)
    return open
  }
  async function tick() {
    const f = timers.keys().next().value
    assert.ok(f)
    timers.delete(f)
    await f()
  }
  try {
    await fn({ root, start, tick, timers, read, submits: () => sent, advance: (m) => (now += m) })
  } finally {
    for (const s of services) s.close()
    const dir = realpathSync(root)
    assert.equal(dir, root)
    assert.equal(dirname(dir), base)
    assert.ok(basename(dir).startsWith('qits-receipt-test-'))
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
test('service restart resumes a bound receipt once with no second submission or charge', () =>
  isolated(async ({ start, submits, read, tick, timers }) => {
    const job = make(),
      s = start(() => null)
    assert.equal(s.submit(job).stage, 'waiting')
    assert.equal(s.status().simLeft, 191)
    s.close()
    assert.equal(timers.size, 0)
    const again = start(() => ({ counts: [1, 2, 3, 58] }))
    assert.equal(again.submit(job).stage, 'waiting')
    await tick()
    assert.equal(again.status().simLeft, 191)
    assert.equal(submits(), 1)
    assert.equal(read.length, 1)
    assert.deepEqual(again.get(job.id).counts, [1, 2, 3, 58])
    assert.ok(!JSON.stringify(again.get(job.id)).includes(fakeID))
    again.close()
    const last = start(() => assert.fail())
    assert.equal(last.get(job.id).stage, 'completed')
    assert.equal(timers.size, 0)
  }))
test('misbound receipt is never queried after interruption', () =>
  isolated(async ({ start, timers, read }) => {
    const s = start(
      () => assert.fail(),
      (data) => ({ ...data, job: make(2).id }),
    )
    assert.equal(s.submit(make()).error, 'uncertain')
    assert.equal(timers.size, 0)
    assert.equal(read.length, 0)
  }))
test('a transient read failure does not occupy a different simulator or requeue a circuit', () =>
  isolated(async ({ start, tick, advance, submits }) => {
    const own = new Set()
    const visitor = () => ({ owns: (id) => own.has(id), admit: () => true })
    const s = start(() => {
      throw Error('offline')
    })
    assert.equal(s.submit(make(), visitor()).stage, 'waiting')
    assert.equal(s.submit(make(2), visitor()).error, 'busy')
    own.add(make().id)
    assert.equal(s.submit(make(3, 'tianyan_tn'), visitor()).error, 'busy')
    own.clear()
    assert.equal(s.submit(make(4, 'tianyan_tn'), visitor()).stage, 'waiting')
    await tick()
    assert.equal(s.get(make().id).stage, 'waiting')
    advance(31 * 60000)
    await tick()
    await tick()
    assert.equal(s.get(make().id).error, 'uncertain')
    assert.equal(submits(), 2)
  }))
test('a long hardware wait survives the former timeout and keeps its original budget', () =>
  isolated(async ({ start, tick, advance, submits }) => {
    let answer = null
    const s = start(() => answer)
    const original = make(1, 'tianyan176')
    assert.equal(s.submit(original).stage, 'waiting')
    advance(4 * 3600000)
    await tick()
    assert.equal(s.get(original.id).stage, 'waiting')
    assert.equal(s.status().remaining, 448)
    answer = { counts: [25, 2, 2, 35] }
    await tick()
    assert.deepEqual(s.get(original.id).counts, answer.counts)
    assert.equal(submits(), 1)
  }))
test('closing mid-read cannot let an old callback overwrite the next writer', () =>
  isolated(async ({ start, tick }) => {
    let release
    const old = start(() => new Promise((done) => (release = done)))
    old.submit(make())
    const pending = tick()
    old.close()
    const current = start(() => ({ counts: [64, 0, 0, 0] }))
    await tick()
    release({ counts: [0, 0, 0, 64] })
    await pending
    assert.deepEqual(current.get(make().id).counts, [64, 0, 0, 0])
  }))
test('browser slows status requests progressively on long queues', () => {
  const now = Date.now()
  for (const [age, expected] of [
    [0, 2400],
    [1, 10000],
    [10, 30000],
    [30, 60000],
  ]) {
    assert.equal(pollDelay(new Date(now - age * 60000).toISOString(), 2400, now), expected)
  }
})
