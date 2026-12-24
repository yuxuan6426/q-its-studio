// Exercise the file:// product while fully offline. Build the reference from
// projection amplitudes for the two named kets, independent of the app's gates.
import { chromium, expect } from './playwright-runtime.mjs'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const folder = 'test-results/gallery'
const entry = pathToFileURL(join(folder, 'index.html')).href
const fmt = (p) => (p * 100).toFixed(2) + '%'
function born(label, outcome, sign) {
  function branch(ket) {
    let re = 1,
      im = 0
    for (let i = 0; i < 3; i++) {
      const bit = ket[i],
        read = outcome[i]
      if (label[i] === 'Z') {
        if (bit !== read) return [0, 0]
        continue
      }
      re /= Math.SQRT2
      im /= Math.SQRT2
      if (bit === '1') {
        if (read === '1') {
          re = -re
          im = -im
        }
        if (label[i] === 'Y') [re, im] = [im, -re]
      }
    }
    return [re, im]
  }
  const a = branch('001'),
    b = branch('110')
  return a.reduce((s, x, j) => s + (Math.sqrt(0.7) * x + sign * Math.sqrt(0.3) * b[j]) ** 2, 0)
}
const bins = Array.from({ length: 8 }, (_, i) => i.toString(2).padStart(3, '0'))
const report = {
  widths: [1440, 1024, 768, 390, 320],
  chapters: 0,
  audio: 0,
  opened: 0,
  scans: 0,
  bases: 0,
  bins: 0,
  downloads: 0,
  absoluteTolerance: 1e-12,
}
const browser = await chromium.launch()
const problems = []
const accessible = async (page) => {
  await page.evaluate(readFileSync('node_modules/axe-core/axe.min.js', 'utf8'))
  const violations = await page.evaluate(async () => {
    const runOnly = { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
    return (await window.axe.run({ runOnly })).violations.map((t) => [t.id, t.nodes.map((n) => n.target)])
  })
  assert.deepEqual(violations, [])
  report.scans++
}
async function checkBasis(page, key) {
  await expect(page.locator('#basis')).toHaveText(key)
  const shown = await page
    .locator('.chart tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('th').textContent,
        ...[...row.querySelectorAll('td')].map((cell) => [
          cell.querySelector('b').textContent,
          cell.querySelector('i').style.getPropertyValue('--width'),
        ]),
      ]),
    )
  const exact = [1, -1].map((sign) => bins.map((out) => born(key, out, sign)))
  // Check the unrounded table as well as the rendered values and bar lengths.
  const embedded = await page.evaluate((basis) => directions[basis], key)
  for (const [j, row] of exact.entries()) {
    assert.equal(embedded[j].length, 8)
    for (const [i, value] of row.entries())
      assert.ok(Math.abs(value - embedded[j][i]) <= report.absoluteTolerance, key + ' ' + j + ' ' + i)
  }
  const even = (r) => r[0] + r[3] + r[5] + r[6]
  for (const r of exact) assert.ok(Math.abs(r.reduce((a, b) => a + b) - 1) < 1e-9)
  await expect(page.locator('#why')).toContainText(
    'A 为 ' + fmt(even(exact[0])) + '，B 为 ' + fmt(even(exact[1])) + '。',
  )
  assert.deepEqual(
    shown,
    bins.map((label, i) => [label, ...exact.map((r) => [fmt(r[i]), fmt(r[i])])]),
    key,
  )
  report.bases++
  report.bins += 16
}
async function playAll(p) {
  const video = p.locator('video')
  const info = await video.evaluate((v) => [
    v.videoWidth,
    v.videoHeight,
    v.textTracks[0]?.cues?.length,
    Math.round(v.duration * 1000),
  ])
  assert.deepEqual(info, [1440, 1040, 4, 24167])
  for (let k = 3; k >= 0; k--) {
    const b = p.locator('[data-at]').nth(k)
    await b.click()
    await expect(video).toBeInViewport({ ratio: 0.85 })
    await expect(b).toHaveAttribute('aria-current', 'true')
    await p.waitForFunction(() => {
      const v = document.querySelector('video')
      return !v.paused && v.readyState >= 3
    })
    report.chapters++
    if (k) await video.evaluate((v) => v.pause())
  }
  for (const i of [0, 1]) {
    const audio = p.locator('audio').nth(i)
    await audio.evaluate((a) => a.play())
    await p.waitForFunction(
      (index) =>
        Array.from(document.querySelectorAll('video,audio')).every((x, j) =>
          j === index ? !x.paused && x.currentTime > 0 && x.readyState >= 3 : x.paused,
        ),
      i + 1,
    )
    assert.ok(Math.abs((await audio.evaluate((a) => a.duration)) - (8 * 60) / 104) < 0.0001)
    report.audio++
  }
  await video.evaluate((v) => v.play())
  await p.waitForFunction(() => Array.from(document.querySelectorAll('audio')).every((a) => a.paused))
  await video.evaluate((v) => v.pause())
}
async function choose(p) {
  const q2 = p.locator('input[name=q2][value=Z]')
  await q2.focus()
  await p.keyboard.press('ArrowRight')
  await expect(p.locator('#basis')).toHaveText('XZZ')
  await p.locator('#xxx').click()
  await expect(p.locator('#why')).toContainText('95.83%，B 为 4.17%')
  await p.locator('.pair details summary').click()
  await p.locator('#phase').screenshot({ path: 'test-results/gallery-phase.png', animations: 'disabled' })
  await accessible(p)
  await p.locator('#zzz').click()
  const axis = 'ZXY'
  for (const c2 of axis)
    for (const c1 of axis)
      for (const c0 of axis) {
        for (const [q, value] of [c0, c1, c2].entries())
          await p.locator('input[name=q' + q + '][value=' + value + ']').check()
        await checkBasis(p, c2 + c1 + c0)
      }
  await expect(p.locator('#wins')).toContainText('已找全')
  assert.deepEqual((await p.locator('#found').innerText()).split(' · ').sort(), [
    'XXX',
    'XYY',
    'YXY',
    'YYX',
  ])
}
async function portable(p) {
  const files = await p.locator('a[download]').all()
  assert.equal(files.length, 4)
  for (const link of files) {
    const [item] = await Promise.all([p.waitForEvent('download'), link.click()])
    assert.equal(item.suggestedFilename(), await link.getAttribute('href'))
    const original = readFileSync(fileURLToPath(new URL(await link.getAttribute('href'), entry)))
    assert.ok(original.equals(readFileSync(await item.path())))
    report.downloads++
  }
  const links = await p.locator('a[href$=".html"]').evaluateAll((list) => list.map((node) => node.href))
  assert.equal(new Set(links).size, 6)
  for (const url of links) {
    await p.goto(url)
    await expect(p.getByRole('button', { name: '播放谱面' }).first()).toBeVisible()
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    report.opened++
  }
}
try {
  for (const width of report.widths) {
    const p = await browser.newPage({
      viewport: { width, height: width > 900 ? 940 : 844 },
      acceptDownloads: true,
      locale: 'zh-CN',
      reducedMotion: 'reduce',
    })
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => problems.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') problems.push(m.text())
    })
    p.on('request', (r) => {
      if (!['file:', 'data:', 'blob:'].includes(new URL(r.url()).protocol))
        problems.push('external request')
    })
    await p.context().setOffline(true)
    await p.goto(entry, { waitUntil: 'load' })
    await p.waitForFunction(() => document.querySelector('video').readyState >= 1)
    await expect(p.locator('#why')).toContainText('30.00%')
    const targets = await p.locator('[href],[src]').evaluateAll((all) => all.map((n) => n.href || n.src))
    for (const href of targets) {
      const url = new URL(href)
      if (url.protocol === 'file:') assert.ok(existsSync(fileURLToPath(url)))
      else assert.equal(url.origin, 'http://127.0.0.1:43189')
    }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    if (width === 1440 || width === 320) {
      await p.screenshot({
        path: 'test-results/gallery-' + width + '.png',
        fullPage: true,
        animations: 'disabled',
      })
      await accessible(p)
    }
    if (width === 1440 || width === 390) {
      await playAll(p)
      if (width === 1440) await choose(p)
      else {
        for (const axis of [0, 1, 2]) await p.locator('input[name=q' + axis + '][value=X]').check()
        await expect(p.locator('#why')).toContainText('95.83%，B 为 4.17%')
      }
      await portable(p)
    }
    await p.close()
  }
  assert.deepEqual(problems, [])
  assert.deepEqual(
    [
      report.chapters,
      report.audio,
      report.opened,
      report.scans,
      report.bases,
      report.bins,
      report.downloads,
    ],
    [8, 4, 12, 3, 27, 432, 8],
  )
  writeFileSync('test-results/gallery.json', JSON.stringify(report, null, 2) + '\n')
  console.log(report)
} finally {
  await browser.close()
}
