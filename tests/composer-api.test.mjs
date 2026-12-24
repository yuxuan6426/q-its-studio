// Composer API contract. Every HTTP client targets ephemeral loopback, the model
// and device are fixtures. The optional compiler check uses local SDKs offline.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { start, close } from '../server/app.mjs'
import { broker, childRunner } from '../server/cloud.mjs'
import { compiler, compilerSettings } from '../server/compiler.mjs'
import { arrange, questionFor, parseIdea } from '../server/copilot.mjs'
import { bare, compileDirect, identity, verify, rankPrograms } from '../src/composer/compiler.ts'
import { plan, simpleLimits, validAsk, validIdea } from '../src/composer/copilot.ts'
import { description, validRecord, verifiedRun } from '../src/composer/records.ts'
import { blank, beat, score, validScore } from '../src/composer/score.ts'
import { goal, prepare, standard, targetCheck } from '../src/composer/targets.ts'
import { textScore } from '../src/composer/text.ts'
import { bell } from '../src/lab/engine.ts'

const config = {
  key: 'fixture-model-key',
  model: 'fixture-model',
  endpoint: 'https://example.invalid/v1',
}
const secrets = (value) =>
  assert.doesNotMatch(JSON.stringify(value), /fixture-(model|private|cloud)|example\.invalid/)
const cloudKey = 'fixture-cloud-credential'
const id = (n) => n.toString(16).padStart(32, '0')
const ghz = prepare(goal('cat', 3))
const pending = score(3, [beat('H', 0, 0), beat('CX', 0, 1)])
const testQuery = {
  score: ghz,
  mode: 'draft',
  request: '只出现 001 和 110，概率 7:3',
  history: ['如何设置第一轨的旋转角？'],
  limits: standard,
}
const proposal = {
  type: 'target',
  target: goal('duo', 3, ['001', '110'], 0.7),
  sheet: '',
  reply: '让第一项的振幅大一些。试着把最后一条轨的读出切换到 X，观察概率分布。',
  limits: simpleLimits(standard),
}
const keep = {
  ...proposal,
  type: 'keep',
  target: null,
  reply: '先把断开的联动门接好，保留其余操作，再比较每一步的读出分布。',
}
const hint = { ...keep, type: 'answer', reply: '保持同一制备，比较两组读出。仅凭单组计数不能证明纠缠。' }
const circuit = {
  ...proposal,
  type: 'circuit',
  target: null,
  sheet: 'WIRES 3\nH Q0\nCX Q0 Q1\nCP Q1 Q2 45\nREAD Q1 X',
}
const response = (idea) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(idea) } }] }))
const runSpec = (n, s = ghz) => ({
  id: id(n),
  score: s,
  program: compileDirect(s),
  path: identity(s.n),
  backend: 'tianyan_sw',
  shots: 128,
  noise: [0, 0],
})
const benchJob = (n) => ({
  id: id(n),
  d: bell(),
  pair: [1, 7],
  shots: 128,
  noise: [0, 0],
  backend: 'tianyan176',
})
const payload = (s = ghz, priority = 'cz') => ({ score: s, priority })
const baseEnv = Object.fromEntries(
  ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG']
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
)
const pathOf = (p) => fileURLToPath(new URL(p, import.meta.url))
const bridge = pathOf('./composer-bridge.py')
const localPython = (args) =>
  execFileSync('python', ['-I', '-B', ...args], {
    env: baseEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 30000,
  })
const python = localPython(['-c', 'import sys;print(sys.executable)']).trim()

async function scratch(work) {
  const base = realpathSync(tmpdir()),
    root = mkdtempSync(join(base, 'qits-composer-'))
  try {
    return await work({ root, libs: root, python, limit: 256, key: cloudKey })
  } finally {
    const path = realpathSync(root)
    assert.equal(path, root)
    assert.equal(dirname(path), base)
    assert.ok(basename(path).startsWith('qits-composer-'))
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  }
}
async function serve(opts, run) {
  const { server, url } = await start({
    config: null,
    guideConfig: null,
    transport: async () => {
      throw Error('no upstream')
    },
    cloud: broker(),
    compilerPool: compiler(),
    ...opts,
  })
  try {
    assert.equal(server.address().address, '127.0.0.1')
    const get = (route) => fetch(url + '/api/' + route, { redirect: 'error' })
    const post = (route, data, headers = {}, signal) =>
      fetch(url + '/api/' + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: url, ...headers },
        redirect: 'error',
        body: JSON.stringify(data),
        signal,
      })
    const json = async (route, data) => {
      const res = await (data === undefined ? get(route) : post(route, data))
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      const body = await res.json()
      secrets(body)
      return body
    }
    return await run({ get, post, json })
  } finally {
    await close(server)
  }
}

