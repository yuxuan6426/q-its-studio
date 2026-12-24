// Studio service contract. All upstreams are in-process fixtures, the Python
// binding is substituted, and HTTP only targets ephemeral loopback ports.
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { close, start } from '../server/app.mjs'
import { broker, childRunner, settings } from '../server/cloud.mjs'
import { askGuide, decode } from '../server/guide.mjs'
import { actions, fallback, facts, resolveQuery, validQuery } from '../src/lab/guide.ts'
import { allRows, countId } from '../src/lab/evidence.ts'
import { bell, compile, design, gate, prep, shotsList } from '../src/lab/engine.ts'

const config = {
  key: 'fixture-model-credential',
  model: 'fixture-model',
  endpoint: 'https://example.invalid/v1/chat/completions',
}
const cloudKey = 'fixture-cloud-credential'
const fakeTask = 'fixture-private-task'
const noSecrets = (msg) =>
  assert.doesNotMatch(JSON.stringify(msg), /fixture-(cloud|model|private)|example\.invalid/)
const bridgeFixture = fileURLToPath(new URL('./cloud-bridge.py', import.meta.url))
const numberId = (n) => n.toString(16).padStart(32, '0')
const sim = { backend: 'tianyan_sw', pair: [0, 1], shots: 128, d: bell(), noise: [0, 0] }
const chip = { ...sim, backend: 'tianyan176', pair: [1, 7] }
const job = (i, spec = chip) => ({ ...spec, id: numberId(i) })
const query = {
  spec: chip,
  counts: [48, 66, 8, 6],
  history: ['为什么要检查位序？'],
  question: '这里的误差可以用交换左右位解释吗？',
}
const tip = {
  answer: '换位只会交换两个异值格的计数。同值率保持不变，需要另取一组相同制备进行对照。',
  question: '如果改变读出方向，同值率会怎样变化？',
  action: 'switch',
}
const modelOutput = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }] }))
const answer = () => modelOutput(JSON.stringify(tip))
const offline = async () => {
  throw Error('Unexpected outbound request')
}
const testEnv = () =>
  Object.fromEntries(
    ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG']
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  )

async function scratch(run) {
  const base = realpathSync(tmpdir())
  const root = mkdtempSync(join(base, 'qits-service-test-'))
  const clients = []
  const options = { root, key: cloudKey, limit: 256 }
  function open(launch, params = options) {
    const service = broker(params, launch)
    clients.push(service)
    return service
  }
  try {
    return await run({ root, options, open })
  } finally {
    for (const client of clients) client.close()
    const target = realpathSync(root)
    assert.equal(target, root)
    assert.equal(dirname(target), base)
    assert.ok(basename(target).startsWith('qits-service-test-'))
    rmSync(target, { recursive: true, force: true, maxRetries: 3 })
  }
}
async function serve(options, run) {
  const { server, url } = await start({
    config: null,
    guideConfig: null,
    transport: offline,
    cloud: broker(),
    ...options,
  })
  try {
    assert.equal(server.address().address, '127.0.0.1')
    const post = (route, data, headers = {}) =>
      fetch(url + '/api/' + route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', origin: url, ...headers },
        body: JSON.stringify(data),
        redirect: 'error',
      })
    const get = (path) => fetch(url + '/api/' + path, { redirect: 'error' })
    await run({ url, post, get })
  } finally {
    await close(server)
  }
}
function queue() {
  const calls = []
  const launch = (_settings, spec, file, update, done) => calls.push({ spec, file, update, done })
  return { calls, launch }
}

