// Produce a portable, account-free review folder. No network, model, or device calls.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { embedPocket, readPocketHTML } from '../src/pocket/file.ts'
import { readProject } from '../src/composer/project.ts'
import { description, parseRun } from '../src/composer/records.ts'
import { shapeOf, circular } from '../src/composer/distribution.ts'
import { render, wav } from '../src/composer/music.ts'
import { probabilities, state } from '../src/composer/wave.ts'
import { stabilityReport, stabilityCSV } from '../src/lab/stability.ts'
import { replay } from '../tools/replay.mjs'
import samples from '../src/content/premieres.json' with { type: 'json' }

const root = join('test-results', 'gallery')
mkdirSync(root, { recursive: true })
const save = (name, body) => writeFileSync(join(root, name), body)
const source = (name) =>
  readFileSync(join('scripts/gallery', name), 'utf8').replaceAll('\r\n', '\n').trim()
const data = (name, value) => save(name + '.json', JSON.stringify(value, null, 2) + '\n')
const template = readFileSync('dist/pocket.txt', 'utf8')

for (const [path, to] of Object.entries({
  'public/qits.svg': 'qits.svg',
  'docs/images/play.png': '编排台.png',
  'docs/images/roll.mp4': '编排台演示.mp4',
  'test-results/pocket/piano.html': '三轨合奏.html',
  'test-results/pocket/challenge.html': '补全缺拍.html',
  'test-results/pocket/hardware.html': '调优前后.html',
}))
  copyFileSync(path, join(root, to))
const records = ['tianyan_sw', 'tianyan176'].map((backend) => {
  const candidates = samples.entries.filter(
    (x) => x.title === '两轮改稿 · 1 比 3' && x.report.entry.backend === backend,
  )
  assert.equal(candidates.length, 1)
  return candidates[0].report
})
assert.deepEqual(records[0].entry.score, records[1].entry.score)
assert.deepEqual(
  records.map((v) => description(parseRun(v)).logical),
  [
    [130, 382],
    [154, 358],
  ],
)
assert.equal(stabilityReport().total, 28672)
save('两轮改稿.html', embedPocket(template, { format: 'qits.sheets.1', records }))
data('复测', stabilityReport())
save('复测.csv', stabilityCSV())

const pair = ['七比三同相', '七比三反相'].map((title, i) => {
  const project = JSON.parse(readFileSync('docs/examples/phase-' + (i ? 'b' : 'a') + '.json', 'utf8'))
  const { score, settings } = readProject(project)
  assert.equal(score.n, 3)
  assert.equal(score.notes.length, i + 4)
  if (i) assert.ok(score.notes.some((g) => g.at === 1 && g.op === 'Z' && g.q === 0))
  assert.deepEqual(score.axes, ['Z', 'Z', 'Z'])
  const { weights, phases } = shapeOf(score)
  assert.ok(Math.abs(weights[1] - 70) < 1e-8 && Math.abs(weights[6] - 30) < 1e-8)
  assert.ok(Math.abs(circular(phases[6] - phases[1] - 180 * i)) < 1e-8)
  data(title, project)
  save(title + '.html', embedPocket(template, project))
  save(title + '.wav', Buffer.from(wav(render(score, settings.bpm, settings.mix))))
  return score
})
for (const name of ['三轨合奏', '补全缺拍', '调优前后', '两轮改稿', '七比三同相', '七比三反相']) {
  const packet = readPocketHTML(readFileSync(join(root, name + '.html'), 'utf8')).data
  for (const report of packet.format === 'qits.sheets.1' ? packet.records : [packet])
    assert.ok(replay(report).length)
}

const directions = {}
const letters = ['Z', 'X', 'Y']
for (const q2 of letters)
  for (const q1 of letters)
    for (const q0 of letters) {
      const axes = [q0, q1, q2]
      directions[q2 + q1 + q0] = pair.map((s) => probabilities(state({ ...s, axes })))
    }
const inputs = [2, 1, 0]
  .map(
    (q) =>
      `<fieldset><legend>Q${q}</legend><div class="segments">${letters
        .map(
          (letter) =>
            `<label><input name="q${q}" type="radio" value="${letter}"${letter === 'Z' ? ' checked' : ''}>${letter}</label>`,
        )
        .join('')}</div></fieldset>`,
  )
  .join('')
const bin = '<td><span><i aria-hidden="true"></i><b></b></span></td>'
const rows = Array.from(
  { length: 8 },
  (_, i) => `<tr>${bin}<th scope="row">${i.toString(2).padStart(3, '0')}</th>${bin}</tr>`,
).join('')
const css = source('gallery.css')
// The file: origin does not grant download privileges across neighbouring
// files. Include only the four public downloads for exact, offline Blob saves.
const downloads = Object.fromEntries(
  ['七比三同相.json', '七比三反相.json', '复测.csv', '复测.json'].map((name) => [
    name,
    readFileSync(join(root, name)).toString('base64'),
  ]),
)
const js = source('controls.js')
  .replace('__PREDICTIONS__', JSON.stringify(directions))
  .replace('__DOWNLOADS__', JSON.stringify(downloads))
assert.ok(!/<\/script/i.test(js) && !/<\/style/i.test(css))
const hash = createHash('sha256').update(js).digest('base64')
const doc = source('layout.html')
  .replace('__PAIR__', () => source('pair.html'))
  .replace('__AXES__', () => inputs)
  .replace('__BINS__', () => rows)
  .replace('__HASH__', () => hash)
  .replace('__CSS__', () => css)
  .replace('__CONTROLS__', () => '<script>' + js + '</script>')
assert.ok(!/__[A-Z]+__/.test(doc))
save('index.html', doc + '\n')
console.log(
  'Wrote ' + root + '/index.html, 6 offline experiments, 2 playable scores and 7 hardware batches.',
)
