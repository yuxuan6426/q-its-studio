// Optional release check. Point this only at a trusted, built v1 checkout
// of the same project. The two servers run in sequence on one fresh origin.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, expect } from './playwright-runtime.mjs'
import { LOCAL_SESSION_KEY } from '../src/infra/localSessionStore.ts'
import { rollKey } from '../src/composer/session.ts'
import * as next from '../server/app.mjs'
import { broker } from '../server/cloud.mjs'
import { compiler } from '../server/compiler.mjs'

assert.ok(process.argv[2], 'Give the directory of a trusted v1 build')
const directory = resolve(process.argv[2])
const older = JSON.parse(readFileSync(resolve(directory, 'dist/build.json')))
assert.equal(older.version, '1.0.0')
const now = JSON.parse(readFileSync('dist/build.json'))
assert.notEqual(now.content, older.content)
const previous = await import(pathToFileURL(resolve(directory, 'server/app.mjs')).href)
const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce' })
const bad = []
const p = await ctx.newPage()
p.setDefaultTimeout(8500)
p.on('pageerror', (e) => bad.push(e.name))
const pick = (key, value) =>
  p.locator('fieldset[data-key="' + key + '"] input[value="' + value + '"]').check()
const advance = () => p.locator('.forward button').click()
const key = (name) => p.evaluate((v) => JSON.parse(localStorage.getItem(v))?.payload, name)
const ready = async (build) => {
  const expected = 'qits-assets-' + build.content
  await expect
    .poll(
      async () =>
        p.evaluate(async () => ({
          keys: (await caches.keys()).filter((v) => v.startsWith('qits-assets-')),
          state: navigator.serviceWorker.controller?.state ?? null,
        })),
      { timeout: 22000, intervals: [70, 120, 250] },
    )
    .toEqual({ keys: [expected], state: 'activated' })
}
let stop
try {
  const { url, server } = await previous.start({ config: null })
  stop = () => previous.close(server)
  const port = Number(new URL(url).port)
  ctx.on('request', (r) => {
    const u = new URL(r.url())
    if (u.origin !== url && !['data:', 'blob:'].includes(u.protocol)) bad.push(u.protocol)
    if (r.method() === 'POST' && u.pathname !== '/api/compile') bad.push(u.pathname)
  })
  await p.goto(url)
  await ready(older)
  await pick('claim', 'open')
  await advance()
  await pick('why', 'ambiguous')
  await advance()
  await expect(p.locator('#basis')).toBeVisible()
  const legacy = await key(LOCAL_SESSION_KEY)
  assert.ok(legacy)
  await stop()
  stop = null
  const fresh = await next.start({
    port,
    config: null,
    guideConfig: null,
    compilerPool: compiler(null),
    cloud: broker(null),
  })
  stop = () => next.close(fresh.server)
  assert.equal(fresh.url, url)
  await p.goto(url + '/?v=2#play')
  await expect(p.locator('.play-root')).toBeVisible()
  await ready(now)
  assert.deepEqual(await key(LOCAL_SESSION_KEY), legacy)
  await p.getByRole('button', { name: '一键调优并试跑' }).click()
  await expect(p.locator('.turn-result')).toContainText('5 → 3')
  await expect(p.getByRole('button', { name: '一键调优并试跑' })).toBeEnabled()
  const song = await key(rollKey)
  assert.equal(song.score.notes.length, 3)
  assert.equal(song.rows.length, 1)
  await p.getByRole('button', { name: /查看运行状态/ }).click()
  await expect(p.getByRole('dialog')).toContainText('本版离线文件已就绪')
  await expect(p.getByRole('dialog')).toContainText(now.content.slice(0, 12))
  await p.keyboard.press('Escape')
  await ctx.setOffline(true)
  await p.getByRole('link', { name: '引导课' }).click()
  await expect(p.locator('#basis')).toBeVisible()
  assert.deepEqual(await key(LOCAL_SESSION_KEY), legacy)
  await p.getByRole('button', { name: 'X 基 · 90°' }).click()
  await pick('revision', 'distinct')
  await advance()
  await expect(p.getByRole('button', { name: '交换左右位' })).toBeVisible()
  const advanced = await key(LOCAL_SESSION_KEY)
  assert.notDeepEqual(advanced, legacy)
  await p.getByRole('link', { name: '返回工坊' }).click()
  await expect(p.locator('.note-grid .note')).toHaveCount(3)
  assert.deepEqual(await key(rollKey), song)
  await p.reload()
  await expect(p.locator('.note-grid .note')).toHaveCount(3)
  assert.deepEqual(await key(LOCAL_SESSION_KEY), advanced)
  assert.deepEqual(bad, [])
  console.log(
    JSON.stringify({
      from: older.version,
      to: now.version,
      content: now.content,
      progressPreserved: true,
      workerUpdated: true,
      offlineNavigation: true,
      independentStores: true,
      unexpectedRequests: 0,
    }),
  )
} finally {
  await browser.close()
  if (stop) await stop()
}