test('Python score-v1 validation, physical readout and compiler encoding use offline fixtures', () => {
  assert.equal(localPython([bridge]), '')
})

test('a client can arrange, reverify compilation, queue, reconnect and reconstruct the same experiment', () =>
  scratch(async (opts) => {
    const calls = [],
      messages = []
    const launch = (_opts, req, _path, update, done) => calls.push({ req, update, done })
    const service = broker(opts, launch)
    const transport = async (url, options) => {
      messages.push({ url, options })
      return response(proposal)
    }
    const request = await serve(
      { config, guideConfig: config, transport, cloud: service },
      async ({ json }) => {
        const caps = await json('capabilities')
        assert.equal(caps.cloud, true)
        assert.equal(caps.model, true)
        assert.equal(caps.compiler, false)
        const q = structuredClone(testQuery)
        const { idea } = await json('arrange', q)
        assert.ok(validIdea(idea))
        const result = plan(q, idea)
        assert.equal(result.source, 'model')
        assert.equal(result.reason, '')
        assert.ok(targetCheck(result.score, proposal.target).match)
        const { programs } = await json('compile', payload(result.score, result.limits.priority))
        const list = rankPrograms(
          programs.map((p) => verify(result.score, bare(p))),
          result.limits.priority,
        )
        assert.deepEqual(programs, list)
        const req = { ...runSpec(1, result.score), program: bare(list[0]) }
        assert.ok(verifiedRun(req))
        const ticket = await json('perform', req)
        assert.equal(ticket.stage, 'queued')
        assert.equal(ticket.id, req.id)
        assert.equal(calls.length, 1)
        assert.deepEqual(calls[0].req, req)
        calls[0].update('submitting')
        assert.equal((await json('jobs/' + req.id)).stage, 'submitting')
        calls[0].update('waiting')
        const polling = await json('jobs/' + req.id)
        assert.equal(polling.stage, 'waiting')
        assert.deepEqual(await json('perform', req), polling)
        calls[0].done({ counts: [0, 90, 0, 0, 0, 0, 38, 0] })
        assert.equal((await json('capabilities')).simLeft, 191)
        assert.deepEqual(q, testQuery)
        return req
      },
    )
    await serve({ cloud: broker(opts, launch) }, async ({ json }) => {
      const result = await json('jobs/' + request.id)
      assert.equal(result.stage, 'completed')
      assert.deepEqual(await json('perform', request), result)
      const r = { ...request, at: result.at, raw: result.counts, seed: null }
      assert.ok(validRecord(r, true))
      assert.deepEqual(description(r).logical, [0, 90, 0, 0, 0, 0, 38, 0])
      assert.equal(calls.length, 1)
    })
    assert.equal(messages.length, 1)
    const [{ url, options }] = messages
    assert.equal(url, config.endpoint)
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'error')
    assert.ok(options.headers.Authorization === 'Bearer ' + config.key)
    const body = JSON.parse(options.body)
    assert.deepEqual(
      body.messages.map((m) => m.role),
      ['system', 'user'],
    )
    secrets(body.messages)
    const input = JSON.parse(body.messages[1].content)
    assert.equal(input.validation, '')
    assert.deepEqual(input.limits, simpleLimits(testQuery.limits))
    assert.equal(input.request, testQuery.request)
    assert.equal(input.freezeOriginal, false)
    assert.deepEqual(input.history, testQuery.history)
    assert.equal(input.score, textScore(ghz))
    assert.deepEqual(Object.fromEntries(input.priorResults), { '000': 0.5, 111: 0.5 })
  }))