test('cloud bridge validates device, mapping, calibration and terminal states using only an offline SDK', () => {
  const r = execFileSync('python', ['-I', '-B', bridgeFixture], {
    encoding: 'utf8',
    env: testEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  assert.equal(r, '')
})
test('every integer phase and the longest two-axis compilation fit the Python bridge contract', () => {
  const variants = [chip, sim, { ...sim, backend: 'tianyan_swn', noise: [30, 1] }]
  const requests = []
  for (let degree = -360; degree <= 360; degree++) {
    const { pair, backend, noise } = variants[Math.abs(degree) % variants.length]
    const d = design([gate('RZ', 0, degree)], [-180, 180])
    requests.push({
      pair,
      backend,
      noise,
      qcis: compile(d, pair),
      shots: shotsList[Math.abs(degree) % shotsList.length],
    })
  }
  for (const axes of [
    ['Y', 'Y'],
    [-179, 179],
    [0, 0],
  ]) {
    const d = design(
      Array.from({ length: 24 }, (_, i) => gate('RZ', i % 2, 359)),
      axes,
    )
    const pair = [64, 65]
    requests.push({ backend: chip.backend, pair, noise: [0, 0], shots: 2048, qcis: compile(d, pair) })
  }
  // Import only the pure input validator. No SDK imports or device calls.
  const code = [
    'import sys, json, runpy',
    "validate = runpy.run_path(sys.argv[1])['validate']",
    'requests = json.load(sys.stdin)',
    'for item in requests:',
    "    assert validate(item)[3] == item['qcis']",
    'print(len(requests))',
  ].join('\n')
  const bridge = fileURLToPath(new URL('../tools/tianyan_bridge.py', import.meta.url))
  const count = execFileSync('python', ['-I', '-B', '-c', code, bridge], {
    encoding: 'utf8',
    input: JSON.stringify(requests),
    env: testEnv(),
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  assert.equal(Number(count), requests.length)
})
test('cloud settings require a local runtime, interface and explicit hardware ceiling', () =>
  scratch(({ root }) => {
    const env = {
      QITS_CLOUD_KEY: cloudKey,
      QITS_CLOUD_PYTHON: process.execPath,
      QITS_CLOUD_LIB: root,
      QITS_CLOUD_HOME: root,
    }
    assert.equal(settings(env), null)
    mkdirSync(join(root, 'cqlib_tianyan'))
    for (const key of Object.keys(env)) assert.equal(settings({ ...env, [key]: '' }), null)
    for (const val of [undefined, '-1', '2.5', '262145', 'unknown'])
      assert.equal(settings({ ...env, QITS_QPU_SHOTS: val }).limit, 0)
    assert.equal(settings({ ...env, QITS_QPU_SHOTS: '65536' }).limit, 65536)
    const disabled = broker()
    assert.equal(disabled.status().cloud, false)
    assert.deepEqual(disabled.submit(job(1)), { error: 'unavailable' })
  }))
test('no invalid device, custom text, noise, gate or shot setting reaches the queue', () =>
  scratch(({ open }) => {
    const { calls, launch } = queue(),
      service = open(launch)
    const invalid = [
      null,
      [],
      {},
      'bad',
      job(1, { ...sim, backend: 'local' }),
      job(1, { ...chip, backend: 'other' }),
      ...[
        { id: 'invalid' },
        { pair: [7, 1] },
        { pair: [1, 1] },
        { pair: [65, 66] },
        { pair: [1, 7, 8] },
        { shots: 0 },
        { shots: 129 },
        { shots: '128' },
        { noise: [0, 1] },
        { noise: [0, 30.1] },
        { d: design([['unknown', 0, 0]]) },
        { d: design([['CZ', 1, 0]]) },
        { d: { gates: [], axes: ['Z', 'Z'] } },
        { d: design(Array.from({ length: 25 }, () => gate('Y2P'))) },
        { d: design([gate('RZ', 0, 361)]) },
        { d: design([], [-181, 90]) },
        { qcis: 'M Q0' },
        { note: 'private notebook' },
        { backend: 'tianyan_sw' },
        { backend: 'tianyan_swn', pair: [0, 1] },
      ].map((fields) => ({ ...job(2), ...fields })),
    ]
    for (const value of invalid) assert.deepEqual(service.submit(value), { error: 'input' })
    assert.equal(calls.length, 0)
    assert.equal(service.status().remaining, 256)
    assert.equal(service.status().simLeft, 192)
  }))

test('one active job per ledger, one debit per id, stable replay after a clean restart', () =>
  scratch(({ open, root }) => {
    const { calls, launch } = queue()
    const a = open(launch)
    const first = job(1),
      ticket = a.submit(first)
    assert.equal(ticket.stage, 'queued')
    assert.equal(a.status().remaining, 128)
    assert.deepEqual(
      a.submit({
        id: first.id,
        d: { axes: first.d.axes, gates: first.d.gates },
        shots: 128,
        backend: first.backend,
        pair: first.pair,
        noise: [0, 0],
      }),
      ticket,
    )
    assert.deepEqual(a.submit({ ...first, shots: 64 }), { error: 'stale' })
    assert.deepEqual(a.submit(job(2, sim)), { error: 'busy' })
    assert.equal(calls.length, 1)
    calls[0].update('submitting')
    assert.equal(a.get(first.id).stage, 'submitting')
    calls[0].update('waiting')
    assert.equal(a.submit(first).stage, 'waiting')
    const b = open(launch)
    assert.equal(b.status().cloud, false)
    assert.deepEqual(b.submit(job(2)), { error: 'storage' })
    assert.equal(a.get(first.id).stage, 'waiting')
    calls[0].done({ counts: [64, 0, 0, 64] })
    const final = a.get(first.id)
    assert.deepEqual(final, { id: first.id, at: ticket.at, stage: 'completed', counts: [64, 0, 0, 64] })
    calls[0].done({ error: 'uncertain' })
    calls[0].update('waiting')
    assert.deepEqual(a.get(first.id), final)
    noSecrets(readFileSync(join(root, first.id + '.json'), 'utf8'))
    a.close()
    const after = open(launch)
    assert.equal(after.status().cloud, true)
    assert.equal(after.status().remaining, 128)
    assert.deepEqual(after.get(first.id), final)
    assert.deepEqual(after.submit(first), final)
    assert.equal(calls.length, 1)
    after.submit(job(2))
    assert.equal(after.status().remaining, 0)
    calls[1].done({ error: 'uncertain' })
    assert.equal(after.submit(job(2)).error, 'uncertain')
    assert.deepEqual(after.submit(job(3)), { error: 'budget' })
    assert.equal(after.submit(job(4, sim)).stage, 'queued')
    calls[2].done({ counts: [30, 40, 28, 30] })
    assert.equal(after.status().simLeft, 191)
    assert.equal(calls.length, 3)
  }))

test('closing while a task is running keeps the writer lease until the final callback', () =>
  scratch(({ open }) => {
    const { calls, launch } = queue(),
      owner = open(launch)
    owner.submit(job(5))
    owner.close()
    assert.equal(open(launch).status().cloud, false)
    calls[0].done({ counts: [128, 0, 0, 0] })
    const next = open(launch)
    assert.equal(next.get(numberId(5)).stage, 'completed')
    assert.equal(next.status().remaining, 128)
    assert.equal(calls.length, 1)
  }))

test('a public shutdown keeps the sole writer until both independent runners have finished', () =>
  scratch(({ open }) => {
    const { calls, launch } = queue()
    const owner = open(launch)
    const visitor = () => ({ owns: () => false, admit: () => true })
    try {
      assert.equal(owner.submit(job(21, sim), visitor()).stage, 'queued')
      assert.equal(owner.submit(job(22), visitor()).stage, 'queued')
      assert.equal(owner.submit(job(23, sim), visitor()).error, 'busy')
      assert.equal(owner.submit(job(24), visitor()).error, 'busy')
      assert.equal(calls.length, 2)
      owner.close()
      calls[1].done({ error: 'device' })
      assert.equal(open(launch).status().cloud, false)
      calls[0].update('waiting')
      calls[0].done({ counts: [64, 0, 0, 64] })
      const restored = open(launch)
      assert.equal(restored.status().cloud, true)
      assert.equal(restored.get(numberId(22)).error, 'device')
      assert.deepEqual(restored.get(numberId(21)).counts, [64, 0, 0, 64])
      assert.equal(restored.status().remaining, 128)
      assert.equal(restored.status().simLeft, 191)
    } finally {
      for (const item of calls) item.done({ error: 'uncertain' })
    }
  }))

test('a write error during shutdown releases the lease exactly when the runner stops', () =>
  scratch(({ open, root }) => {
    const { calls, launch } = queue(),
      owner = open(launch),
      spec = job(15)
    owner.submit(spec)
    owner.close()
    // Force a transient failure while replacing the receipt, then restore access.
    const blocked = join(root, spec.id + '.json.tmp')
    mkdirSync(blocked)
    calls[0].update('waiting')
    rmdirSync(blocked)
    assert.equal(owner.get(spec.id).error, 'uncertain')
    assert.equal(open(launch).status().cloud, false)
    calls[0].done({ error: 'uncertain' })
    const next = open(launch)
    assert.equal(next.status().cloud, true)
    assert.equal(next.status().remaining, 128)
    assert.equal(next.submit(spec).error, 'uncertain')
    assert.equal(calls.length, 1)
  }))

test('an interrupted process releases its lease and its waiting job cannot be dispatched again', () =>
  scratch(({ open, root }) => {
    const { calls, launch } = queue(),
      owner = open(launch),
      spec = job(6)
    // A separate, short-lived Node process attempts to use the same directory.
    // Its fake runner writes waiting and then exits without a final callback.
    const code = [
      "import {broker} from './server/cloud.mjs'",
      "const service=broker({root:process.argv[1],limit:256},(_opts,_spec,_file,update)=>update('waiting'))",
      'process.stdout.write(JSON.stringify(service.submit(JSON.parse(process.argv[2]))))',
    ].join('\n')
    const attempt = () =>
      JSON.parse(
        execFileSync(
          process.execPath,
          ['--input-type=module', '--eval', code, root, JSON.stringify(spec)],
          {
            cwd: fileURLToPath(new URL('../', import.meta.url)),
            env: testEnv(),
            timeout: 12000,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        ),
      )
    assert.deepEqual(attempt(), { error: 'storage' })
    owner.close()
    assert.equal(attempt().stage, 'waiting')
    const after = open(launch)
    assert.equal(after.submit(spec).error, 'uncertain')
    assert.equal(after.get(spec.id).stage, 'failed')
    assert.equal(after.status().remaining, 128)
    assert.equal(calls.length, 0)
    after.close()
    const restored = open(launch)
    assert.equal(restored.get(spec.id).error, 'uncertain')
    assert.equal(calls.length, 0)
  }))

test('a damaged ledger disables submissions rather than clearing previous usage', () =>
  scratch(({ root, open }) => {
    const { calls, launch } = queue(),
      owner = open(launch),
      spec = job(9)
    owner.submit(spec)
    calls[0].done({ counts: [64, 0, 0, 64] })
    owner.close()
    const path = join(root, spec.id + '.json')
    const valid = JSON.parse(readFileSync(path, 'utf8'))
    for (const change of [
      null,
      { id: numberId(8) },
      { day: 'wrong' },
      { at: 'invalid' },
      { hardware: 'true' },
      { shots: 123 },
      { signature: 'bad' },
      { counts: [0, 1, 2, 3] },
      { stage: 'other' },
      { stage: 'failed', counts: undefined, error: 'private-error' },
      { stage: 'queued' },
    ]) {
      writeFileSync(path, change ? JSON.stringify({ ...valid, ...change }) : '{')
      const cloud = open(launch)
      assert.equal(cloud.status().cloud, false)
      assert.deepEqual(cloud.submit(job(10)), { error: 'storage' })
      assert.equal(calls.length, 1)
      cloud.close()
    }
    writeFileSync(path, JSON.stringify(valid))
    const healthy = open(launch)
    assert.equal(healthy.status().remaining, 128)
    assert.equal(healthy.submit(spec).stage, 'completed')
    assert.equal(calls.length, 1)
  }))

test('daily capacity resets at midnight in China, and later completion retains the submission date', (t) =>
  scratch(({ open }) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 1, 1, 15, 59, 59, 900) })
    const { launch, calls } = queue(),
      s = open(launch)
    assert.equal(s.submit(job(1, sim)).stage, 'queued')
    calls[0].done({ counts: [64, 0, 0, 64] })
    s.submit(job(2))
    assert.equal(s.status().remaining, 128)
    assert.equal(s.status().simLeft, 191)
    t.mock.timers.tick(200)
    calls[1].done({ counts: [64, 0, 0, 64] })
    assert.equal(s.status().remaining, 256)
    assert.equal(s.status().simLeft, 192)
    assert.equal(s.submit(job(2)).stage, 'completed')
    assert.equal(s.status().remaining, 256)
    s.submit(job(3))
    calls[2].done({ error: 'uncertain' })
    assert.equal(s.status().remaining, 128)
    s.close()
    const after = open(launch)
    assert.equal(after.status().remaining, 128)
    assert.equal(after.submit(job(3)).error, 'uncertain')
    assert.equal(calls.length, 3)
  }))

test('simulation/day cap, active rejection and ambiguous completion use distinct outcomes', () =>
  scratch(({ open, options }) => {
    let dispatch = 0
    const service = open(
      (_env, _spec, _file, _update, done) => {
        dispatch++
        switch (dispatch) {
          case 1:
            throw Error('fixture-model-credential')
          case 2:
            return done({ counts: [0, 0, 1] })
          case 3:
            return done({ error: 'fixture-cloud-credential' })
          case 4:
            return done({ error: 'device' })
          default:
            return done({ counts: [64, 0, 0, 64] })
        }
      },
      { ...options, limit: 0 },
    )
    assert.deepEqual(service.submit(job(1)), { error: 'unavailable' })
    for (let n = 1; n <= 192; n++) {
      const result = service.submit(
        job(n, n % 2 ? sim : { ...sim, backend: 'tianyan_swn', noise: [4, 12] }),
      )
      noSecrets(result)
      if (n <= 4) assert.equal(result.error, n === 4 ? 'device' : 'uncertain')
      else assert.equal(result.stage, 'completed')
    }
    assert.equal(service.status().simLeft, 0)
    assert.deepEqual(service.submit(job(193, sim)), { error: 'budget' })
    assert.equal(dispatch, 192)
  }))

test('HTTP cloud receipt survives a new service and the original browser can disconnect', async () =>
  scratch(async ({ open }) => {
    const { launch, calls } = queue(),
      spec = job(7)
    await serve({ cloud: open(launch) }, async ({ get, post }) => {
      const caps = await get('capabilities')
      assert.equal(caps.headers.get('cache-control'), 'no-store')
      const cap = await caps.json()
      assert.equal(cap.hardware, true)
      noSecrets(cap)
      const a = await (await post('jobs', spec)).json()
      assert.equal(a.stage, 'queued')
      const b = await post('jobs', spec)
      assert.deepEqual(await b.json(), a)
      assert.equal(calls.length, 1)
      assert.equal((await get('jobs/unavailable')).status, 404)
      assert.deepEqual(await (await get('jobs/' + numberId(8))).json(), { error: 'missing' })
      calls[0].update('waiting')
      const status = await get('jobs/' + spec.id)
      assert.equal(status.headers.get('cache-control'), 'no-store')
      assert.equal((await status.json()).stage, 'waiting')
      calls[0].done({ counts: [20, 40, 40, 28] })
    })
    await serve({ cloud: open(launch) }, async ({ get, post }) => {
      const state = await (await get('jobs/' + spec.id)).json()
      assert.deepEqual(state.counts, [20, 40, 40, 28])
      assert.deepEqual(await (await post('jobs', spec)).json(), state)
      assert.equal(calls.length, 1)
      noSecrets(state)
    })
  }))

test('the real local subprocess exchanges only a compiled circuit, stage updates and counts', async () =>
  scratch(async ({ root, options }) => {
    const packagePath = join(root, 'cqlib_tianyan')
    mkdirSync(packagePath)
    // The isolated child resolves this SDK module first. It installs the matching
    // fake QCIS parser before the bridge imports it. Only dummy credentials exist.
    writeFileSync(
      join(packagePath, '__init__.py'),
      [
        'from runpy import run_path',
        'import sys, os',
        'if any(k.startswith("QITS_") and k != "QITS_CLOUD_KEY" for k in os.environ):',
        '    raise RuntimeError("Unexpected application setting in child environment")',
        'types = run_path(' + JSON.stringify(bridgeFixture) + ')',
        'sdk = types["FakeSDK"]()',
        'modules = types["modules"](sdk)',
        'sys.modules["cqlib"] = modules["cqlib"]',
        'sys.modules["cqlib.ir"] = modules["cqlib.ir"]',
        'globals().update(vars(modules["cqlib_tianyan"]))',
      ].join('\n'),
    )
    const file = join(root, 'subprocess.receipt')
    const python = execFileSync('python', ['-I', '-B', '-c', 'import sys;print(sys.executable)'], {
      encoding: 'utf8',
      env: testEnv(),
    }).trim()
    const updates = []
    const result = await new Promise((done) =>
      childRunner(
        { ...options, libs: root, python },
        job(10),
        file,
        (stage) => updates.push(stage),
        done,
      ),
    )
    assert.deepEqual(updates, ['submitting', 'waiting'])
    assert.deepEqual(result, { counts: [58, 0, 0, 70] })
    noSecrets(result)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).ids, [fakeTask])
  }))

