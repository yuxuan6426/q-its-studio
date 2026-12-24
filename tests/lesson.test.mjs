import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assess,
  claims,
  diagnosticNote,
  forecastNotes,
  guidance,
  hardwareNotes,
  paths,
  probeNotes,
  questions,
  reasonOptions,
  revisionNote,
  transferItems,
} from '../src/domain/lesson.ts'
import {
  allowed,
  answersOf,
  changed,
  complete,
  current,
  fresh,
  historyLimit,
  initial,
  isAttempt,
  isLedger,
  ready,
  reduce,
  submit,
} from '../src/domain/session.ts'
import { buildReport, independentCheck, markdown, reading } from '../src/domain/report.ts'
import { combinations, fill, gold, simulate } from './factory.mjs'

test('all 9 initial reasons create distinct prompts, preserving claims and corrections', () => {
  const lines = new Set()
  for (const [claim] of claims) {
    for (const [why] of reasonOptions[claim]) {
      const a = simulate('quick', { observe: { claim }, reason: { why } })
      const known = answersOf(a)
      assert.equal(known.observe.claim, claim)
      assert.equal(known.reason.why, why)
      assert.equal(known.verify.revision, 'distinct')
      assert.ok(isAttempt(a))
      assert.ok(revisionNote(known).includes(claim === 'open' ? '保留' : '修订'))
      lines.add(guidance[known.reason.why])
      assert.equal(reading(a)[1].details[0], '本地追问 · ' + guidance[why])
    }
  }
  assert.equal(lines.size, 9)
})
test('four probes, all 64 X-basis predictions and all nine revision pairs', () => {
  const probe = simulate('full', {}, 'probe')
  assert.equal(combinations(questions('probe', answersOf(probe), 'full')).length, 4)
  for (const input of combinations(questions('probe', answersOf(probe), 'full'))) {
    const r = fill(probe, input)
    assert.ok(reading(r).at(-1).details[0] === probeNotes[input.next])
  }
  const f = fill(probe, gold.probe)
  const rows = combinations(questions('forecast', answersOf(f), 'full'))
  assert.equal(rows.length, 64)
  for (const input of rows) {
    const r = fill(f, input)
    const checks = forecastNotes(answersOf(r))
    assert.deepEqual(
      checks.map((x) => x.supported),
      [input.A === 'none', input.B === 'all', input.C === 'half'],
    )
    assert.ok(isAttempt(r))
  }
  const v = fill(f, gold.forecast)
  const revisions = combinations(questions('verify', answersOf(v), 'full'))
  assert.equal(revisions.length, 9)
  for (const data of revisions) {
    const r = fill(v, { ...data, angle: '90' })
    assert.ok(isAttempt(r))
    const note = revisionNote(answersOf(r))
    assert.ok(note.length > 0)
    if (data.revision === 'distinct' && data.evidence === 'amount') assert.match(note, /实验规模一致/)
    if (data.revision === 'distinct' && data.evidence === 'newdata') assert.match(note, /没有 X 基实测/)
  }
})
test('all four causal judgments and 20 follow-up plans have deterministic feedback', () => {
  const a = simulate('full', {}, 'swap')
  const rows = combinations(questions('swap', answersOf(a), 'full'))
  assert.equal(rows.length, 4)
  for (const d of rows) {
    const after = fill(a, { flipped: '1', ...d })
    assert.ok(reading(after).at(-1).details[0].endsWith(hardwareNotes[d.cause]))
  }
  const plan = fill(a, gold.swap)
  const designs = combinations(questions('diagnose', answersOf(plan), 'full'))
  assert.equal(designs.length, 20)
  let both = 0
  for (const d of designs) {
    const known = answersOf(fill(plan, d))
    const note = diagnosticNote(known)
    const informative = ['XX_right', 'ZX_right'].includes(d.design)
    if (!informative) assert.ok(note.includes('都是 50%'))
    else if (d.expect === 'one-half') {
      assert.ok(note.includes('一致'))
      both++
    } else assert.match(note, /再对照/)
  }
  assert.equal(both, 2)
})
test('432 synthetic challenge combinations scored against independent three-axis rubric', () => {
  const rows = combinations(transferItems)
  const pre = simulate('quick', {}, 'transfer')
  assert.equal(rows.length, 432)
  const tally = [0, 0, 0, 0]
  const per = [0, 0, 0]
  for (const v of rows) {
    const final = fill(pre, v)
    const evaluated = assess(answersOf(final))
    assert.equal(complete(final), true)
    const expected = [
      v.limit === 'no',
      v.example === 'anti',
      [v.test, v.psi, v.mix].join('/') === 'XX/all/half',
    ]
    assert.deepEqual(
      evaluated.map((x) => x.supported),
      expected,
    )
    expected.forEach((x, i) => {
      if (x) per[i]++
    })
    tally[expected.filter(Boolean).length]++
  }
  assert.deepEqual(per, [144, 144, 9])
  assert.deepEqual(tally, [188, 192, 51, 1])
})
test('quick and full routes can resume independently, with locked history', () => {
  let s = initial()
  assert.ok(isLedger(s))
  let q = reduce(s, { type: 'choose', mode: 'quick', step: 'observe', key: 'claim', value: 'different' })
  let both = reduce(q, { type: 'switch', mode: 'full' })
  assert.deepEqual(both.tracks.quick.draft, { claim: 'different' })
  assert.deepEqual(both.tracks.full.draft, {})
  assert.equal(reduce(both, { type: 'commit', mode: 'quick', step: 'observe' }), both)
  both = reduce(both, { type: 'switch', mode: 'quick' })
  const first = reduce(both, { type: 'commit', mode: 'quick', step: 'observe' })
  assert.equal(current(first.tracks.quick), 'reason')
  assert.equal(reduce(first, { type: 'commit', mode: 'quick', step: 'observe' }), first)
  assert.equal(
    reduce(first, { type: 'choose', mode: 'quick', step: 'observe', key: 'claim', value: 'same' }),
    first,
  )
  assert.equal(changed(first.tracks.quick, 'why', 'match'), first.tracks.quick)
  assert.deepEqual(first.tracks.quick.entries[0].data, { claim: 'different' })
  for (const m of ['quick', 'full']) {
    const pre = simulate(m, {}, 'transfer')
    const ledger = { ...initial(), active: m, tracks: { ...initial().tracks, [m]: pre } }
    assert.equal(reduce(ledger, { type: 'switch', mode: m === 'quick' ? 'full' : 'quick' }), ledger)
    assert.ok(paths[m].filter((s) => s !== 'transfer').every((s) => !allowed(pre, s)))
    assert.equal(allowed(pre, 'transfer'), true)
    assert.deepEqual(assess(answersOf(pre)), [])
    assert.ok(!markdown(pre).includes('迁移解析'))
    const done = fill(pre, gold.transfer)
    assert.equal(submit(done, 'transfer'), done)
    assert.equal(changed(done, 'limit', 'yes'), done)
  }
})
test('empty, incomplete, and out-of-order actions never count as submissions', () => {
  for (const mode of ['quick', 'full']) {
    let a = fresh(mode)
    for (const step of paths[mode].slice(0, -1)) {
      assert.equal(current(a), step)
      if (step !== 'debrief') assert.equal(submit(a, step), a)
      const before = JSON.stringify(a)
      const next = fill(a, gold[step])
      assert.equal(JSON.stringify(a), before)
      assert.equal(submit(next, step), next)
      assert.equal(isAttempt(next), true)
      assert.equal(next.entries.length, a.entries.length + 1)
      a = next
    }
  }
})
test('changing an angle or label must have actually visited the required control', () => {
  const v = simulate('quick', {}, 'verify')
  const q = changed(v, 'revision', 'distinct')
  assert.equal(ready(changed(q, 'angle', '89')), false)
  assert.equal(ready(changed(changed(q, 'angle', '90'), 'angle', '0')), true)
  for (const value of ['-1', '91', 'NaN', '0.0', '090']) assert.equal(changed(q, 'angle', value), q)
  const swap = simulate('quick', {}, 'swap')
  const r = changed(swap, 'cause', 'limited')
  assert.equal(ready(changed(r, 'flipped', '0')), false)
  assert.equal(ready(changed(changed(r, 'flipped', '1'), 'flipped', '0')), true)
})
test('versions, extra fields, mismatched reasons, early disclosure and arbitrary content fail validation', () => {
  const a = simulate()
  const s = initial()
  s.tracks.full = a
  assert.ok(isLedger(s))
  for (const mutate of [
    (x) => {
      x.schema = 0
    },
    (x) => {
      x.dataset = 'other'
    },
    (x) => {
      x.tracks.full.mode = 'quick'
    },
    (x) => {
      x.tracks.full.entries[1].data.why = 'match'
    },
    (x) => {
      x.tracks.full.entries[0].data.notes = 'arbitrary'
    },
    (x) => {
      x.tracks.full.entries.reverse()
    },
    (x) => {
      x.tracks.quick.draft = { claim: ['open'] }
    },
    (x) => {
      x.tracks.quick.draft = { sawX: '1' }
    },
    (x) => {
      x.tracks.full.entries.push({ step: 'summary', data: {} })
    },
    (x) => {
      x.tracks.full.entries[4].data.sawX = '0'
    },
    (x) => {
      x.tracks.full.entries[5].data.didFlip = '0'
    },
    (x) => {
      x.past = [fresh('quick')]
    },
    (x) => {
      x.past = new Array(13).fill(a)
    },
    (x) => {
      x.extra = 'x'
    },
  ]) {
    const bad = structuredClone(s)
    mutate(bad)
    assert.equal(isLedger(bad), false)
  }
  for (const k of ['__proto__', 'toString', 'constructor', 'claim2'])
    assert.equal(changed(a, k, 'same'), a)
  for (const bad of [null, false, [], undefined, {}, 123]) assert.equal(isAttempt(bad), false)
})
test('restart archives up to 12 previous attempts, never touches the other path', () => {
  let s = initial()
  const alt = s.tracks.full
  for (let i = 0; i < historyLimit + 2; i++) {
    const next = reduce(s, {
      type: 'choose',
      mode: 'quick',
      step: 'observe',
      key: 'claim',
      value: i === 0 ? 'same' : 'open',
    })
    s = reduce(next, { type: 'restart', mode: 'quick' })
    assert.equal(s.tracks.full, alt)
    assert.ok(isLedger(s))
  }
  assert.equal(s.past.length, 12)
  assert.equal(s.past.at(-1).draft.claim, 'open')
})
test('both exports allow independent replay, including negative cases and changed records', () => {
  for (const mode of ['quick', 'full']) {
    for (const until of paths[mode]) {
      const a = simulate(mode, {}, until)
      const report = JSON.parse(JSON.stringify(buildReport(a)))
      assert.ok(independentCheck(report))
      assert.ok(!Object.keys(report).some((k) => /name|contact|student|email|token/i.test(k)))
      if (until === 'summary') {
        assert.equal(report.observations.runs.length, 10)
        assert.equal(report.hardware.same, 54)
        assert.match(markdown(a), /42.19%/)
        assert.match(markdown(a), /迁移解析/)
        report.observations.runs[0].counts[0] += 1
        assert.equal(independentCheck(report), false)
      } else assert.equal(report.assessment.length, 0)
    }
  }
  const missed = simulate('full', {
    transfer: { limit: 'size', example: 'both', test: 'more', psi: 'all', mix: 'all' },
  })
  const report = buildReport(missed)
  assert.equal(report.assessment.filter((x) => x.supported).length, 0)
  assert.ok(independentCheck(report))
  assert.ok(!independentCheck({ ...report, assessment: [] }))
  assert.throws(() => buildReport({}))
})