test('all composer endpoints require same-origin JSON and bounded requests before any work', async () => {
  let calls = 0
  const unexpected = () => {
    calls++
    throw Error('unexpected dispatch')
  }
  await serve(
    {
      config,
      guideConfig: config,
      transport: unexpected,
      compilerPool: { run: unexpected },
      cloud: { perform: unexpected },
    },
    async ({ post, get }) => {
      for (const [path, data, limit] of [
        ['arrange', testQuery, 12000],
        ['compile', payload(), 12000],
        ['perform', runSpec(2), 30000],
      ]) {
        assert.equal((await get(path)).status, 404)
        assert.equal((await post(path, data, { origin: 'https://example.invalid' })).status, 403)
        assert.equal((await post(path, data, { 'sec-fetch-site': 'cross-site' })).status, 403)
        assert.equal((await post(path, data, { 'content-type': 'text/plain' })).status, 415)
        assert.equal((await post(path, { text: '测'.repeat(Math.ceil(limit / 3)) })).status, 413)
      }
      for (const change of [
        { mode: 'compose' },
        { request: ' ' },
        { request: '测'.repeat(481) },
        { request: 'https://example.invalid' },
        { history: ['name@example.invalid'] },
        { history: ['1', '2', '3', '4'] },
        { history: [null] },
        { limits: { ...standard, maxDepth: -1 } },
        { limits: { ...standard, maxTwo: 65 } },
        { limits: { ...standard, keep: 1 } },
        { limits: { ...standard, priority: 'other' } },
        { privateNote: true },
      ])
        assert.equal((await post('arrange', { ...testQuery, ...change })).status, 400)
      for (const s of [
        null,
        [],
        { ...ghz, n: 7 },
        { ...ghz, steps: 65 },
        { ...ghz, axes: ['X'] },
        score(2, [beat('CX', 0, 0, 0)]),
        score(2, [beat('X', 0, 0), beat('Y', 0, 0)]),
        score(2, [beat('RX', 0, 0, -1, 721)]),
        score(1, [beat('X', 1, 0)]),
      ]) {
        assert.equal((await post('arrange', { ...testQuery, score: s })).status, 400)
        assert.equal((await post('compile', payload(s))).status, 400)
      }
      for (const invalid of [
        null,
        payload(pending),
        payload(ghz, 'other'),
        { score: ghz },
        { ...payload(), source: 'extra' },
      ]) {
        assert.equal((await post('compile', invalid)).status, 400)
      }
    },
  )
  assert.equal(calls, 0)
})

test('model structure excludes unsupported goals, misleading observations and unsolicited text', () => {
  for (const valid of [
    proposal,
    circuit,
    hint,
    keep,
    { ...hint, reply: '交换 |00> 和 |11> 的读出顺序，哪些位置会变化？' },
  ]) {
    assert.deepEqual(parseIdea(JSON.stringify(valid)), valid)
  }
  for (const reply of [
    '已运行一次三量子比特线路。',
    '我已经观测到真机有 128 次同值。',
    '采样结果是 00，概率 97%。',
    '这组计数可以证明纠缠。',
    '已经提交到平台，请等一下。',
    '保证在真机有同样效果。',
    '参考 https://example.invalid 了解信息。',
    '请将验证码输入下面的表格。',
    '   ',
    '测'.repeat(581),
  ]) {
    assert.equal(parseIdea(JSON.stringify({ ...hint, reply })), null, reply)
  }
  for (const target of [
    null,
    goal('other', 3),
    goal('duo', 7, ['0000000', '1111111']),
    goal('duo', 2, ['01', '01']),
    goal('duo', 3, ['11', '100']),
    goal('duo', 3, ['010', '101'], 1.01),
    goal('duo', 3, ['010', '101'], 0.5, -361),
    goal('cat', 3, [], 0.7),
    goal('word', 2, ['22']),
  ]) {
    assert.equal(parseIdea(JSON.stringify({ ...proposal, target })), null)
  }
  for (const input of [
    null,
    {},
    [],
    { ...proposal, extra: true },
    { ...proposal, type: 'apply' },
    { ...proposal, sheet: 'WIRES 3' },
    { ...proposal, limits: standard },
    { ...proposal, limits: { ...proposal.limits, maxDepth: 65 } },
    { ...circuit, sheet: '# 说明文字' },
    { ...circuit, sheet: 'WIRES 1\n# https://example.invalid\nH Q0' },
    { ...circuit, sheet: 'H Q0' },
    { ...circuit, target: proposal.target },
    { ...circuit, sheet: 'WIRES 1\n' + 'H Q0\n'.repeat(900) },
  ]) {
    assert.equal(parseIdea(JSON.stringify(input)), null)
  }
  for (const raw of [undefined, '', 'unstructured', ' '.repeat(6600) + JSON.stringify(hint)])
    assert.equal(parseIdea(raw), null)
})

test('one validation retry fixes an invalid draft, rejects repeated invalid drafts and preserves constraint feedback', async () => {
  const q = { ...testQuery, request: '先在第一轨打 H，接着联动到第二轨，再加一个条件相位。' }
  const invalid = { ...circuit, sheet: 'WIRES 2\nXX Q0' }
  const pendingIdea = { ...circuit, sheet: 'WIRES 3\nCX Q1 ?' }
  let calls = []
  const dispatch = (query, ideas) =>
    arrange(query, {
      config,
      transport: async (_url, { body }) => {
        calls.push(JSON.parse(JSON.parse(body).messages[1].content))
        return response(ideas[calls.length - 1])
      },
    })
  assert.deepEqual(await dispatch(q, [invalid, circuit]), circuit)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].validation, '')
  assert.ok(calls[1].validation)
  assert.ok(validScore(plan(q, circuit).score))
  calls = []
  assert.equal(await dispatch(q, [invalid, pendingIdea]), null)
  assert.equal(calls.length, 2)
  calls = []
  const limited = { ...q, limits: { ...standard, maxTwo: 0 } }
  const received = await dispatch(limited, [circuit, circuit])
  assert.equal(received, null)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].validation.code, 'limits')
  assert.equal(calls[1].validation.actual.counts.two, 2)
  const result = plan(limited, circuit)
  assert.equal(result.score, null)
  assert.match(result.reason, /双轨门/)
  assert.equal(result.limits.maxTwo, 0)
})