test('studio APIs enforce the same origin, JSON and byte limits before model or device use', async () =>
  scratch(async ({ open }) => {
    let requests = 0
    const { calls, launch } = queue()
    await serve(
      {
        config,
        guideConfig: config,
        cloud: open(launch),
        transport: async () => {
          requests++
          return answer()
        },
      },
      async ({ url, post }) => {
        for (const [path, data] of [
          ['jobs', job(11)],
          ['guide', query],
        ]) {
          assert.equal((await post(path, data, { origin: 'https://example.invalid' })).status, 403)
          assert.equal((await post(path, data, { 'sec-fetch-site': 'cross-site' })).status, 403)
          assert.equal(
            (
              await fetch(url + '/api/' + path, {
                method: 'POST',
                body: JSON.stringify(data),
                headers: { 'Content-Type': 'application/json' },
              })
            ).status,
            403,
          )
          assert.equal((await post(path, data, { 'content-type': 'text/plain' })).status, 415)
          assert.equal((await post(path, { text: '测'.repeat(2400) })).status, 413)
          assert.equal((await fetch(url + '/api/' + path, { method: 'OPTIONS' })).status, 405)
        }
        for (const bad of [
          null,
          { ...query, extra: 'notes' },
          { ...query, counts: [0, 64, 63, 0] },
          { ...query, history: ['first', 'second', 'third', 'fourth'] },
          { ...query, history: ['https://example.invalid'] },
          { ...query, question: '词'.repeat(321) },
          { ...query, question: 'example@example.invalid' },
          { ...query, question: '  ' },
          { ...query, spec: { ...query.spec, extra: 1 } },
          { archiveId: 'unknown', history: [], question: query.question },
          { ...query, archiveId: countId(allRows[0]) },
        ])
          assert.equal((await post('guide', bad)).status, 400)
        assert.deepEqual(await (await post('jobs', { ...job(12), op: 'unused' })).json(), {
          error: 'input',
        })
      },
    )
    assert.equal(requests, 0)
    assert.equal(calls.length, 0)
  }))

