import test from 'node:test'
import assert from 'node:assert/strict'
import { projectFile, readProject, settingsFrom } from '../src/composer/project.ts'
import { starter } from '../src/composer/targets.ts'
import { shapeOf } from '../src/composer/distribution.ts'
import { render, wav } from '../src/composer/music.ts'
import { replay } from '../tools/replay.mjs'

test('a portable score preserves its audible arrangement and creative goal without other browser state', () => {
  const score = starter(),
    objective = shapeOf(score),
    bpm = 146,
    mix = 'keys'
  const settings = settingsFrom({
    bpm,
    objective,
    mix,
    muted: true,
    history: ['private'],
    pending: {},
    rows: [],
  })
  assert.deepEqual(settings, { bpm, mix, objective })
  const payload = JSON.parse(JSON.stringify(projectFile(score, settings)))
  assert.deepEqual(payload, { format: 'qits.edit.2', score, settings })
  const restored = readProject(payload)
  assert.deepEqual(restored, { score, settings })
  assert.deepEqual(
    wav(render(restored.score, restored.settings.bpm, restored.settings.mix)),
    wav(render(score, bpm, mix)),
  )
  assert.match(replay(payload)[0], /146 BPM/)
})
test('legacy sheets have no playback overrides and invalid additions cannot enter projects', () => {
  const score = starter(),
    legacy = { format: 'qits.edit.1', score }
  assert.deepEqual(readProject(legacy), { score })
  assert.deepEqual(settingsFrom({ bpm: 104 }), { bpm: 104, mix: 'blend', objective: null })
  const valid = projectFile(score, { bpm: 83, mix: 'wave', objective: null })
  for (const row of [
    { ...valid, format: 'qits.edit.1' },
    { ...valid, owner: 'x' },
    { ...valid, settings: null },
    ...[
      { bpm: 1000 },
      { bpm: '104' },
      { bpm: null },
      { mix: 'constructor' },
      { mix: 'invalid' },
      { muted: true },
      { objective: { n: 2, weights: [0, 0, 0, 0], phases: [0, 0, 0, 0] } },
    ].map((p) => ({ ...valid, settings: { ...valid.settings, ...p } })),
  ]) {
    assert.throws(() => readProject(row))
    assert.throws(() => replay(row))
  }
})