test('the server can only offer an explanation in hint mode or the actual repaired score in tune mode', async () => {
  const records = []
  await serve(
    {
      config,
      guideConfig: config,
      maxRequests: 2,
      transport: async (_url, { body }) => {
        const input = JSON.parse(JSON.parse(body).messages[1].content)
        records.push(input)
        return response(input.validation ? (input.mode === 'tune' ? keep : hint) : proposal)
      },
    },
    async ({ json }) => {
      for (const mode of ['tune', 'hint']) {
        const q = {
          ...testQuery,
          score: pending,
          mode,
          request: mode === 'tune' ? '补全这条断线，再检查逻辑。' : '给我一点提示。',
        }
        const { idea } = await json('arrange', q)
        const result = plan(q, idea)
        assert.equal(result.source, 'model')
        const input = questionFor(q)
        assert.equal(input.priorResults, null)
        assert.match(input.score, /\?/)
        if (mode === 'tune') {
          assert.equal(result.intent, 'keep')
          assert.ok(validScore(result.score))
          assert.equal(input.tuning.proposed, textScore(result.score))
          assert.deepEqual(input.tuning.changes, result.changes)
          assert.equal(result.limits.keep, true)
        } else {
          assert.equal(result.intent, 'answer')
          assert.equal(result.score, null)
        }
      }
      assert.deepEqual(await json('arrange', testQuery), { idea: null })
    },
  )
  assert.deepEqual(
    records.map((x) => x.mode),
    ['tune', 'tune', 'hint', 'hint'],
  )
})

test('unavailable model, transport failure, oversize, timeout and cancellation leave the local planner usable', async () => {
  const offline = await serve({}, ({ json }) => json('arrange', testQuery))
  assert.deepEqual(offline, { idea: null })
  assert.ok(targetCheck(plan(testQuery, offline.idea).score, proposal.target).match)
  for (const transport of [
    async () => {
      throw Error('fixture-model-key')
    },
    async () => new Response('not ready', { status: 503 }),
    async () => new Response('malformed body'),
    async () => new Response('测'.repeat(12000)),
    async () => response({ unexpected: true }),
  ]) {
    assert.equal(await arrange(testQuery, { config, transport }), null)
  }
  const ctrl = new AbortController()
  let attempts = 0
  const transport = async (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      attempts++
      signal.addEventListener('abort', () => reject(Error('cancelled')), { once: true })
    })
  const timer = setTimeout(() => ctrl.abort(), 3000)
  try {
    assert.equal(await arrange(testQuery, { config, timeout: 20, signal: ctrl.signal, transport }), null)
    assert.equal(ctrl.signal.aborted, false)
    const pending = arrange(testQuery, { config, transport, signal: ctrl.signal })
    ctrl.abort()
    assert.equal(await pending, null)
    assert.equal(await arrange(testQuery, { config, transport, signal: ctrl.signal }), null)
    assert.equal(attempts, 2)
  } finally {
    clearTimeout(timer)
  }
})

test('local drafts respect width, probabilities, phases, link budgets and question-only intent', () => {
  const before = structuredClone(testQuery)
  for (const [request, target] of [
    ['只出现 001 和 110，概率 7:3', proposal.target],
    ['制备三比特 GHZ，相对相位 90°', goal('duo', 3, ['000', '111'], 0.5, 90)],
    ['制备四位 GHZ 态', goal('cat', 4)],
    ['六轨 GHZ，最多五个联动门', goal('cat', 6)],
    ['四个量子比特的 W 态', goal('one', 4)],
    ['四轨全一态', goal('ones', 4)],
    ['制备四轨均匀叠加态', goal('uniform', 4)],
    ['制备 001 和 110，概率 70%，第二项多转 90°', goal('duo', 3, ['001', '110'], 0.7, 90)],
  ]) {
    const q = { ...testQuery, request }
    assert.ok(validAsk(q))
    const answer = plan(q)
    assert.equal(answer.source, 'local')
    assert.ok(validScore(answer.score), request)
    assert.ok(targetCheck(answer.score, target).match, request)
    if (target.n === 6) {
      assert.equal(answer.limits.maxTwo, 5)
      assert.equal(answer.limits.maxGates, 64)
    }
  }
  for (const request of [
    '请制备七轨 GHZ 态',
    '使用 7 轨制作 GHZ 态',
    '制备 12 qubits 的 GHZ 态',
    '只出现 001 和 10，概率 7:3',
    '只出现 01 和 10，概率 0:0',
    '三轨 GHZ，相位 460°',
    'GHZ 态为什么出现两个峰？',
    '请解释 GHZ 态。',
    '如何做出 W 态？',
  ]) {
    const result = plan({ ...testQuery, request })
    assert.equal(result.score, null, request)
    assert.ok(result.reply.length > 5)
  }
  for (const [request, mode] of [
    ['只用单比特门，保持逻辑调整原稿', 'tune'],
    ['三轨 GHZ，禁止双比特门', 'draft'],
  ]) {
    const answer = plan({ ...testQuery, request, mode })
    assert.equal(answer.limits.maxTwo, 0)
    assert.equal(answer.score, null)
    assert.match(answer.reason, /双轨门/)
  }
  assert.deepEqual(before, testQuery)
})