test('guide request context is computed from a validated design or an exact archived record', async () => {
  const reqs = []
  const input = structuredClone(query)
  const source = allRows.find((x) => x.batch.backend === 'tianyan_swn')
  const stored = { archiveId: countId(source), history: [], question: '这个噪声如何改变两个比特的读出？' }
  for (const item of allRows) {
    const q = resolveQuery({ ...stored, archiveId: countId(item) })
    assert.deepEqual(q.counts, item.row.counts)
    assert.equal(compile(q.spec.d, item.batch.pair), item.row.qcis)
  }
  await serve(
    {
      config,
      guideConfig: config,
      maxRequests: 2,
      transport: async (url, options) => {
        reqs.push({ url, options })
        return answer()
      },
    },
    async ({ post }) => {
      for (const data of [input, stored]) {
        const response = await post('guide', data)
        assert.equal(response.headers.get('cache-control'), 'no-store')
        const msg = await response.json()
        noSecrets(msg)
        assert.deepEqual(msg, { source: 'model', ...tip })
      }
      assert.deepEqual(await (await post('guide', input)).json(), fallback(query))
    },
  )
  assert.deepEqual(input, query)
  assert.equal(reqs.length, 2)
  for (const [i, { url, options }] of reqs.entries()) {
    assert.equal(url, config.endpoint)
    assert.equal(options.redirect, 'error')
    assert.equal(options.method, 'POST')
    assert.ok(options.headers.Authorization === 'Bearer ' + config.key)
    const body = JSON.parse(options.body)
    assert.deepEqual(
      body.messages.map((m) => m.role),
      ['system', 'user'],
    )
    noSecrets(body.messages)
    const data = JSON.parse(body.messages[1].content)
    const q = i ? resolveQuery(stored) : query
    assert.deepEqual(data.experiment, facts(q))
    assert.equal(data.question, q.question)
    assert.deepEqual(data.history, q.history)
    if (i) {
      assert.deepEqual(data.experiment.readoutFlipPercent, [
        [4, 12],
        [6, 16],
      ])
      assert.deepEqual(data.experiment.measured, source.row.counts)
      assert.match(data.experiment.source, /归档/)
    } else {
      assert.equal(data.experiment.observedCorrelation, -0.15625)
      assert.deepEqual(data.experiment.mapping, [1, 7])
      assert.equal(data.experiment.readoutFlipPercent, null)
      assert.match(data.experiment.readoutNote, /未知/)
    }
  }
})

