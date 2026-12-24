import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import axe from 'axe-core'
import { chromium, chromiumRevision, runtimeVersion, expect } from './playwright-runtime.mjs'
import { independentCheck } from '../src/domain/report.ts'
import { LOCAL_SESSION_KEY } from '../src/infra/localSessionStore.ts'
import { start, close } from '../server/app.mjs'

export const results = 'test-results'
mkdirSync(results, { recursive: true })
export const proof = {
  content: JSON.parse(readFileSync('dist/build.json', 'utf8')).content,
  playwright: runtimeVersion,
  revision: chromiumRevision,
  axe: axe.version,
  states: [],
  flows: [],
  errors: [],
  externalRequests: [],
  violations: [],
  isolated: true,
}
export const launch = async () => {
  const browser = await chromium.launch({ headless: true })
  proof.browser = browser.version()
  return browser
}

export async function open(
  browser,
  { width = 1440, height = 900, opts = { config: null }, capture = true, entry = '/?lesson=1' } = {},
) {
  const { server, url } = await start(opts)
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width, height },
    reducedMotion: 'reduce',
    acceptDownloads: true,
    deviceScaleFactor: 1,
  })
  await context.route('**/*', async (route) => {
    const req = route.request()
    const target = new URL(req.url())
    if (target.protocol === 'blob:' || target.protocol === 'data:') return route.continue()
    if (target.origin !== url) {
      proof.externalRequests.push(target.origin)
      return route.abort()
    }
    return route.continue()
  })
  const requests = []
  context.on('request', (r) => {
    if (r.url().endsWith('/api/coach')) requests.push(r.postDataJSON())
  })
  context.on('page', (p) => {
    p.setDefaultTimeout(6500)
    p.on('pageerror', (e) => proof.errors.push(e.message.slice(0, 160)))
    p.on('console', (msg) => {
      if (msg.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|ERR_FAILED|ERR_ABORTED/.test(msg.text()))
        proof.errors.push(msg.text().slice(0, 180))
    })
  })
  const page = await context.newPage()
  const home = async (p = page) => {
    await p.goto(url + entry, { waitUntil: 'domcontentloaded' })
    await expect(p.locator('main h1')).toBeVisible()
    await p.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 })
    await p.evaluate(() => document.fonts.ready)
  }
  const reload = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('main h1')).toBeVisible()
  }
  const btn = (name, exact = true) => page.getByRole('button', { name, exact }).first()
  const click = async (name) => {
    await btn(name).click()
  }
  const pick = async (k, v) => {
    await page.locator('fieldset[data-key="' + k + '"] input[value="' + v + '"]').check()
  }
  const next = async () => {
    await page.locator('.forward button').click()
  }
  const ledger = async () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key))?.payload, LOCAL_SESSION_KEY)
  const stage = async (name) => expect(page).toHaveTitle(new RegExp('^' + name + ' · Q-ITS'))
  const view = async (
    tag,
    { surface = page, axeScan = true, screenshot = capture, full = true } = {},
  ) => {
    await surface.evaluate(() => document.fonts.ready)
    const box = await surface.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      doc: document.documentElement.scrollWidth,
      scrolling: document.scrollingElement.scrollHeight,
      overflow: Array.from(
        document.querySelectorAll(
          'main button,main table,main h1,main h2,main legend,main label,main p,main .panel,main .math,dialog[open] .modal-body',
        ),
      )
        .filter((e) => e.clientWidth > 1 && e.scrollWidth > e.clientWidth + 2)
        .map((e) => e.tagName + ' ' + e.className),
    }))
    assert.ok(box.doc <= box.width, tag + ' has horizontal scrolling')
    assert.deepEqual(box.overflow, [], tag + ' visible content overflow ' + box.overflow)
    const state = { tag, ...box }
    if (axeScan) {
      if (!(await surface.evaluate(() => !!window.axe))) await surface.evaluate(axe.source)
      const result = await surface.evaluate(async () => {
        const audit = await window.axe.run({
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })
        return {
          passes: audit.passes.length,
          manual: audit.incomplete.map((x) => x.id),
          issues: audit.violations.map((v) => ({
            id: v.id,
            nodes: v.nodes
              .slice(0, 5)
              .map((n) => ({ target: n.target, why: n.failureSummary.slice(0, 195) })),
          })),
        }
      })
      state.axe = result.passes
      state.manual = result.manual
      for (const v of result.issues) proof.violations.push({ tag, ...v })
    }
    if (screenshot)
      await surface.screenshot({
        path: join(results, tag + '.png'),
        animations: 'disabled',
        fullPage: full,
      })
    proof.states.push(state)
  }
  const download = async (label, suffix) => {
    const el = btn(label).or(page.getByRole('link', { name: label, exact: true }))
    const [d] = await Promise.all([page.waitForEvent('download'), el.click()])
    assert.ok(d.suggestedFilename().endsWith(suffix))
    return readFileSync(await d.path(), 'utf8')
  }
  const exportCheck = async (mode) => {
    const md = await download('Markdown', '.md')
    const json = await download('JSON', '.json')
    const report = JSON.parse(json)
    assert.match(md, /42.19%/)
    assert.match(md, /同值率/)
    assert.ok(independentCheck(report))
    assert.equal(report.attempt.mode, mode)
    assert.equal(report.finished, true)
    assert.equal(report.hardware.same, 54)
    assert.equal(report.observations.runs.length, 10)
    assert.ok(!/(api[_-]?key|cookie|passport|account|studentId|email|fetch\(|\bBearer\b)/i.test(json))
    writeFileSync(join(results, mode + '-sample.md'), md)
    writeFileSync(join(results, mode + '-sample.json'), json)
    return report
  }
  const finish = async () => {
    await context.close()
    await close(server)
  }
  return {
    page,
    url,
    server,
    context,
    requests,
    home,
    reload,
    btn,
    click,
    pick,
    next,
    ledger,
    stage,
    view,
    download,
    exportCheck,
    finish,
  }
}
export async function scenario(browser, id, options, run) {
  const lab = await open(browser, options)
  try {
    await lab.home()
    await run(lab)
    proof.flows.push(id)
    console.log('ok · ' + id)
  } catch (e) {
    console.error('failure · ' + id + ' · ' + e.message.slice(0, 700))
    await lab.page
      .screenshot({ path: join(results, 'failure-' + id + '.png'), fullPage: true })
      .catch(() => {})
    throw e
  } finally {
    await lab.finish()
  }
}
export async function completeTransfer(lab, answers) {
  const { page, pick, next, stage, btn, requests, reload } = lab
  await stage('独立挑战')
  const count = requests.length
  for (const name of ['实验手册', '实验记录']) await expect(btn(name)).toBeDisabled()
  await expect(
    page.locator('.progress button:enabled,.coach,.below .lucide-arrow-left,.assessment,.routes'),
  ).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('证据充分')
  await expect(page.locator('.forward button')).toBeDisabled()
  await pick('limit', answers.limit)
  await reload()
  await stage('独立挑战')
  await expect(page.locator('[data-key=limit] input:checked')).toHaveValue(answers.limit)
  for (const [key, val] of Object.entries(answers)) if (key !== 'limit') await pick(key, val)
  await next()
  await stage('实验报告')
  assert.equal(requests.length, count, 'model request during transfer')
}