test('a valid model proposal cannot silently replace a clear target, change frozen logic or answer a question by editing', () => {
  const other = { ...proposal, target: goal('cat', 3) }
  for (const [request, idea] of [
    [testQuery.request, other],
    [testQuery.request, { ...proposal, target: goal('duo', 3, ['001', '110'], 0.5) }],
    ['制备三比特 GHZ，相对相位 90°', other],
    ['制作七轨 GHZ', other],
    ['四轨 GHZ', other],
  ]) {
    const rejected = plan({ ...testQuery, request }, idea)
    assert.equal(rejected.score, null, request)
    assert.ok(rejected.reason || rejected.intent === 'answer')
  }
  const q = { ...testQuery, limits: { ...standard, keep: true } }
  assert.equal(plan(q, proposal).score, null)
  assert.equal(plan({ ...testQuery, request: 'GHZ 态为什么出现两个峰？' }, other).score, null)
})

function installFixture(opts, name) {
  const dir = join(opts.libs, name)
  mkdirSync(dir)
  const trace = join(opts.root, 'compiler-trace')
  const load =
    name === 'cqlib'
      ? 'fixtures["compiler_modules"](' + JSON.stringify(trace) + ')'
      : 'fixtures["child_device"]()'
  writeFileSync(
    join(dir, '__init__.py'),
    [
      'from runpy import run_path',
      'import sys',
      'fixtures = run_path(' + JSON.stringify(bridge) + ')',
      'sdk = ' + load,
      'for name, module in sdk.items():',
      '    if name == __name__:',
      '        globals().update(vars(module))',
      '    else:',
      '        sys.modules[name] = module',
    ].join('\n'),
  )
  return trace
}

test('compiler sessions deduplicate equivalent work and reject a candidate with a hidden phase error', () =>
  scratch(async (opts) => {
    const trace = installFixture(opts, 'cqlib')
    const pool = compiler({ python, libs: opts.libs })
    const engines = (ps) => ps.map((p) => p.engine).sort()
    const offline = ['direct'],
      pair = ['cqlib', 'direct']
    try {
      // Four outstanding scores fit the worker. The fifth must remain usable immediately.
      const pending = [1, 2, 3, 4, 5].map((n) => pool.run(blank(n)))
      const coalesced = pool.run(blank(2, 16), 'gates')
      assert.deepEqual(engines(await pending[4]), offline)
      for (const list of (await Promise.all(pending)).slice(0, 4)) assert.deepEqual(engines(list), pair)
      assert.deepEqual(engines(await coalesced), pair)
      assert.deepEqual(engines(await pool.run(blank(1), 'depth')), pair)
      const phases = () => readFileSync(trace, 'utf8').trim().split(/\r?\n/)
      assert.equal(phases().length, 8)
      assert.deepEqual(engines(await pool.run(blank(5))), pair)
      assert.equal(phases().length, 10)
      // The fixture only compiles identity correctly. Failed verification cannot poison the cache.
      const h = score(1, [beat('H', 0, 0)])
      for (const priority of ['gates', 'cz'])
        assert.deepEqual(engines(await pool.run(h, priority)), offline)
      assert.equal(phases().length, 14)
      const scheduled = [pool.run(blank(6)), pool.run(ghz)]
      pool.close()
      for (const list of await Promise.all(scheduled)) assert.deepEqual(engines(list), offline)
    } finally {
      pool.close()
    }
  }))

