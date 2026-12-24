import { chromium, expect } from './playwright-runtime.mjs'
import { localTLS } from './local-tls.mjs'
import { broker } from '../server/cloud.mjs'
import { goal, standard } from '../src/composer/targets.ts'
import { simpleLimits } from '../src/composer/copilot.ts'
import { compileDirect, verify } from '../src/composer/compiler.ts'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import axe from 'axe-core'

const fake = 'test-personal-private-132',
  events = [],
  errors = [],
  seen = [],
  checks = []
const proposal = {
  type: 'target',
  target: goal('duo', 3, ['001', '110'], 0.7),
  sheet: '',
  reply: '让第一项的振幅大一些。试着把最后一条轨的读出切换到 X，观察概率分布。',
  limits: simpleLimits(standard),
}
const answer = { choices: [{ message: { content: JSON.stringify(proposal) } }] }
let exposeCompiler = false,
  compilerCalls = 0
let charged = 0,
  leak = false,
  hidden = false,
  reject = false,
  external = 0
const harness = await localTLS({
  options: (root) => ({
    config: {
      model: 'fixture-only',
      endpoint: 'https://example.invalid/v1/chat/completions',
      key: 'fixture-owner',
    },
    transport: async () => {
      charged++
      return Response.json(answer)
    },
    compilerPool: {
      get available() {
        return exposeCompiler
      },
      second: false,
      async run(score) {
        compilerCalls++
        const direct = compileDirect(score)
        return [
          verify(score, direct),
          ...(compilerCalls > 1 ? [verify(score, { ...direct, engine: 'cqlib' })] : []),
        ]
      },
    },
    cloud: {
      ...broker({ root: join(root, 'jobs'), limit: 2048 }, () => {
        throw Error('no job expected')
      }),
      resources: async () => ({
        at: new Date().toISOString(),
        states: {
          tianyan_sw: true,
          tianyan_swn: true,
          tianyan_tn: true,
          tianyan_s: true,
          tianyan176: true,
          tianyan_sa: true,
        },
      }),
    },
  }),
  provider: ({ req, res, body, origin }) => {
    if (req.headers.cookie || req.headers.referer || req.headers.origin !== origin) leak = true
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Content-Type': 'application/json',
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors)
      res.end()
      return
    }
    if (req.headers.authorization !== 'Bearer ' + fake) leak = true
    const sample = req.method === 'POST' ? JSON.parse(body.toString()) : null
    if (sample && sample.messages?.some((m) => m.content.includes(fake))) leak = true
    events.push([req.method, req.url, sample?.model ?? null])
    res.writeHead(reject ? 401 : 200, cors)
    res.end(
      JSON.stringify(
        reject
          ? { error: fake }
          : req.method === 'GET'
            ? { data: [{ id: 'alpha' }, { id: 'beta-chat' }, { id: 'alpha' }] }
            : answer,
      ),
    )
  },
  inspect: (req, body) => {
    if (body.includes(fake) || JSON.stringify(req.headers).includes(fake) || req.url.includes(fake))
      leak = true
    if (req.url.startsWith('/api/')) seen.push([req.method, req.url])
  },
})
let browser, context, page
const root = 'test-results/public-browser'
mkdirSync(root, { recursive: true })
try {
  browser = await chromium.launch({ headless: true, args: harness.args })
  context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  page = await context.newPage()
  page.setDefaultTimeout(8500)
  context.on('request', (req) => {
    if (
      ![harness.origin, harness.model].includes(new URL(req.url()).origin) &&
      !/^(?:blob|data):/.test(req.url())
    )
      external++
  })
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/401|ERR_INTERNET_DISCONNECTED|ERR_ABORTED|ERR_FAILED/.test(m.text()))
      errors.push(m.text().slice(0, 160))
  })
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = async (name) => button(name).click()
  const chip = () => click(/^模型设置，/)
  const turn = page.locator('.copilot-turn').last()
  const draft = page.getByLabel('告诉助教你的目标')
  const snapshot = async (label) =>
    page.screenshot({ path: join(root, label + '.png'), mask: [page.locator('input[type=password]')] })
  const inspect = async (label) => {
    await page.evaluate(axe.source)
    const result = await page.evaluate(async () => {
      const r = await window.axe.run(document.querySelector('dialog'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
      return r.violations.map((x) => x.id)
    })
    assert.deepEqual(result, [], label + ' ' + result.join(','))
  }
  let interrupted = false
  await context.route(harness.origin + '/api/capabilities', async (route) => {
    if (!interrupted) {
      interrupted = true
      return route.abort('failed')
    }
    return route.continue()
  })
  await page.goto(harness.origin + '/#play', { waitUntil: 'domcontentloaded' })
  await expect(button(/模型设置，共享模型/)).toBeVisible()
  assert.ok(interrupted)
  assert.equal(charged, 0)
  assert.equal(seen.filter(([method]) => method === 'POST').length, 0)
  await context.unroute(harness.origin + '/api/capabilities')
  checks.push('automatic-recovery-without-post')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 18000 })
  assert.ok((await context.cookies()).some((x) => x.name === '__Host-qits' && x.httpOnly && x.secure))
  await page.evaluate(() => document.fonts.ready)
  await snapshot('home')
  await draft.fill('我还没有发出的需求')
  await page.locator('.prompt-examples button').first().click()
  await expect(turn).toContainText('大模型建议')
  await expect(draft).toHaveValue('我还没有发出的需求')
  assert.equal(charged, 1)
  await chip()
  await expect(page.locator('dialog')).toContainText('今日可用 11 次共享对话')
  await inspect('shared')
  await click('自备 Key')
  await page.getByLabel('API 地址', { exact: true }).fill(harness.model + '/v1/chat/completions')
  await page.getByLabel('API Key', { exact: true }).fill(fake)
  await click('连接并读取模型')
  await expect(button('beta-chat')).toBeVisible()
  await snapshot('models')
  await inspect('personal')
  await page.getByLabel('模型 ID', { exact: true }).fill('beta')
  await expect(button('alpha')).toHaveCount(0)
  await click('beta-chat')
  await click('使用此模型')
  await expect(button(/模型设置，自备模型/)).toBeVisible()
  await expect(page.locator('.copilot-turn')).toHaveCount(0)
  await page.locator('.prompt-examples button').first().click()
  await expect(turn).toContainText('大模型建议')
  assert.deepEqual(events, [
    ['GET', '/v1/models', null],
    ['POST', '/v1/chat/completions', 'beta-chat'],
  ])
  assert.equal(charged, 1)
  const storageSafe = async () =>
    page.evaluate(async (key) => {
      const items = [
        document.body.innerText,
        document.cookie,
        JSON.stringify(localStorage),
        JSON.stringify(sessionStorage),
      ]
      for (const name of await caches.keys()) {
        for (const req of await (await caches.open(name)).keys()) {
          if (req.url.includes('/api/') || req.url.includes('models.example.test')) return false
          items.push(req.url)
        }
      }
      return !items.some((x) => x.includes(key)) && !document.cookie.includes('__Host-qits')
    }, fake)
  assert.ok(await storageSafe())
  checks.push(
    'shared',
    'personal/model-selection',
    'no-browser-storage',
    'fresh-conversation',
    'draft-retained',
  )
  await chip()
  await click('连接并读取模型')
  await click('alpha')
  await click('使用此模型')
  reject = true
  await page.locator('.prompt-examples button').first().click()
  await expect(turn).toContainText('本地方案')
  await expect(turn).toContainText('平台拒绝认证，请检查 Key 和访问权限。')
  assert.deepEqual(events.at(-1), ['POST', '/v1/chat/completions', 'alpha'])
  assert.equal(charged, 1)
  assert.ok(await storageSafe())
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(button(/模型设置，重新连接/)).toBeVisible()
  await chip()
  await expect(page.locator('dialog')).toContainText('上次的 Key 已清除')
  await expect(page.getByLabel('API Key', { exact: true })).toHaveValue('')
  await click('仅本地')
  await click('切到本地')
  for (let i = 0; i < 4; i++) {
    if (i) await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('.prompt-examples button').nth(i).click()
    await expect(turn).toContainText('本地方案')
    if (i < 3) await expect(turn.locator('.accept-score')).toBeVisible()
  }
  checks.push('failed-personal-never-uses-shared', 'cleared-on-reload', 'four-local-examples')
  const tile = page.locator('button.note').first()
  await tile.scrollIntoViewIfNeeded()
  const b = await tile.boundingBox()
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 38, y + 12, { steps: 5 })
  const ghost = page.locator('.drag-note')
  await expect(ghost).toBeVisible()
  const first = await ghost.boundingBox()
  await page.mouse.move(x + 105, y + 28, { steps: 4 })
  await expect.poll(async () => Math.round((await ghost.boundingBox()).x - first.x)).toBeGreaterThan(55)
  await page.mouse.move(2, 2)
  await page.mouse.up()
  checks.push('reduced-motion-drag')
  for (const width of [1366, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width < 400 ? 650 : 768 })
    if (await button('问助教').isVisible()) await click('问助教')
    await chip()
    await click('自备 Key')
    await page.getByLabel('API 地址', { exact: true }).fill(harness.model + '/v1')
    await page.getByLabel('API Key', { exact: true }).fill(fake)
    reject = false
    await click('连接并读取模型')
    await expect(button('beta-chat')).toBeVisible()
    await snapshot('settings-' + width)
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          Array.from(document.querySelectorAll('dialog,.modal-body')).every(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
      ),
      true,
      'width ' + width,
    )
    if (width === 320) await inspect('narrow')
    await click('取消')
    checks.push('settings-' + width)
  }
  await context.setOffline(true)
  await page.goto(harness.origin + '/?offline=1#research/fringe', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.j-brand')).toBeVisible()
  await page.goto(harness.origin + '/?lesson=1', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('h1')).toContainText('相同的读数')
  await page.goto(harness.origin + '/?v=2#play', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('button.note').first()).toBeVisible()
  hidden = await storageSafe()
  assert.equal(hidden, true)
  assert.equal(leak, false)
  assert.equal(charged, 1)
  assert.deepEqual(
    seen.filter(([method]) => method === 'POST'),
    [['POST', '/api/arrange']],
  )
  exposeCompiler = true
  await context.setOffline(false)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(harness.origin + '/?retry=1#play', { waitUntil: 'domcontentloaded' })
  await chip()
  await click('站点共享')
  await click('使用共享模型')
  await click('编译检查')
  await expect(page.locator('dialog')).toContainText('浏览器已完成基础分解')
  assert.equal(compilerCalls, 0)
  await click('比较服务器编译器')
  await expect(page.locator('dialog')).toContainText('仅有基础分解')
  await click('重新比较编译器')
  await expect(page.locator('dialog')).toContainText('CQLib')
  assert.equal(compilerCalls, 2)
  assert.equal(charged, 1)
  assert.deepEqual(
    seen.filter(([method]) => method === 'POST').map((row) => row[1]),
    ['/api/arrange', '/api/compile', '/api/compile'],
  )
  checks.push('compiler-retry-without-resubmission')
  await page.keyboard.press('Escape')
  const fits = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll('dialog, .modal-body, .resource-choice')).every(
        (x) => x.scrollWidth <= x.clientWidth + 1,
      ),
    )
  await click(/查看运行状态/)
  await expect(page.locator('.device-list li')).toHaveCount(6)
  await expect(page.locator('.device-live')).toHaveCount(6)
  await expect(page.locator('.device-list')).toContainText('单振幅')
  await snapshot('resources')
  await inspect('resources')
  checks.push('resource-catalog')
  await page.keyboard.press('Escape')
  await page.locator('.roll-code').click()
  await page.getByLabel('编排代码').fill('WIRES 3; H Q0; CX Q0 Q1; CX Q1 Q2')
  await click('应用到谱面')
  await click('天衍云运行')
  await click('稳定子')
  await expect(button(/提交云仿真/)).toBeEnabled()
  await expect(page.locator('dialog')).toContainText('平台运行中')
  await snapshot('stabilizer')
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 850 })
    assert.ok(await fits(), 'simulation dialog ' + width)
    await snapshot('stabilizer-' + width)
  }
  await inspect('stabilizer')
  await click('张量网络')
  await expect(button(/提交云仿真/)).toBeEnabled()
  checks.push('simulators-compatible-320-390-768')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.locator('.roll-code').click()
  await page.getByLabel('编排代码').fill('WIRES 2; H Q0; RZ Q0 45; CX Q0 Q1')
  await click('应用到谱面')
  await click('天衍云运行')
  await click('稳定子')
  await expect(page.locator('dialog')).toContainText('不能交给稳定子')
  await expect(button(/提交云仿真/)).toBeDisabled()
  await click('张量网络')
  await expect(button(/提交云仿真/)).toBeEnabled()
  checks.push('no-silent-clifford-rounding')
  await page.keyboard.press('Escape')
  await page.goto(harness.origin + '/?bench=1#studio', { waitUntil: 'domcontentloaded' })
  await click('天衍云运行')
  await click('稳定子')
  await expect(page.locator('.resource-note')).toContainText('Clifford')
  await click('张量网络')
  await expect(button(/提交云仿真/)).toBeEnabled()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await fits())
  await snapshot('tensor-390')
  assert.equal(compilerCalls, 2)
  assert.equal(charged, 1)
  assert.equal(seen.filter(([method]) => method === 'POST').length, 3)
  checks.push('workbench-four-simulators-no-charge')
  assert.equal(external, 0)
  assert.deepEqual(errors, [])
  checks.push('offline-journal-lesson-player', 'no-third-party-requests')
  const report = {
    content: JSON.parse(readFileSync('dist/build.json')).content,
    browser: browser.version(),
    checks,
    sharedFixtureCalls: charged,
    personalFixtureCalls: events.length,
    errors,
    external,
    leak,
  }
  writeFileSync(join(root, 'results.json'), JSON.stringify(report, null, 2))
  console.log(report)
} catch (error) {
  if (page) {
    await page
      .screenshot({ path: join(root, 'failure.png'), mask: [page.locator('input[type=password]')] })
      .catch(() => {})
    console.log('completed checks', checks, 'errors', errors, 'events', events)
  }
  throw error
} finally {
  await browser?.close()
  await harness.close()
}
