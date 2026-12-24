// Optional release smoke against an already running loopback service.
// --live checks one lesson prompt and two circuit turns against the model.
// Neither test path submits a quantum job.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium, expect } from './playwright-runtime.mjs'
import { acceptQuestion } from '../src/domain/coach.ts'
import { readProject } from '../src/composer/project.ts'
import { shapeOf } from '../src/composer/distribution.ts'
import { independentCheck } from '../src/domain/report.ts'

const port = Number(process.env.QITS_PORT || 43189)
assert.ok(Number.isInteger(port) && port > 1023 && port < 65536)
const origin = 'http://127.0.0.1:' + port
const live = process.argv.includes('--live')
const release = process.argv.includes('--release')
const health = await (await fetch(origin + '/api/health', { redirect: 'error' })).json()
const manifest = JSON.parse(readFileSync('dist/build.json', 'utf8'))
assert.equal(health.application, 'q-its')
assert.equal(health.content, manifest.content)
assert.equal(health.revision, manifest.revision)
if (release)
  assert.equal(health.revision, execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim())
const browser = await chromium.launch({ headless: true })
const metrics = { revision: health.revision, content: health.content, mode: health.model }
try {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    acceptDownloads: true,
    locale: 'zh-CN',
  })
  const p = await ctx.newPage()
  const errors = [],
    remote = [],
    contacts = [],
    arrangements = [],
    cloud = [],
    api = []
  p.on('pageerror', (e) => errors.push(e.name))
  p.on('request', (r) => {
    const uri = new URL(r.url())
    if (uri.origin !== origin && !['data:', 'blob:'].includes(uri.protocol)) remote.push(uri.origin)
    if (uri.pathname === '/api/coach') contacts.push(r.postDataJSON())
    if (uri.pathname === '/api/arrange') arrangements.push(r.postDataJSON().mode)
    if (['/api/perform', '/api/jobs'].includes(uri.pathname)) cloud.push(uri.pathname)
    if (uri.pathname.startsWith('/api/')) api.push(uri.pathname)
  })
  await p.goto(origin + '/?lesson=1', { waitUntil: 'networkidle' })
  const pick = async (k, x) => p.locator('[data-key="' + k + '"] input[value="' + x + '"]').check()
  const advance = async () => p.locator('.forward button').click()
  const btn = (label) => p.getByRole('button', { name: label, exact: true }).first()
  await expect(p.locator('h1')).toContainText('相同的读数')
  await pick('claim', 'open')
  await advance()
  await pick('why', 'ambiguous')
  await advance()
  if (live) {
    assert.equal(health.model, 'configured')
    const t = Date.now()
    const [res] = await Promise.all([
      p.waitForResponse((r) => r.url() === origin + '/api/coach'),
      btn('换个问法').click(),
    ])
    const data = await res.json()
    assert.equal(data.source, 'model')
    assert.ok(acceptQuestion('ambiguous', data.question))
    await expect(p.locator('.coach')).toContainText(data.question)
    metrics.live = { source: data.source, returnedInMs: Date.now() - t, allowed: true }
  }
  await btn('X 基 · 90°').click()
  await pick('revision', 'distinct')
  await advance()
  await btn('交换左右位').click()
  await pick('cause', 'limited')
  await advance()
  await advance()
  for (const [k, x] of Object.entries({
    limit: 'no',
    example: 'anti',
    test: 'XX',
    psi: 'all',
    mix: 'half',
  }))
    await pick(k, x)
  await advance()
  await expect(p.locator('.assessment .good')).toHaveCount(3)
  const [d] = await Promise.all([p.waitForEvent('download'), btn('JSON').click()])
  assert.ok(independentCheck(JSON.parse(readFileSync(await d.path(), 'utf8'))))
  await p.reload()
  await expect(p.locator('.report')).toBeVisible()
  assert.deepEqual(contacts, live ? [{ reason: 'ambiguous' }] : [])
  await p.goto(origin + '/#play', { waitUntil: 'networkidle' })
  await expect(p.locator('.play-root')).toBeVisible()
  const turns = p.locator('.copilot-turn')
  const last = turns.last()
  const field = p.getByLabel('告诉助教你的目标')
  const ask = async (q, i) => {
    await field.fill(q)
    await field.press('Enter')
    await expect(turns).toHaveCount(i, { timeout: 70000 })
    await expect(last.locator('.accept-score')).toBeVisible()
    if (live) await expect(last).toContainText('大模型建议')
  }
  await ask(live ? '100、010、001 按 5:3:2，第二项相位 90°' : '100 5 0; 010 3 90; 001 2 0', 1)
  if (live) {
    await last.getByText('追问这版').click()
    await ask('把第二项改成 40%，第三项相位再加 45°，其余按原比例分配。', 2)
  }
  await last.getByText('改动对照').click()
  await btn('对照回到起点').click()
  await expect(p.getByLabel('对照拍号')).toHaveValue('0')
  await btn('关闭').click()
  await last.locator('.accept-score').click()
  await expect(last).toContainText('已本地试跑')
  await p.reload({ waitUntil: 'networkidle' })
  await btn('保存').click()
  const [download] = await Promise.all([p.waitForEvent('download'), btn('导出匿名谱面 JSON').click()])
  const draft = readProject(JSON.parse(readFileSync(await download.path(), 'utf8')))
  const shape = shapeOf(draft.score)
  assert.ok(Math.abs(shape.weights[2] - (live ? 40 : 30)) < 1e-7)
  assert.ok(Math.abs(shape.phases[2] - shape.phases[1] - (live ? 45 : 90)) < 1e-7)
  await btn('关闭').click()
  await p.goto(origin + '/#research/truth', { waitUntil: 'networkidle' })
  await expect(p.locator('.sign-study>section').first()).toContainText('464 / 1024')
  await btn('自己找能区分的输入').click()
  await expect(p.locator('.basis-rate strong')).toHaveText('100.00%')
  assert.deepEqual(arrangements, live ? ['draft', 'draft'] : [])
  assert.deepEqual(cloud, [])
  metrics.studio = {
    turns: live ? 2 : 1,
    modelTurns: arrangements.length,
    compiled: api.includes('/api/compile'),
    restored: true,
    probability: Math.round(shape.weights[2]),
    probe: '0+ / XX',
    cloudSubmissions: 0,
  }
  assert.deepEqual(remote, [])
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify(
      {
        ...metrics,
        initiated: contacts.length,
        report: 'recomputed',
        reload: 'complete',
        browserExternalRequests: 0,
        pageErrors: 0,
      },
      null,
      2,
    ),
  )
} finally {
  await browser.close()
}