test('guide suggestions always resolve to a concrete, different allowed circuit', () => {
  for (const d of [
    bell(),
    prep('01'),
    design([]),
    design(Array.from({ length: 24 }, () => gate('X2P'))),
    design([], [0, 90]),
  ]) {
    const q = { ...query, spec: { ...chip, d } }
    assert.ok(validQuery(q))
    const items = actions(d)
    assert.ok(items.length > 0)
    for (const item of items) {
      const desired = { ...tip, action: item.key }
      assert.deepEqual(decode(JSON.stringify(desired), q), { source: 'model', ...desired })
      assert.notDeepEqual(item.d, d)
      assert.doesNotThrow(() => compile(item.d))
    }
    for (const question of [
      '偏差来自哪一步？',
      'CZ 有什么作用？',
      '证明了纠缠吗？',
      '相位为什么有用？',
      '下一步呢？',
    ]) {
      const msg = fallback({ ...q, question })
      assert.equal(msg.source, 'local')
      assert.ok(items.some((x) => x.key === msg.action))
    }
  }
})
test('guide discards invented results, disallowed actions and unsupported upstream formats', async () => {
  const q = { ...query, counts: null }
  const before = JSON.stringify(q)
  const inputs = [
    {},
    null,
    { ...tip, extra: 'unused' },
    { ...tip, action: 'submit' },
    { ...tip, action: 'other' },
    { ...tip, answer: '这组实验中，实测得到的计数已经证明了纠缠。' },
    { ...tip, answer: '真机运行对应一共 157 次测量读数。' },
    { ...tip, answer: '本次实测显示原始态的相位方向稳定。' },
    { ...tip, answer: '为你完成的实验已经执行完毕。' },
    { ...tip, answer: '这个结果可以访问 https://example.invalid 查看。' },
    { ...tip, answer: '内容'.repeat(270) },
    { ...tip, question: '缺少追问' },
  ]
  for (const item of inputs) assert.equal(decode(JSON.stringify(item), q), null)
  const transports = [
    async () => modelOutput('Unexpected string'),
    async () => modelOutput('长'.repeat(14000)),
    async () => new Response('unavailable', { status: 503 }),
    async () => new Response('not json'),
    async () => {
      throw Error('fixture-model-credential')
    },
  ]
  for (const transport of transports)
    assert.deepEqual(await askGuide(q, { config, transport }), fallback(q))
  assert.deepEqual(await askGuide(q, { config: null, transport: offline }), fallback(q))
  assert.equal(JSON.stringify(q), before)
})
test('guide timeouts and navigation cancellation keep a local explanation', async () => {
  let aborted = 0
  const transport = async (_url, opts) =>
    new Promise((resolve, reject) => {
      if (opts.signal.aborted) return reject(Error('aborted'))
      opts.signal.addEventListener(
        'abort',
        () => {
          aborted++
          reject(Error('aborted'))
        },
        { once: true },
      )
    })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    assert.deepEqual(
      await askGuide(query, { config, transport, timeout: 20, signal: controller.signal }),
      fallback(query),
    )
    assert.equal(controller.signal.aborted, false)
    const pending = askGuide(query, { config, transport, signal: controller.signal })
    controller.abort()
    assert.deepEqual(await pending, fallback(query))
    assert.equal(aborted, 2)
  } finally {
    clearTimeout(timer)
  }
})