test('compiler startup failure falls back to a verified local program', () =>
  scratch(async (opts) => {
    const pool = compiler({ python: join(opts.root, 'missing-runtime'), libs: opts.root })
    try {
      for (const s of [ghz, blank(4)]) {
        const list = await pool.run(s)
        assert.deepEqual(list, [verify(s, compileDirect(s))])
      }
    } finally {
      pool.close()
    }
  }))

test('installed local compiler SDKs pass independent matrix verification over the HTTP contract', async (t) => {
  const runtime = process.env.QITS_RUNTIME_HOME || pathOf('../../.runtime')
  const opts = compilerSettings({
    QITS_CLOUD_PYTHON: python,
    QITS_CLOUD_LIB: process.env.QITS_CLOUD_LIB || join(runtime, 'cloud', 'lib'),
    QITS_COMPILER_LIB: process.env.QITS_COMPILER_LIB || join(runtime, 'compiler', 'lib'),
  })
  if (!opts)
    return t.skip('Optional local compiler SDKs are absent. The offline fixture suite still runs.')
  const pool = compiler(opts)
  await serve({ compilerPool: pool }, async ({ json }) => {
    const cap = await json('capabilities')
    assert.equal(cap.compiler, true)
    assert.equal(cap.qiskit, !!opts.extra)
    const last = score(
      6,
      [beat('CP', 0, 0, 5, -130), beat('SWAP', 3, 1, 2)],
      ['Y', 'Z', 'X', 'Y', 'X', 'Z'],
    )
    const expected = opts.extra
      ? ['cqlib', 'direct', 'enhanced', 'qiskit']
      : ['cqlib', 'direct', 'enhanced']
    const samples = [
      blank(1),
      prepare(goal('minus', 2)),
      ghz,
      prepare(goal('one', 4)),
      prepare(goal('cluster', 5)),
      last,
    ]
    for (const s of samples) {
      for (const priority of ['cz', 'gates', 'depth']) {
        const { programs } = await json('compile', payload(s, priority))
        assert.deepEqual(programs.map((p) => p.engine).sort(), expected)
        const checked = programs.map((p) => verify(s, bare(p)))
        assert.deepEqual(rankPrograms(checked, priority), programs)
        for (const p of checked) assert.ok(p.error <= 3e-8)
      }
    }
  })
})

test('the actual Python subprocess keeps ascending physical readout separate from logical SWAP labels', () =>
  scratch(async (opts) => {
    installFixture(opts, 'cqlib_tianyan')
    const terminal = Promise.withResolvers(),
      stages = []
    const cloud = broker(opts, (options, spec, file, update, done) => {
      childRunner(
        options,
        spec,
        file,
        (event) => {
          stages.push(event)
          update(event)
        },
        (result) => {
          done(result)
          terminal.resolve()
        },
      )
    })
    const s = score(3, [beat('X', 0, 0), beat('SWAP', 0, 1, 1)])
    const req = { ...runSpec(15, s), backend: 'tianyan176', path: [26, 20, 13] }
    await serve({ cloud }, async ({ json }) => {
      assert.ok(verifiedRun(req))
      assert.equal((await json('perform', req)).stage, 'queued')
      await terminal.promise
      const final = await json('jobs/' + req.id)
      assert.equal(final.stage, 'completed')
      assert.deepEqual(stages, ['submitting', 'waiting'])
      assert.deepEqual(final.counts, [0, 0, 0, 0, 128, 0, 0, 0])
      const row = { ...req, raw: final.counts, at: final.at, seed: null }
      assert.ok(validRecord(row, true))
      const result = description(row)
      assert.deepEqual(result.logical, [0, 0, 128, 0, 0, 0, 0, 0])
      assert.deepEqual(result.mapping, [20, 26, 13])
      assert.equal(result.tv, 0)
      assert.equal((await json('capabilities')).remaining, 128)
      secrets(readFileSync(join(opts.root, req.id + '.json'), 'utf8'))
    })
  }))

