import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptQuestion, available, prompt, validReason } from '../src/domain/coach.ts'
import { guidance } from '../src/domain/lesson.ts'
import { pair } from '../src/domain/physics.ts'
import { configuration, followup, local } from '../server/model.mjs'
const cfg = {
  QITS_MODEL_URL: 'https://example.invalid/v1/',
  QITS_MODEL_KEY: 'fixture',
  QITS_MODEL_NAME: 'fixture-model',
}
const config = configuration(cfg)
const reply = (value) => new Response(JSON.stringify({ choices: [{ message: { content: value } }] }))
test('configuration is optional and only accepts a direct HTTPS base URL without embedded credentials', () => {
  assert.equal(configuration({}), null)
  assert.equal(config.endpoint, 'https://example.invalid/v1/chat/completions')
  for (const url of [
    'nourl',
    'http://example.invalid/v1',
    'https://u:p@example.invalid',
    'https://example.invalid/?test',
    'https://example.invalid/#test',
  ])
    assert.equal(configuration({ ...cfg, QITS_MODEL_URL: url }), null)
})
test('36 allowed questions, each isolated to its reason and never containing a result', async () => {
  const all = new Set()
  for (const k of Object.keys(guidance)) {
    assert.ok(validReason(k))
    for (const value of available(k)) {
      assert.ok(acceptQuestion(k, value))
      assert.ok(!all.has(value))
      all.add(value)
      assert.doesNotMatch(value, /[0-9%]|正确|答案|选项|真机|提示|<|>/)
      assert.ok(value.endsWith('？'))
      const result = await followup(k, {
        config,
        transport: async (url, init) => {
          assert.equal(url, config.endpoint)
          assert.equal(init.redirect, 'error')
          const body = JSON.parse(init.body)
          assert.deepEqual(body.messages, [{ role: 'user', content: prompt(k) }])
          assert.equal(body.stream, false)
          assert.doesNotMatch(body.messages[0].content, /tianyan|qcis|姓名|54\/128/i)
          return reply(value)
        },
      })
      assert.deepEqual(result, { source: 'model', question: value })
    }
  }
  assert.equal(all.size, 36)
  for (const key of ['__proto__', 'random', 'constructor', null, [], {}, 'transfer'])
    assert.equal(validReason(key), false)
})
test('wrong topic, invented counts, imperative, leaks, oversized or malformed data, transport failure fall back', async () => {
  const k = 'match'
  const before = JSON.stringify(pair)
  const valid = available(k)[0]
  const cases = [
    ...[
      null,
      {},
      42,
      available('peak')[0],
      '真机只有 55 次。',
      '正确选项是第三个。',
      valid + ' 128 次',
      valid + '答案',
      valid + '<b>',
      valid.repeat(1800),
    ].map((x) => async () => reply(x)),
    async () => new Response('invalid'),
    async () => new Response('no', { status: 503 }),
    async () => {
      throw Error('network failure')
    },
  ]
  for (const transport of cases) assert.deepEqual(await followup(k, { config, transport }), local(k))
  assert.deepEqual(await followup(k, { config: null }), local(k))
  assert.equal(JSON.stringify(pair), before)
})
test('both time limit and user navigation abort upstream and retain local hints', async () => {
  const k = 'volume',
    controller = new AbortController()
  const failed = async (_, options) =>
    new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(Error('aborted')), { once: true })
    })
  // Keep the event loop alive while the unreferenced AbortSignal timer is running.
  const timeout = setTimeout(() => controller.abort(), 500)
  try {
    assert.deepEqual(
      await followup(k, { config, transport: failed, timeout: 15, signal: controller.signal }),
      local(k),
    )
    assert.equal(controller.signal.aborted, false)
    const pending = followup(k, { config, transport: failed, signal: controller.signal })
    controller.abort()
    assert.deepEqual(await pending, local(k))
  } finally {
    clearTimeout(timeout)
  }
})
