// Rebuild a compact, non-identifying audit from local results. This CLI never
// uses a hosted service. It consumes the browser results from this build.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { inventory } from './archive.mjs'
import { assess, transferItems, guidance, revisionNote } from '../src/domain/lesson.ts'
import { available } from '../src/domain/coach.ts'
import { answersOf } from '../src/domain/session.ts'
import { buildReport, independentCheck } from '../src/domain/report.ts'
import { datasetHash, version } from '../src/domain/physics.ts'
import { combinations, simulate, gold } from '../tests/factory.mjs'

const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const run = (cmd, args) =>
  execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4 }).trim()
const lesson = json('test-results/browser.json'),
  studio = json('test-results/studio-browser.json'),
  build = json('dist/build.json')
for (const suite of [lesson, studio]) {
  assert.equal(suite.content, build.content, 'rerun the browser tests on this release')
  for (const key of ['violations', 'errors', 'externalRequests']) assert.deepEqual(suite[key], [])
  assert.ok(suite.isolated)
  for (const key of ['browser', 'playwright', 'revision', 'axe']) assert.equal(suite[key], lesson[key])
}
assert.ok(lesson.flows.length >= 6)
for (const name of [
  'listen-save',
  'draw-and-restore',
  'choose-and-count',
  'guided-pairs',
  'phase-examples',
  'six-wire',
  'continue-and-tune',
  'recovery-offline',
  'decision-lab',
  'assistant-studio',
  'mission-restore',
  'fill-home',
  'before-load',
  'sweep-lab',
  'sweep-assistant',
  'ry-replication',
  'multi-branches',
  'duet-studio',
  'truth-lab',
  'input-route',
  'omit-editor',
  'actual-time',
  'trial-small',
  'offline-status',
  'slow-tune',
  'pocket-files',
])
  assert.ok(studio.flows.includes(name), 'missing flow ' + name)
const browser = {
  ...lesson,
  flows: [...lesson.flows, ...studio.flows],
  states: [...lesson.states, ...studio.states],
}
assert.equal(new Set(browser.states.map((s) => s.tag)).size, browser.states.length)
const testFiles = readdirSync('tests')
  .filter((file) => file.endsWith('.test.mjs'))
  .map((file) => 'tests/' + file)
const tap = run(process.execPath, ['--test', '--test-reporter=tap', ...testFiles])
const tests = [...tap.matchAll(/^ok \d+ - (.*)$/gm)].map((m) => m[1].trim())
const passed = Number(tap.match(/^# pass (\d+)/m)?.[1])
assert.ok(passed > 0 && tests.length === passed && /^# fail 0/m.test(tap))
const physics = JSON.parse(run('python', ['tools/reference.py']))
assert.equal(physics.archive, datasetHash)
const trials = [
  ['conservative', 'quick', {}, [true, true, true]],
  [
    'correction',
    'full',
    {
      observe: { claim: 'same' },
      reason: { why: 'entangled' },
      transfer: { ...gold.transfer, mix: 'all' },
    },
    [true, true, false],
  ],
  [
    'frequency',
    'full',
    {
      observe: { claim: 'different' },
      reason: { why: 'difference' },
      swap: { flipped: '1', cause: 'broken' },
      transfer: { ...gold.transfer, example: 'both' },
    },
    [true, false, true],
  ],
  [
    'no-evidence',
    'quick',
    {
      reason: { why: 'volume' },
      verify: { angle: '90', revision: 'certain' },
      swap: { flipped: '1', cause: 'swap' },
      transfer: { limit: 'size', example: 'same', test: 'more', psi: 'none', mix: 'none' },
    },
    [false, false, false],
  ],
].map(([name, mode, input, expected]) => {
  const a = simulate(mode, input),
    answers = answersOf(a)
  const actual = assess(answers).map((x) => x.supported)
  assert.deepEqual(actual, expected)
  const exported = buildReport(a)
  assert.ok(independentCheck(JSON.parse(JSON.stringify(exported))))
  return {
    name,
    mode,
    answers,
    expected,
    actual,
    localPrompt: guidance[answers.reason.why],
    revision: revisionNote(answers),
  }
})
const all = combinations(transferItems)
const expected = [0, 0, 0, 0],
  actual = [0, 0, 0, 0]
for (const x of all) {
  const answer = assess({ transfer: x }).map((k) => k.supported)
  const key = [
    x.limit === 'no',
    x.example === 'anti',
    x.test === 'XX' && x.psi === 'all' && x.mix === 'half',
  ]
  assert.deepEqual(answer, key)
  expected[key.filter(Boolean).length]++
  actual[answer.filter(Boolean).length]++
}
const inputs = ['full', 'quick'].map((mode) => {
  const file = 'test-results/' + mode + '-sample.json'
  const data = json(file)
  assert.ok(independentCheck(data))
  const summary = data.assessment.map((x) => x.supported)
  assert.deepEqual(summary, Array(3).fill(mode === 'full'))
  return {
    mode,
    steps: data.attempt.entries.length,
    dimensions: summary,
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  }
})
const report = {
  scope:
    'Synthetic inputs, automated checks and archived device and simulator counts. Verification does not submit jobs or involve people.',
  version: build.version,
  content: build.content,
  dataset: version,
  archive: inventory().totals,
  runtime: {
    node: process.version,
    python: run('python', ['--version']),
    playwright: browser.playwright,
    chromium: browser.browser,
    revision: browser.revision,
    axe: browser.axe,
  },
  physics,
  trials,
  challenges: {
    combinations: all.length,
    grouping: 'number of criteria met, from 0 to 3',
    expected,
    actual,
  },
  promptFamilies: Object.keys(guidance).map((key) => ({ key, allowed: available(key).length })),
  tests: { passed, checks: tests },
  browser: {
    suites: { lesson: lesson.flows.length, studio: studio.flows.length },
    flows: browser.flows,
    viewCount: browser.states.length,
    scans: browser.states.filter((s) => s.axe).length,
    checks: browser.states.map(({ tag, width, height, axe }) => ({
      tag,
      width,
      height,
      rulesPassing: axe ?? null,
    })),
    flagsForManualReview: [...new Set(browser.states.flatMap((s) => s.manual ?? []))].sort(),
    violations: browser.violations,
    errors: browser.errors,
    externalRequests: browser.externalRequests,
    exports: inputs,
  },
  limitations: [
    'No learning efficacy estimates',
    'No unobserved physical measurement inferred',
    'Automated accessibility checks have limited coverage',
    'Only the pinned Chromium runtime was exercised',
  ],
}
writeFileSync('test-results/results.json', JSON.stringify(report, null, 2) + '\n')
console.log(
  'Recomputed ' +
    passed +
    ' checks, ' +
    all.length +
    ' answer tuples, ' +
    browser.states.length +
    ' UI states',
)
