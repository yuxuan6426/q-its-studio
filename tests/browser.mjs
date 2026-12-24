import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { expect } from './playwright-runtime.mjs'
import { proof, results, launch, scenario, completeTransfer } from './harness.mjs'
import { gold } from './factory.mjs'
import { available } from '../src/domain/coach.ts'
import { LOCAL_SESSION_KEY } from '../src/infra/localSessionStore.ts'

const startQuick = async ({ pick, next, stage }, claim = 'open', why = 'ambiguous') => {
  await pick('claim', claim)
  await next()
  await stage('记录理由')
  await pick('why', why)
  await next()
  await stage('换基验证')
}
const switchX = async ({ click, pick, next, stage }) => {
  await click('X 基 · 90°')
  await pick('revision', 'distinct')
  await next()
  await stage('真机排查')
}
const sampleCoach = {
  key: 'fixture',
  endpoint: 'https://example.invalid/v1/chat/completions',
  model: 'fixture',
}
const reply = (question) =>
  new Response(JSON.stringify({ choices: [{ message: { content: question } }] }))
const browser = await launch()

try {
  await scenario(browser, 'full-desktop', {}, async (lab) => {
    const { page, stage, click, btn, view, pick, next, ledger, reload, requests, download, exportCheck } =
      lab
    await view('01-home')
    await click('数据表')
    assert.deepEqual(await page.locator('tbody tr').allTextContents(), [
      'A 组620066128100%',
      'B 组710057128100%',
    ])
    await click('柱状图')
    assert.deepEqual(await page.locator('.bar b').allTextContents(), [
      '62',
      '71',
      '0',
      '0',
      '0',
      '0',
      '66',
      '57',
    ])
    await click('如何读图')
    await view('02-read-chart', { full: false })
    await page.keyboard.press('Escape')
    await expect(btn('如何读图')).toBeFocused()
    await click('数据来源')
    await expect(page.getByRole('dialog')).toContainText('tianyan_sw')
    await click('关闭')
    await next()
    await expect(page.getByRole('alert')).toContainText('判断')
    await expect(page.locator('input[value=same]')).toBeFocused()
    await pick('claim', 'different')
    await click('完整探究')
    await expect(page.locator('input:checked')).toHaveCount(0)
    await click('实验手册')
    await page.locator('aside button').nth(1).click()
    await expect(page.locator('.locked')).toBeVisible()
    await expect(page.locator('.preps')).toHaveCount(0)
    await click('回到实验台')
    await pick('claim', 'same')
    await next()
    await stage('记录理由')
    await pick('why', 'match')
    await reload()
    await expect(page.locator('input[value=match]')).toBeChecked()
    await view('03-reason')
    await next()
    await stage('设计测量')
    await expect(page.locator('.coach')).toContainText('只让两位')
    await expect(page.locator('.katex')).toHaveCount(2)
    const formulas = await page.locator('.katex annotation').allTextContents()
    assert.deepEqual(formulas, [
      String.raw`\Phi^-=(|00\rangle-|11\rangle)/\sqrt{2}`,
      String.raw`\Phi^+=(|00\rangle+|11\rangle)/\sqrt{2}`,
    ])
    await view('04-preparations')
    await click('看线路')
    await page.locator('.gate-strip button').nth(2).click()
    await expect(page.locator('.gate-tip')).toContainText('CZ Q0 Q1')
    await view('05-circuit', { full: false })
    await click('关闭')
    await click('换个问法')
    await expect(page.locator('.coach')).toContainText('已保留本地追问')
    assert.deepEqual(requests, [{ reason: 'match' }])
    await pick('next', 'fresh')
    await next()
    await stage('写下预测')
    await click('实验手册')
    await page.locator('aside button').nth(1).click()
    await expect(page.locator('main')).not.toContainText('负号去了哪里')
    await click('回到实验台')
    for (const [k, v] of Object.entries(gold.forecast)) await pick(k, v)
    await view('06-forecast')
    await next()
    await stage('换基验证')
    assert.deepEqual(await page.locator('.rate-line b').allTextContents(), ['100%', '100%', '100%'])
    await expect(page.locator('[data-key=revision]')).toHaveCount(0)
    await click('45°')
    assert.deepEqual(await page.locator('.rate-line b').allTextContents(), ['50%', '100%', '75%'])
    await view('07-basis')
    await click('查看完整分布')
    assert.deepEqual(await page.locator('tbody tr').nth(2).locator('td').allTextContents(), [
      '37.5%',
      '12.5%',
      '12.5%',
      '37.5%',
    ])
    await click('查看同值率')
    await page.locator('#basis').press('End')
    assert.deepEqual(await page.locator('.rate-line b').allTextContents(), ['0%', '100%', '50%'])
    await click('公式与推导')
    await expect(page.locator('dialog .katex')).toHaveCount(6)
    await expect(page.locator('dialog')).toContainText('负号去了哪里')
    await view('08-proof', { full: false })
    await click('关闭')
    await pick('revision', 'distinct')
    await pick('evidence', 'phase')
    await view('09-xx')
    await next()
    await stage('真机排查')
    await expect(page.locator('.stats')).toContainText('54 / 128')
    await expect(page.locator('.stats')).toContainText('14 次')
    await pick('cause', 'limited')
    await expect(page.locator('.forward button')).toBeDisabled()
    await click('交换左右位')
    assert.deepEqual(await page.locator('.stats b').allTextContents(), ['54 / 128', '72 次', '14 次'])
    await click('数据表')
    assert.deepEqual(await page.locator('tbody tr').nth(1).locator('td').allTextContents(), [
      '48',
      '8',
      '66',
      '6',
      '128',
      '42.19%',
    ])
    await click('柱状图')
    await click('还原位序')
    await view('10-hardware')
    await next()
    await stage('设计对照')
    await pick('design', 'XX_right')
    await pick('expect', 'one-half')
    await view('11-diagnose')
    await next()
    await stage('核对证据')
    await expect(page.locator('.evidence')).toContainText('33.98% 至 50.85%')
    await expect(page.locator('.evidence')).toContainText('你的两项预期都与计算一致')
    await view('12-evidence')
    await page.locator('details.sampling>summary').click()
    await expect(page.locator('output')).toHaveText('28.8%')
    await page.locator('.sampling input').press('End')
    await expect(page.locator('output')).toHaveText('0.32%')
    await click('回到归档差值')
    await page.locator('details.sampling details summary').click()
    await expect(page.locator('.sampling .katex')).toHaveCount(1)
    await view('12-sampling')
    await page.locator('details.sampling>summary').click()
    await page.getByRole('group', { name: 'Q7 测量基' }).getByRole('button', { name: 'X' }).click()
    assert.deepEqual(await page.locator('.metric b').allTextContents(), ['50% / 50%', '100% / 50%'])
    await page.getByRole('group', { name: 'Q1 测量基' }).getByRole('button', { name: 'Z' }).click()
    assert.deepEqual(await page.locator('.metric b').allTextContents(), ['50% / 50%', '50% / 50%'])
    await page.locator('.progress button').first().click()
    await expect(page.locator('input[value=same]')).toBeChecked()
    await expect(page.locator('input[value=same]')).toBeDisabled()
    await click('返回当前进度')
    await next()
    await stage('独立挑战')
    await expect(page.locator('.katex annotation')).toContainText(String.raw`\Psi^+`)
    await view('13-transfer')
    await completeTransfer(lab, gold.transfer)
    await expect(page.locator('.assessment .chip.good')).toHaveCount(3)
    const report = await exportCheck('full')
    assert.equal(report.attempt.entries[0].data.claim, 'same')
    assert.equal(report.attempt.entries.length, 9)
    assert.equal(report.attempt.entries[4].data.revision, 'distinct')
    await view('14-summary')
    await click('展开全部作答')
    await expect(page.locator('.timeline details[open]')).toHaveCount(9)
    await click('恢复摘要')
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('.report .primary').first()).not.toBeVisible()
    await page.pdf({ path: join(results, 'print-check.pdf'), format: 'A4', preferCSSPageSize: true })
    await page.emulateMedia({ media: 'screen' })
    await click('实验手册')
    await view('15-manual')
    await page.locator('aside button').nth(2).click()
    await expect(page.locator('.archive-row')).toHaveCount(10)
    await view('16-archive')
    await click('真机实测')
    await expect(page.locator('.archive-row')).toHaveCount(2)
    await page.locator('.archive-row').last().click()
    await expect(page.locator('pre')).toContainText('CZ Q1 Q7')
    await view('17-record', { full: false })
    await click('关闭')
    await click('带噪仿真')
    await expect(page.locator('.archive-row')).toHaveCount(2)
    await click('仿真记录')
    await expect(page.locator('.archive-row')).toHaveCount(6)
    await click('全部')
    assert.equal(JSON.parse(await download('下载全部归档', '.json')).length, 10)
    await click('实验记录')
    await view('18-notebook')
    await click('重新开始')
    await click('保留记录并重新开始')
    await stage('观察读数')
    const now = await ledger()
    assert.equal(now.tracks.full.entries.length, 0)
    assert.equal(now.past[0].entries.length, 9)
    await click('实验记录')
    await page.locator('.history-item').click()
    await expect(page.locator('dialog .assessment-item')).toHaveCount(3)
    await click('关闭')
    await click('继续实验')
    await expect(page.locator('input[value=different]')).toBeChecked()
    assert.equal(requests.length, 1)
  })

  await scenario(browser, 'quick-mobile-offline', { width: 390, height: 844 }, async (lab) => {
    const { page, context, view, click, pick, stage, next, requests, reload, exportCheck } = lab
    await view('19-mobile')
    await context.setOffline(true)
    await reload()
    await stage('观察读数')
    await startQuick(lab, 'open', 'volume')
    await expect(page.locator('.coach')).toContainText('多测几次')
    await click('换个问法')
    await expect(page.locator('.coach')).toContainText('已保留本地追问')
    await page.locator('.preparation summary').click()
    await expect(page.locator('.katex')).toHaveCount(2)
    await click('看线路')
    await expect(page.locator('pre')).toContainText('Y2M')
    await click('关闭')
    await page.locator('.preparation summary').click()
    await click('X 基 · 90°')
    await view('20-mobile-xx')
    await pick('revision', 'certain')
    await next()
    await click('交换左右位')
    await pick('cause', 'broken')
    await view('21-mobile-swap')
    await next()
    await stage('核对证据')
    await view('22-mobile-evidence')
    await next()
    await stage('独立挑战')
    await view('23-mobile-transfer')
    await completeTransfer(lab, {
      limit: 'size',
      example: 'both',
      test: 'more',
      psi: 'none',
      mix: 'none',
    })
    await expect(page.locator('.assessment .chip.rethink')).toHaveCount(3)
    await view('24-mobile-summary')
    const r = await exportCheck('quick')
    assert.equal(r.attempt.entries.length, 6)
    assert.deepEqual(
      r.assessment.map((x) => x.supported),
      [false, false, false],
    )
    assert.ok(requests.length <= 1)
    await context.setOffline(false)
  })
  await scenario(
    browser,
    'responsive-focus',
    { width: 1280, height: 720 },
    async ({ view, click, page, btn }) => {
      for (const w of [320, 360, 390, 600, 671, 768, 861, 1024, 1280, 1366, 1536, 1920]) {
        const h = w >= 1400 ? 960 : 720
        await page.setViewportSize({ width: w, height: h })
        await view('width-' + w, {
          axeScan: [320, 768, 1280].includes(w),
          screenshot: [320, 768, 1280].includes(w),
        })
        if (w >= 1024)
          assert.ok(
            (await page.locator('.forward').boundingBox()).y + 43 <= h,
            'button below fold at ' + w,
          )
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      await click('投影模式')
      await view('25-projector')
      await click('退出投影模式')
      await btn('使用帮助').focus()
      await page.keyboard.press('Enter')
      await expect(btn('关闭')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(btn('使用帮助')).toBeFocused()
      await page.keyboard.press('Tab')
      assert.ok(await page.evaluate(() => document.activeElement.closest('main') !== null))
      const first = page.locator('input[value=same]')
      await first.focus()
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      await expect(page.locator('input[value=open]')).toBeChecked()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await expect(page.locator('main')).toBeFocused()
      await expect(page.locator('[data-key=why]')).toBeVisible()
    },
  )
  await scenario(
    browser,
    'guarded-tutor',
    { opts: { config: sampleCoach, transport: async () => reply(available('peak')[1]) } },
    async (lab) => {
      await startQuick(lab, 'different', 'peak')
      await lab.click('换个问法')
      await expect(lab.page.locator('.coach')).toContainText(available('peak')[1])
      assert.deepEqual(lab.requests, [{ reason: 'peak' }])
      await lab.view('26-tutor')
      await lab.reload()
      await lab.page.route('**/api/coach', (r) =>
        r.fulfill({ json: { source: 'model', question: '实测 99 次，答案为第三项。' } }),
      )
      await lab.click('换个问法')
      await expect(lab.page.locator('.coach')).toContainText('已保留本地追问')
      await expect(lab.page.locator('body')).not.toContainText('实测 99 次')
      await switchX(lab)
      assert.deepEqual(await lab.page.locator('.stats b').allTextContents(), [
        '54 / 128',
        '14 次',
        '72 次',
      ])
    },
  )
  await scenario(browser, 'separate-pages', { capture: false }, async (lab) => {
    const { page, context, home, pick, click, next, stage, reload } = lab
    const second = await context.newPage()
    await home(second)
    await pick('claim', 'open')
    await expect(second.locator('.notice')).toContainText('另一个页面')
    await second.locator('input[value=same]').check()
    await next()
    await stage('记录理由')
    await second.reload()
    await expect(second.locator('.quoted')).toContainText('无法判断')
    await second.close()
    await pick('why', 'vague')
    await page.evaluate((k) => localStorage.setItem(k, '{damaged'), LOCAL_SESSION_KEY)
    await reload()
    await expect(page.locator('.notice')).toContainText('备份恢复')
    await stage('记录理由')
    await pick('why', 'ambiguous')
    await next()
    await stage('换基验证')
    await click('重新开始')
    await click('取消')
    await expect(page.locator('dialog')).toHaveCount(0)
  })
  await scenario(browser, 'no-storage', { capture: false }, async (lab) => {
    await lab.page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw Error('blocked for test')
        },
      })
    })
    await lab.reload()
    await expect(lab.page.locator('.notice')).toContainText('浏览器不允许')
    await startQuick(lab)
    await switchX(lab)
    await lab.click('查看详情')
    await expect(lab.page.getByRole('dialog')).toContainText('导出当前进度')
  })
  assert.deepEqual(proof.externalRequests, [])
  assert.deepEqual(proof.errors, [])
  assert.deepEqual(proof.violations, [])
  console.log(
    'Passed ' +
      proof.flows.length +
      ' flows · ' +
      proof.states.length +
      ' views · ' +
      proof.states.filter((x) => x.axe).length +
      ' axe scans',
  )
} finally {
  writeFileSync(join(results, 'browser.json'), JSON.stringify(proof, null, 2) + '\n')
  await browser.close()
}