test('invalid run parameters, mismatched unitaries and unverified compiler fields never reserve budget', () =>
  scratch(async (opts) => {
    let dispatched = 0
    const service = broker(opts, (_settings, _spec, _file, _update, done) => {
      dispatched++
      done({ error: 'uncertain' })
    })
    const sample = runSpec(30),
      program = sample.program
    // Z is indistinguishable from identity on the default input, but differs on a coherent superposition.
    const hiddenPhase = compileDirect(score(3, [beat('Z', 1, 0)]))
    const tooLong = {
      ...compileDirect(blank(1)),
      gates: Array.from({ length: 322 }, (_, i) => [i % 2 ? 'Y2P' : 'Y2M', 0, 0]),
    }
    const invalid = [
      null,
      [],
      {},
      benchJob(1),
      { ...runSpec(3, blank(3)), program: hiddenPhase },
      { ...runSpec(3, blank(1)), program: tooLong },
      ...[
        { id: 'invalid' },
        { backend: 'local' },
        { backend: 'tianyan_swn' },
        { backend: 'other' },
        { noise: [30, 1] },
        { backend: 'tianyan_swn', noise: [0, 31] },
        { shots: 130 },
        { shots: '128' },
        { path: [0, 1, 2, 3] },
        { path: [2, 1, 0] },
        { path: [0, 0, 1] },
        { backend: 'tianyan176', path: [13, 20, 66] },
        { backend: 'tianyan176', path: [13, 26, 20] },
        { score: pending },
        { score: { ...ghz, axes: ['X', 'X', 'X'] } },
        { program: verify(ghz, program) },
        { program: { ...program, engine: 'unknown' } },
        { program: { ...program, layout: [1, 0, 0] } },
        { program: { ...program, gates: [['CZ', 0, 2]] } },
        { qcis: 'M Q0' },
        { token: 'private fixture' },
        { note: 'notes are local' },
      ].map((fields) => ({ ...sample, ...fields })),
    ]
    await serve({ cloud: service }, async ({ json }) => {
      for (const bad of invalid) assert.deepEqual(await json('perform', bad), { error: 'input' })
      assert.equal(dispatched, 0)
      const cap = await json('capabilities')
      assert.equal(cap.remaining, 256)
      assert.equal(cap.simLeft, 192)
    })
  }))

test('composer and bench share a single dispatch slot, id namespace and hardware allowance', () =>
  scratch(async (opts) => {
    const tasks = []
    const launch = (_opts, _req, _file, update, done) => tasks.push({ update, done })
    const req = { ...runSpec(41), backend: 'tianyan176', path: [13, 20, 26] }
    const { n, steps, axes, notes } = req.score
    const { layout, gates, engine } = req.program
    const reordered = {
      ...req,
      score: { steps, n, notes: notes.map(({ op, q, to, deg, at }) => ({ to, at, deg, q, op })), axes },
      program: { layout, gates, engine },
    }
    await serve({ cloud: broker(opts, launch) }, async ({ json }) => {
      const ticket = await json('perform', req)
      assert.equal(ticket.stage, 'queued')
      assert.deepEqual(await json('perform', reordered), ticket)
      assert.deepEqual(await json('perform', { ...req, shots: 64 }), { error: 'stale' })
      assert.deepEqual(await json('jobs', benchJob(41)), { error: 'stale' })
      assert.deepEqual(await json('jobs', benchJob(42)), { error: 'busy' })
      assert.equal(tasks.length, 1)
      tasks[0].done({ counts: [64, 0, 0, 0, 0, 0, 0, 64] })
      assert.equal((await json('jobs', benchJob(42))).stage, 'queued')
      assert.deepEqual(await json('perform', runSpec(43)), { error: 'busy' })
      tasks[1].done({ counts: [64, 0, 0, 64] })
      assert.equal((await json('capabilities')).remaining, 0)
    })
    await serve({ cloud: broker(opts, launch) }, async ({ json }) => {
      assert.equal((await json('perform', reordered)).stage, 'completed')
      assert.deepEqual(await json('perform', { ...req, id: id(44) }), { error: 'budget' })
      assert.deepEqual(await json('jobs', benchJob(45)), { error: 'budget' })
      assert.equal((await json('perform', runSpec(46))).stage, 'queued')
      tasks[2].done({ counts: [64, 0, 0, 64] })
      assert.equal((await json('jobs/' + id(46))).error, 'uncertain')
      assert.equal(tasks.length, 3)
    })
  }))

test('all six widths and shot settings round-trip through noiseless and profile-based simulator receipts', () =>
  scratch(async (opts) => {
    const received = []
    const requests = []
    for (let width = 1; width <= 6; width++) {
      const s = prepare(goal('cat', width))
      const shots = 2 ** (width + 5)
      requests.push({ ...runSpec(60 + width, s), shots })
      requests.push({ ...runSpec(70 + width, s), shots, backend: 'tianyan_swn', noise: [4, 12] })
    }
    const launch = (_opts, req, _file, update, done) => {
      received.push(req)
      update('waiting')
      const counts = Array(1 << req.score.n).fill(0)
      counts[0] = req.shots / 2
      counts[counts.length - 1] = req.shots / 2
      done({ counts })
    }
    await serve({ cloud: broker({ ...opts, limit: 0 }, launch) }, async ({ json }) => {
      const cap = await json('capabilities')
      assert.equal(cap.hardware, false)
      assert.equal(cap.cloud, true)
      assert.deepEqual(
        await json('perform', { ...runSpec(81), backend: 'tianyan176', path: [13, 20, 26] }),
        { error: 'unavailable' },
      )
      for (const req of requests) {
        const result = await json('perform', req)
        assert.equal(result.stage, 'completed')
        const r = { ...req, raw: result.counts, at: result.at, seed: null }
        assert.ok(validRecord(r, true))
        assert.equal(result.counts.length, 1 << req.score.n)
        if (req.backend === 'tianyan_sw') assert.ok(description(r).tv < 1e-12)
        else assert.ok(description(r).tv > 0)
      }
      assert.deepEqual(received, requests)
      assert.equal((await json('capabilities')).simLeft, 192 - requests.length)
    })
    await serve({ cloud: broker(opts, launch) }, async ({ json }) => {
      for (const req of requests) {
        const original = await json('jobs/' + req.id)
        assert.deepEqual(await json('perform', req), original)
        assert.equal(original.counts.length, 1 << req.score.n)
      }
      assert.equal(received.length, requests.length)
    })
    await serve({}, async ({ json }) => {
      assert.deepEqual(await json('perform', requests[0]), { error: 'unavailable' })
    })
  }))

