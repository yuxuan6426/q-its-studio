// Optional. Capture real UI frames with managed Chromium and encode with a
// separately installed FFmpeg. This does not publish or overwrite documentation.
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from '../tests/playwright-runtime.mjs'
import { start, close } from '../server/app.mjs'
import { candidates, distribution, matchRate, percent } from '../src/domain/physics.ts'

const base = join('test-results', 'showcase'),
  frames = join(base, 'frames')
mkdirSync(frames, { recursive: true })
const { url, server } = await start({ config: null })
const browser = await chromium.launch({ headless: true })
try {
  const p = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  await p.goto(url + '/?lesson=1', { waitUntil: 'networkidle' })
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ fullPage: true, path: join(base, 'home.png') })
  for (const choice of ['open', 'ambiguous']) {
    await p.locator('input[value="' + choice + '"]').check()
    await p.locator('.forward button').click()
  }
  await p.mouse.move(0, 0)
  const angles = [
    ...Array.from({ length: 31 }, (_, i) => i * 3),
    ...Array.from({ length: 29 }, (_, i) => 87 - i * 3),
  ]
  const timing = []
  let count = 0
  for (const angle of angles) {
    await p.locator('#basis').fill(String(angle))
    const actual = await p.locator('.rate-line b').allTextContents()
    assert.deepEqual(
      actual,
      candidates.map((k) => percent(matchRate(distribution(k, angle)))),
    )
    const image = await p.locator('.basis').screenshot({ animations: 'disabled' })
    if (angle === 45) writeFileSync(join(base, 'basis-45.png'), image)
    if (angle === 90) writeFileSync(join(base, 'basis-x.png'), image)
    const copies = angle === 0 ? 12 : angle === 90 ? 26 : angle === 45 ? 10 : 1
    timing.push({ firstFrame: count, angle, displayed: actual, frames: copies })
    for (let i = 0; i < copies; i++)
      writeFileSync(join(frames, 'angle-' + String(count++).padStart(3, '0') + '.png'), image)
  }
  await p.getByRole('button', { name: 'X 基 · 90°' }).click()
  await p.locator('input[value=distinct]').check()
  await p.locator('.forward button').click()
  await p.mouse.move(0, 0)
  await p.locator('.plot-panel').screenshot({ path: join(base, 'hardware.png') })
  writeFileSync(join(base, 'frames.json'), JSON.stringify(timing, null, 2) + '\n')
  execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-framerate',
      '12',
      '-i',
      join(frames, 'angle-%03d.png'),
      '-filter_complex',
      '[0:v]split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
      '-frames:v',
      String(count),
      '-loop',
      '0',
      join(base, 'basis.gif'),
    ],
    { stdio: 'inherit' },
  )
  console.log('verified angles', angles.length, 'frames', count)
} finally {
  await browser.close()
  await close(server)
}
