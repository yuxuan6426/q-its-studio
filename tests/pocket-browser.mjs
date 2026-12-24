import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { expect } from './playwright-runtime.mjs'
import { results } from './harness.mjs'
import { readPocketHTML } from '../src/pocket/file.ts'
import { replay } from '../tools/replay.mjs'

// Click through real exports. The viewer is opened separately, with no
// server connection, browser storage, cached application or accounts.
export async function pocketTests(browser, { page, context, view, click, download, url }) {
  const files = await browser.newContext({
    offline: true,
    acceptDownloads: true,
    locale: 'zh-CN',
    viewport: { width: 1320, height: 925 },
    reducedMotion: 'reduce',
  })
  const errors = [],
    remote = []
  const surface = await files.newPage()
  surface.setDefaultTimeout(5500)
  surface.on('pageerror', (e) => errors.push(e.message.slice(0, 100)))
  surface.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 120))
  })
  surface.on('request', (r) => {
    if (!['file:', 'blob:', 'data:'].includes(new URL(r.url()).protocol))
      remote.push(new URL(r.url()).origin)
  })
  const get = (name) => surface.getByRole('button', { name, exact: typeof name === 'string' })
  const show = async (tag) => view('offline-' + tag, { surface })
  const open = async (label, name) => {
    const data = (await download(label, '.html')).toString('utf8')
    assert.ok(!data.includes('STUDIO_HIDDEN_NAME'))
    const file = resolve(results, 'offline-' + name + '.html')
    writeFileSync(file, data)
    assert.equal(spawnSync(process.execPath, ['tools/check-report.mjs', file]).status, 0)
    await surface.goto(pathToFileURL(file).href)
    await expect(surface.locator('.matrix')).toBeVisible()
    return readPocketHTML(data)
  }
  const replayFile = async (label) => {
    const [file] = await Promise.all([surface.waitForEvent('download'), get(label).click()])
    const contents = JSON.parse(readFileSync(await file.path(), 'utf8'))
    assert.ok(replay(contents).length)
    return contents
  }
  try {
    await context.setOffline(true)
    await click('保存')
    await page.getByRole('textbox', { name: '作品名称' }).fill('STUDIO_HIDDEN_NAME')
    const song = await open('导出离线演示页', 'score')
    assert.equal(song.items[0].score.n, 3)
    await show('song')
    await get('播放谱面').click()
    await expect(surface.locator('.timeline strong')).toContainText(/0[2-6] /)
    await get('暂停回放').click()
    await get(/第 2 拍 X Q2/).click()
    await expect(surface.locator('.note')).toContainText('概率发生了变化')
    await get(/第 4 拍 X Q2/).click()
    await expect(surface.locator('.note')).toContainText('完整变换相同')
    await get(/Q0 读出 Z/).click()
    await surface.locator('summary').filter({ hasText: '当前门序' }).click()
    const edit = await replayFile('当前谱面 JSON')
    assert.equal(edit.score.notes.length, 3)
    assert.equal(edit.score.axes[0], 'X')
    await get('恢复原稿').click()
    await expect(surface.locator('.caption')).toContainText('点门可暂停')
    assert.deepEqual((await replayFile('当前谱面 JSON')).score, song.items[0].score)
    await click('关闭')
    await page.goto(url + '/#quest/fill')
    const game = await open('导出离线闯关页', 'challenge')
    assert.deepEqual(Object.keys(game.data).sort(), ['base', 'format', 'slots', 'target'])
    await surface.setViewportSize({ width: 320, height: 690 })
    await get('给点提示').click()
    await get(/空位 1，选择/).click()
    await expect(surface.locator('#slot-0 button').first()).toBeFocused()
    await show('gaps')
    await get('重新开始').click()
    await expect(get('给点提示')).toHaveAttribute('aria-pressed', 'false')
    for (const [i, j] of game.deck.solutions[0].picks.entries())
      await surface
        .locator('#slot-' + i + ' button')
        .nth(j)
        .click()
    await expect(surface.locator('.puzzle h2')).toHaveText('目标态已达成')
    await replayFile('导出解法')
    await show('puzzle')
    await page.goto(url + '/#book/samples')
    await click('真机上的调优')
    await click('导出实验')
    const pair = await open('导出离线对照页', 'pair')
    assert.equal(pair.items.length, 2)
    await get(/^B.*真机/).click()
    await expect(surface.locator('.graph')).toContainText('记录频率')
    await get('对比两版理想末态').click()
    await expect(surface.locator('.graph')).not.toContainText('记录频率')
    await get('换回本版计数').click()
    await get(/Q0 读出 Z/).click()
    await expect(surface.locator('.graph')).not.toContainText('记录频率')
    await get('恢复原稿').click()
    await surface.locator('summary').filter({ hasText: 'B · 映射' }).click()
    assert.deepEqual(await replayFile('下载记录 B JSON'), pair.data.records[1])
    await surface.setViewportSize({ width: 1280, height: 880 })
    await surface.locator('summary').filter({ hasText: '展开所有位串' }).click()
    await show('experiment')
    await surface.setViewportSize({ width: 390, height: 844 })
    await show('data-mobile')
    assert.deepEqual(remote, [])
    assert.deepEqual(errors, [])
  } finally {
    await files.close()
  }
}
