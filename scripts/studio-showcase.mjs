// Record verified UI states using the managed Chromium. Assemble a GIF and
// a review clip with the editor's own stereo WAV, retimed to the displayed BPM.
// All requests stay on loopback. This does not enable model or cloud access.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, expect } from '../tests/playwright-runtime.mjs'
import { start, close } from '../server/app.mjs'
import { broker } from '../server/cloud.mjs'
import { compiler } from '../server/compiler.mjs'
import { shapeOf, weightsOf } from '../src/composer/distribution.ts'
import { readProject } from '../src/composer/project.ts'
import { wav, render, rateHz } from '../src/composer/music.ts'
import { starter } from '../src/composer/targets.ts'
import { state, probabilities } from '../src/composer/wave.ts'

const folder = 'test-results/showcase'
const frames = join(folder, 'roll')
mkdirSync(frames, { recursive: true })
const browser = await chromium.launch({ headless: true })
const { url, server } = await start({
  config: null,
  guideConfig: null,
  cloud: broker(null),
  compilerPool: compiler(null),
})
const frameRate = 12,
  bpm = 104
const scenes = [],
  tracks = [],
  issues = []
let index = 0
try {
  const page = await browser.newPage({
    locale: 'zh-CN',
    acceptDownloads: true,
    viewport: { width: 1440, height: 1040 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => issues.push(e.name))
  await page.route('**/*', (route) => {
    const t = new URL(route.request().url())
    if (t.origin === url || ['blob:', 'data:'].includes(t.protocol)) return route.continue()
    issues.push(t.protocol)
    return route.abort()
  })
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (name) => button(name).click()
  const download = async (name) => {
    const [f] = await Promise.all([page.waitForEvent('download'), click(name)])
    return readFileSync(await f.path())
  }
  const save = async (n) => {
    await page.evaluate(() => document.fonts.ready)
    await page.mouse.move(0, 0)
    await page.screenshot({ path: join(folder, n + '.png'), animations: 'disabled' })
  }
  async function hold(name, n) {
    const image = await page.screenshot({ animations: 'disabled' })
    scenes.push({ name, first: index, frames: n })
    const end = index + n
    for (; index < end; index++)
      writeFileSync(join(frames, String(index).padStart(4, '0') + '.png'), image)
  }
  async function listen(s) {
    await click(/104 BPM/)
    const track = await download(/导出 WAV/)
    await click(/104 BPM/)
    assert.ok(track.equals(Buffer.from(wav(render(s, bpm, 'blend')))))
    tracks.push({ at: index, data: track.subarray(44) })
    const first = index
    for (let i = 1; i <= s.steps; i++) {
      await page
        .locator('.bar-time button')
        .nth(i - 1)
        .click()
      await page.mouse.move(0, 0)
      const shown = await page.locator('.wave-col .wave-stems strong').allTextContents()
      const expected = probabilities(state(s, true, i))
      assert.equal(shown.length, expected.length)
      shown.forEach((v, j) => assert.ok(Math.abs(parseFloat(v) / 100 - expected[j]) < 0.00051))
      await hold('beat-' + i, Math.round((i * frameRate * 60) / bpm) + first - index)
    }
  }
  await page.goto(url + '/#play', { waitUntil: 'networkidle' })
  await expect(page.locator('.note-grid .note')).toHaveCount(5)
  await save('play')
  await hold('original', 10)
  await listen(starter())
  const center = async (loc) => {
    const rect = await loc.boundingBox()
    assert.ok(rect)
    return [rect.x + rect.width / 2, rect.y + rect.height / 2]
  }
  const startAt = await center(button(/^选择 CX /)),
    end = await center(button('Q0 第 7 拍 空格'))
  await page.mouse.move(...startAt)
  await page.mouse.down()
  for (let step = 1; step <= 13; step++) {
    const fraction = (1 - Math.cos((Math.PI * step) / 13)) / 2
    await page.mouse.move(...startAt.map((x, i) => x + (end[i] - x) * fraction))
    await hold('drag', 1)
  }
  await page.mouse.up()
  await expect(page.locator('.deck-message')).toContainText('在第 7 拍')
  await page.mouse.move(0, 0)
  await hold('unconnected', 17)
  await button('一键调优并试跑').hover()
  await hold('tune', 5)
  await click('一键调优并试跑')
  await expect(page.locator('.copilot-turn')).toContainText('已本地试跑 512 次')
  await expect(button('一键调优并试跑')).toBeEnabled()
  await expect(page.locator('.output-warn')).toHaveCount(0)
  await expect(page.locator('.note-grid .note')).toHaveCount(4)
  await page.mouse.move(0, 0)
  await hold('repaired', 24)
  const field = page.getByLabel('告诉助教你的目标')
  await field.focus()
  const q = '只让 001 和 110 亮，概率 7 比 3'
  for (let i = 1; i <= q.length + 1; i += 2) {
    await field.fill(q.slice(0, i))
    await hold('write', 2)
  }
  await expect(field).toHaveValue(q)
  await field.press('Enter')
  const last = page.locator('.copilot-turn').last()
  await expect(last.locator('.accept-score')).toBeVisible()
  await hold('proposed', 21)
  await last.getByText('改动对照').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('70.0%')
  await expect(dialog).toContainText('30.0%')
  await save('duet')
  await hold('compare', 27)
  await dialog.getByRole('button', { name: '采用并试跑' }).click()
  await expect(last).toContainText('已本地试跑 512 次')
  await page.mouse.move(0, 0)
  await hold('applied', 18)
  await click('保存')
  const { score } = readProject(JSON.parse(await download('导出匿名谱面 JSON')))
  await click('关闭')
  await expect(page.locator('.s-toast')).toHaveCount(0, { timeout: 8000 })
  const weights = weightsOf(shapeOf(score))
  assert.ok(Math.abs(weights[1] - 0.7) < 1e-8 && Math.abs(weights[6] - 0.3) < 1e-8)
  await listen(score)
  await hold('final', 21)
  assert.deepEqual(issues, [])
} finally {
  await browser.close()
  await close(server)
}

const pcm = Buffer.alloc(Math.ceil((index * rateHz) / frameRate) * 4)
for (const track of tracks) track.data.copy(pcm, Math.round((track.at * rateHz) / frameRate) * 4)
writeFileSync(join(folder, 'stereo.pcm'), pcm)
writeFileSync(
  join(folder, 'roll.json'),
  JSON.stringify({ bpm, frameRate, frames: index, scenes }, null, 2) + '\n',
)
const encode = (...args) =>
  execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-threads',
      '3',
      '-framerate',
      String(frameRate),
      '-i',
      join(frames, '%04d.png'),
      ...args,
    ],
    { stdio: 'inherit' },
  )
encode(
  '-f',
  's16le',
  '-ar',
  String(rateHz),
  '-ac',
  '2',
  '-i',
  join(folder, 'stereo.pcm'),
  '-c:v',
  'libx264',
  '-threads',
  '4',
  '-crf',
  '16',
  '-pix_fmt',
  'yuv420p',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-c:a',
  'aac',
  '-b:a',
  '128k',
  '-movflags',
  '+faststart',
  '-frames:v',
  String(index),
  join(folder, 'roll.mp4'),
)
encode(
  '-filter_complex_threads',
  '3',
  '-filter_complex',
  '[0:v]trim=end_frame=' +
    index +
    ',scale=1152:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
  '-frames:v',
  String(index),
  '-loop',
  '0',
  join(folder, 'roll.gif'),
)
console.log('Verified', index, 'frames and', tracks.length, 'stereo tracks')