test('offline examples, question-only hints and local SWAP edits retain the original score', () => {
  const saved = structuredClone(testQuery)
  for (const [request, target] of [
    ['只让 001 和 110 亮，概率 7 比 3', proposal.target],
    ['用 3 个门做三比特 GHZ 态', goal('cat', 3)],
    ['把它改成只有一盏灯亮的 W 态', goal('one', 3)],
  ]) {
    const suggestion = plan({ ...testQuery, request })
    assert.ok(targetCheck(suggestion.score, target).match, request)
  }
  assert.equal(plan({ ...testQuery, request: '怎样用另一种测量检查相位？' }).score, null)
  const swap = plan({ ...testQuery, request: '交换 Q0 和 Q2' })
  assert.deepEqual(swap.score.notes.slice(0, -1), ghz.notes)
  assert.deepEqual(swap.score.notes.at(-1), beat('SWAP', 0, 3, 2))
  assert.equal(plan({ ...testQuery, request: '交换 Q0 和 Q5' }).score, null)
  const tuned = plan({
    ...testQuery,
    score: pending,
    mode: 'tune',
    request: '补全未连接的门，保持已有逻辑，调优并试跑。',
  })
  assert.ok(validScore(tuned.score))
  assert.equal(tuned.intent, 'keep')
  assert.equal(pending.notes[1].to, -1)
  assert.deepEqual(testQuery, saved)
})

test('phase units, explicit gate counts and negative or contradictory probabilities are handled before editing', () => {
  for (const [request, target] of [
    ['三比特 GHZ，相位 π/2', goal('duo', 3, ['000', '111'], 0.5, 90)],
    ['GHZ 相对相位 1.570796 rad', goal('duo', 3, ['000', '111'], 0.5, (1.570796 * 180) / Math.PI)],
    ['请给三比特 GHZ 添加 π 相位差', goal('minus', 3)],
  ]) {
    const result = plan({ ...testQuery, request })
    assert.ok(validScore(result.score), request)
    assert.ok(targetCheck(result.score, target).match, request)
  }
  const constrained = plan({ ...testQuery, request: '用2个门做三比特 GHZ 态' })
  assert.equal(constrained.score, null)
  assert.equal(constrained.limits.maxGates, 2)
  assert.match(constrained.reason, /门数/)
  for (const request of [
    '制备 001 和 110，第一项概率 -10%',
    '制备 001 和 110，概率 70% 和 70%',
    '不修改当前线路，只想了解 GHZ。',
  ]) {
    assert.equal(plan({ ...testQuery, request }).score, null, request)
  }
})

test('leaving the page aborts its model transport and releases the request slot', async () => {
  const started = Promise.withResolvers(),
    aborted = Promise.withResolvers()
  let calls = 0
  const transport = async (_url, { signal }) => {
    if (++calls > 1) return response(proposal)
    started.resolve()
    return new Promise((_resolve, reject) =>
      signal.addEventListener(
        'abort',
        () => {
          aborted.resolve(true)
          reject(Error('navigation'))
        },
        { once: true },
      ),
    )
  }
  await serve({ config, guideConfig: config, transport }, async ({ post, json }) => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      ctrl.abort()
      aborted.resolve(false)
      started.resolve()
    }, 4000)
    try {
      const cancelled = post('arrange', testQuery, {}, ctrl.signal).catch((error) => error)
      await started.promise
      ctrl.abort()
      assert.equal((await cancelled).name, 'AbortError')
      assert.equal(await aborted.promise, true)
      assert.equal(calls, 1)
      assert.deepEqual(await json('arrange', testQuery), { idea: proposal })
    } finally {
      clearTimeout(timer)
    }
  })
})