test('guide preserves ordinary quantum notation and angles in questions', () => {
  for (const question of [
    '交换 |00>、|01>、|10> 和 |11> 的左右位有何作用？',
    'Q0 的 RZ 从 90° 改为 180°，π/2 相位差会如何改变结果？',
    '如何比较 <XX> 和 <ZZ>？',
    '如果 S > 2，是否可以跳过误差分析？',
    '在 Q0 后追加 X2P，再看 P(1|0) 有什么意义？',
  ]) {
    const req = { ...query, question }
    assert.ok(validQuery(req))
    assert.equal(resolveQuery(req).question, question)
  }
  for (const answer of [
    '交换 Q0 和 Q1 的读出位序只会交换 |01> 和 |10> 的位置。',
    '在 Q0 加一个 X2P 门相当于绕 X 轴旋转四分之一圈。再加一个就转了半圈。',
    '只看 <XX> 方向上的关联不够，可以在同一制备下另测 <ZZ> 作为对照。',
  ]) {
    const msg = { ...tip, answer }
    assert.deepEqual(decode(JSON.stringify(msg), query), { source: 'model', ...msg })
  }
})

test('fabricated observations and conclusive claims fall back to reproducible guidance', async () => {
  for (const answer of [
    '实测有 64 次同值，这是一个合理的观察。',
    '真机显示有 99 次读到了 11。',
    '当前的实验结果足以证明产生了纠缠。',
    '这表明 CZ 门肯定坏了。',
  ]) {
    for (const counts of [query.counts, null]) {
      const q = { ...query, counts }
      const content = JSON.stringify({ ...tip, answer })
      assert.equal(decode(content, q), null, answer)
      const result = await askGuide(q, { config, transport: async () => modelOutput(content) })
      assert.deepEqual(result, fallback(q))
    }
  }
})

test('a third simultaneous guide request stays local and slots reopen after completion', async () => {
  const ready = Promise.withResolvers(),
    release = Promise.withResolvers()
  let started = 0
  await serve(
    {
      config,
      guideConfig: config,
      transport: async () => {
        started++
        if (started === 2) ready.resolve()
        if (started <= 2) await release.promise
        return answer()
      },
    },
    async ({ post }) => {
      const timer = setTimeout(() => release.resolve(), 4000)
      const first = Promise.all([post('guide', query), post('guide', query)])
      try {
        await Promise.race([ready.promise, first])
        assert.equal(started, 2)
        const next = await post('guide', query)
        assert.deepEqual(await next.json(), fallback(query))
        assert.equal(started, 2)
      } finally {
        clearTimeout(timer)
        release.resolve()
      }
      for (const response of await first)
        assert.deepEqual(await response.json(), { source: 'model', ...tip })
      const retry = await post('guide', query)
      assert.deepEqual(await retry.json(), { source: 'model', ...tip })
      assert.equal(started, 3)
    },
  )
})
