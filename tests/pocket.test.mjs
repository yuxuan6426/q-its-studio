import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { beat, score } from '../src/composer/score.ts'
import { starter } from '../src/composer/targets.ts'
import { probabilities, state } from '../src/composer/wave.ts'
import { projectFile } from '../src/composer/project.ts'
import { parseRun } from '../src/composer/records.ts'
import { rounds, exampleDeck } from '../src/composer/gapExamples.ts'
import { simulate } from '../src/lab/runs.ts'
import { pairSheet, scoreSheet } from '../src/lab/notebook.ts'
import { bell, gate, design } from '../src/lab/engine.ts'
import {
  marker,
  startTag,
  embedPocket,
  openPocket,
  collectSheets,
  readPocketHTML,
  hasTiltedReadout,
  preparationView,
} from '../src/pocket/file.ts'
import examples from '../src/content/premieres.json' with { type: 'json' }

const template = readFileSync('dist/pocket.txt', 'utf8')
const privacy = 'QITS_NOTE_MUST_REMAIN_LOCAL'
const wrap = (axes) =>
  pairSheet({
    t: simulate(bell(21, axes), 512, [4, 7], 31),
    forecast: null,
    note: privacy,
    imported: false,
  })
const roundTrip = (x) => readPocketHTML(embedPocket(template, x))
const current = projectFile(starter(), { bpm: 103, mix: 'blend', objective: null })

test('offline HTML · single viewer with matching CSP, hashed code separate from the JSON slot', () => {
  const script = template.split('</script>')
  assert.equal(script.length, 3)
  assert.ok(script[1].startsWith('\n<script>'))
  const code = script[1].slice('\n<script>'.length)
  const digest = createHash('sha256').update(code).digest('base64')
  assert.ok(template.includes("default-src 'none'; script-src 'sha256-" + digest + "'"))
  assert.equal(template.split(marker).length, 2)
  assert.ok(template.includes(startTag + marker + '</script>'))
  for (const tag of ['<script src', '<link ', '<iframe', '<img '])
    assert.equal(template.includes(tag), false)
  assert.ok(template.includes('Apache License'))
  assert.deepEqual(roundTrip(current).data, current)
})
test('offline HTML · every sample and puzzle carries only a reproducible, anonymous payload', () => {
  assert.ok(examples.entries.length >= 29)
  for (const { report } of examples.entries) {
    const r = parseRun(report)
    const page = embedPocket(
      template,
      collectSheets(scoreSheet({ r, note: privacy, imported: false }, privacy)),
    )
    for (const token of [privacy, r.id, r.at]) assert.ok(!page.includes(token))
    const p = readPocketHTML(page)
    assert.deepEqual(p.data.records, [report])
    assert.deepEqual(p.items[0].record.logical, report.logical)
  }
  for (const i of rounds.keys()) {
    const { card, solutions } = exampleDeck(i)
    const p = roundTrip(card)
    assert.deepEqual(Object.keys(p.data).sort(), ['base', 'format', 'slots', 'target'])
    assert.deepEqual(p.deck.solutions, solutions)
  }
})
test('offline HTML · separate configured readouts from the two prepared states', () => {
  const original = wrap([0, 0]),
    tilted = wrap([42, -60])
  const records = collectSheets(original, tilted)
  const p = roundTrip(records)
  assert.ok(hasTiltedReadout(p))
  const prep = preparationView(p)
  assert.deepEqual(prep.items[0].score, prep.items[1].score)
  assert.equal(hasTiltedReadout(prep), false)
  assert.ok(prep.items.every((x) => !x.record))
  assert.deepEqual(p.data, records)
  assert.notDeepEqual(p.items[0].score, p.items[1].score)
  for (const axes of [
    [0, 0],
    [90, 90],
    ['Y', 0],
    [31, -63],
    [-12, 'Y'],
    [180, -180],
  ]) {
    const d = design([gate('X2P', 1), gate('CZ'), gate('RZ', 1, 60)], axes)
    const record = pairSheet({
      t: simulate(d, 512, [0, 0], 77),
      forecast: null,
      note: privacy,
      imported: false,
    })
    const obj = roundTrip(collectSheets(tilted, record))
    const replay = probabilities(state(obj.items[1].score))
    for (const [i, x] of record.ideal.entries()) assert.ok(Math.abs(replay[i] - x) < 1e-11)
    assert.deepEqual(preparationView(obj).items[1].score.axes, ['Z', 'Z'])
  }
})
test('offline HTML · reject extra fields, open controls, conflicting records and duplicate data blocks', () => {
  const record = wrap(['Y', 31]),
    set = collectSheets(record)
  const one = examples.entries.find((x) => x.report.entry.score.n !== 2)
  assert.ok(one)
  const broken = structuredClone(set)
  broken.records[0].entry.counts[0]++
  for (const data of [
    broken,
    { ...current, title: privacy },
    projectFile(score(2, [beat('CX', 0, 0)])),
    { ...set, records: [] },
    { ...set, records: [...set.records, one.report] },
    { ...set, records: Array(3).fill(set.records[0]) },
  ]) {
    assert.throws(() => openPocket(data))
  }
  assert.throws(() => embedPocket(template + marker, current))
  assert.throws(() => embedPocket(template.replace(startTag, ''), current))
  const html = embedPocket(template, set)
  assert.throws(() => readPocketHTML(html + html))
  assert.throws(() => readPocketHTML(startTag + ' '.repeat(300001) + '</script>'))
})
test('offline HTML · CLI reads only the data, reports corrupt counts and does not execute page scripts', () => {
  const dir = 'test-results/pocket-tests'
  mkdirSync(dir, { recursive: true })
  const sentinel = dir + '/unexpected-' + process.pid
  const tag = '<script>require("node:fs").writeFileSync("' + sentinel + '","")</script>'
  const spec = collectSheets(wrap([11, 84]), wrap([90, 90]))
  const run = () => {
    const file = dir + '/record.html'
    writeFileSync(file, template.replace(marker, JSON.stringify(spec)) + tag)
    const result = spawnSync(process.execPath, ['tools/check-report.mjs', file], { encoding: 'utf8' })
    assert.equal(existsSync(sentinel), false)
    return result
  }
  const ok = run()
  assert.equal(ok.status, 0)
  assert.match(ok.stdout, /未运行或认证网页脚本/)
  spec.records[0].computed.correlation += 0.1
  assert.equal(run().status, 1)
})
