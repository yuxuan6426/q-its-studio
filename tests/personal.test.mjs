import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiBase, modelList, validKey, validModel, directRequest } from '../src/ai/provider.ts'
import { validCapabilities } from '../src/lab/runs.ts'
const key = 'personal-key-for-a-fake-service'
const access = { base: 'https://models.example.test/v1', key }

test('personal addresses accept HTTPS compatible domains, normalize suffixes and separate credentials', () => {
  for (const suffix of ['', '/', '/v1', '/v1/models', '/v1/chat/completions/']) {
    assert.equal(apiBase('https://models.example.test' + suffix), access.base)
  }
  assert.equal(
    apiBase('https://gateway.example.test:8443/v2/company/'),
    'https://gateway.example.test:8443/v2/company',
  )
  for (const raw of [
    'http://test.market/v1',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]/',
    'https://proxy.local',
    'https://login:key@site.test',
    'https://provider.example?key=abc',
    'https://example.test/#x',
    'file:///test',
  ]) {
    assert.equal(apiBase(raw), null)
  }
  for (const x of ['', 'a b', 'a\n', '密钥', null, 'a'.repeat(2049)]) assert.equal(validKey(x), false)
  for (const x of ['', '  ', '<x>', 'one\u202E', 'k\nm', null]) assert.equal(validModel(x), false)
  assert.deepEqual(
    modelList({ data: [{ id: '乙' }, { id: 'a/b:1' }, 'a/b:1', { id: null }, null, '<test>'] }),
    ['a/b:1', '乙'],
  )
})
test('model list is bounded, does not pass through cookies, redirects, upstream messages or echoed keys', async () => {
  const reply = await directRequest({ access }, async (url, init) => {
    assert.equal(url, access.base + '/models')
    assert.equal(init.method, 'GET')
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.referrerPolicy, 'no-referrer')
    assert.equal(init.headers.Authorization, 'Bearer ' + key)
    return Response.json({ data: [{ id: 'alpha' }, { id: 'alpha' }, { id: key }, { id: 'beta' }] })
  })
  assert.deepEqual(reply, { models: ['alpha', 'beta'] })
  for (const sample of [
    new Response('private ' + key, { status: 401 }),
    new Response('a'.repeat(2100000)),
    new Response('<html>'),
    Response.json({ data: [] }),
  ]) {
    const out = await directRequest({ access }, async () => sample)
    assert.ok(out.error && !out.error.includes(key) && !out.error.includes('private'))
  }
})
test('the selected personal model is used once and no platform response is trusted as markup', async () => {
  const body = {
    model: 'selected-id',
    messages: [{ role: 'user', content: 'test' }],
    stream: false,
    temperature: 0.2,
    max_tokens: 50,
  }
  let sent = 0
  const send = (answer) =>
    directRequest({ access, body }, async (url, init) => {
      sent++
      assert.equal(url, access.base + '/chat/completions')
      assert.equal(init.method, 'POST')
      assert.equal(JSON.parse(init.body).model, 'selected-id')
      assert.ok(!init.body.includes(key))
      return Response.json({ choices: [{ message: { content: answer } }] })
    })
  assert.deepEqual(await send('量子实验'), { answer: '量子实验' })
  assert.ok((await send('unexpected ' + key)).error)
  assert.ok((await send('a'.repeat(70000))).error)
  assert.equal(sent, 3)
})
test('browser discards incomplete or contradictory status instead of trusting a partial proxy response', () => {
  const good = { model: false, cloud: true, hardware: true, ceiling: 512, remaining: 512, simLeft: 1 }
  assert.ok(validCapabilities(good))
  for (const patch of [
    { remaining: 1024 },
    { remaining: '512' },
    { cloud: false },
    { compiler: 'x' },
    { simLeft: -1 },
    { public: 'yes' },
    { jobsLeft: -1 },
  ]) {
    assert.equal(validCapabilities({ ...good, ...patch }), false)
  }
})
