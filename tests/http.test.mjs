import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { close, start } from '../server/app.mjs'
import { available } from '../src/domain/coach.ts'
import { local } from '../server/model.mjs'
const mock = { endpoint: 'https://example.invalid/v1/chat/completions', key: 'fixture', model: 'fixture' }
const withServer = async (options, check) => {
  const { server, url } = await start(options)
  try {
    await check({ server, url })
  } finally {
    await close(server)
  }
}
const post = (url, obj = { reason: 'match' }, headers = {}) =>
  fetch(url + '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: url, ...headers },
    body: JSON.stringify(obj),
  })
test('loopback server only exposes its release assets and neutral health information', () =>
  withServer({ config: null }, async ({ server, url }) => {
    assert.equal(server.address().address, '127.0.0.1')
    const home = await fetch(url)
    assert.ok(home.ok)
    assert.match(home.headers.get('content-security-policy'), /connect-src 'self'/)
    assert.match(await home.text(), /zh-CN/)
    const health = await (await fetch(url + '/api/health')).json()
    assert.deepEqual(Object.keys(health).sort(), [
      'application',
      'content',
      'model',
      'revision',
      'version',
    ])
    assert.equal(health.application, 'q-its')
    assert.equal(health.model, 'local')
    for (const path of ['/src/domain/lesson.ts', '/.env', '/package.json', '/api/coach', '/missing'])
      assert.equal((await fetch(url + path)).status, 404)
    const archive = await fetch(url + '/runs.json')
    assert.equal(await archive.text(), readFileSync('src/content/runs.json', 'utf8'))
    const script = await (await fetch(url + '/sw.js')).text()
    assert.ok(!script.includes('/api/'))
    const options = await fetch(url, { method: 'OPTIONS' })
    assert.equal(options.status, 405)
    assert.equal(options.headers.get('access-control-allow-origin'), null)
    assert.deepEqual(await (await post(url)).json(), local('match'))
  }))
test('loopback endpoint has a strict schema and degrades after the request cap', async () => {
  let sent = 0
  await withServer(
    {
      config: mock,
      maxRequests: 1,
      transport: async () => {
        sent++
        return new Response(
          JSON.stringify({ choices: [{ message: { content: available('match')[0] } }] }),
        )
      },
    },
    async ({ url }) => {
      assert.equal((await post(url, {}, { origin: 'https://example.invalid' })).status, 403)
      assert.equal((await post(url, {}, { 'content-type': 'text/plain' })).status, 415)
      for (const input of [
        null,
        [],
        {},
        'oops',
        { reason: 'transfer' },
        { reason: 'match', student: 'unused' },
        { reason: 'constructor' },
        { reason: 0 },
      ])
        assert.equal((await post(url, input)).status, 400)
      assert.equal((await post(url, { reason: 'a'.repeat(600) })).status, 413)
      assert.equal(sent, 0)
      const r = await post(url)
      assert.equal(r.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await r.json(), { source: 'model', question: available('match')[0] })
      assert.deepEqual(await (await post(url)).json(), local('match'))
      assert.equal(sent, 1)
    },
  )
})
