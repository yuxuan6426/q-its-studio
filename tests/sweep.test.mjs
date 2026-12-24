import assert from 'node:assert/strict'
import { test } from 'node:test'
import { axisName, beat, blank, ordered, score, validScore } from '../src/composer/score.ts'
import { starter } from '../src/composer/targets.ts'
import { processOverlap } from '../src/composer/wave.ts'
import { makeKnob } from '../src/composer/knobs.ts'
import {
  nearby,
  pauli,
  previewAt,
  principal,
  readAt,
  replaceAngle,
  single,
  solution,
  sweepCsv,
  sweepReport,
  trial,
  validMeter,
  validSweep,
  valueAt,
  witnesses,
} from '../src/composer/sweep.ts'
import { sweepIntent } from '../src/composer/sweepIntent.ts'
import { replay } from '../tools/replay.mjs'
const EPS = 1e-11
const close = (x, y) => assert.ok(Math.abs(x - y) < EPS, JSON.stringify([x, y]))
const params = (s, k = 0, goal = 0.75, m = single(s, 0)) => ({ source: s, index: k, meter: m, goal })
const one = score(1, [beat('RY', 0, 0)])
const bell = score(2, [beat('RY', 0, 0), beat('CX', 0, 1, 1), beat('RZ', 0, 2)])
const standard = params(one)
const settings = { shots: 128, points: 24, seed: 4294967295 }

test('sweep · fixed gates become knobs without a change to the default experiment', () => {
  const s = starter(),
    before = structuredClone(s)
  const k = makeKnob(s)
  close(processOverlap(s, k.source), 1)
  assert.equal(k.index, 1)
  assert.equal(k.source.notes[1].op, 'RY')
  for (const op of ['X', 'Y', 'Z', 'S', 'SDG', 'SX', 'SXDG', 'T', 'TDG', 'CZ']) {
    const short = score(2, [beat(op, 0, 0, 1)], ['Y', 'X'], 1)
    const mapped = makeKnob(short)
    assert.equal(mapped.source.steps, 1)
    close(processOverlap(short, mapped.source), 1)
  }
  assert.deepEqual(before, s)
  const full = score(
    1,
    Array.from({ length: 64 }, (_, i) => beat('H', 0, i)),
  )
  assert.equal(makeKnob(full), null)
  const empty = blank(4, 2)
  const add = makeKnob(empty)
  assert.equal(add.source.steps, 2)
  close(processOverlap(empty, add.source), 1)
  assert.equal(makeKnob(bell, bell.notes[2]).index, 2)
  assert.equal(makeKnob(bell, beat('RZ', 0, 2)), null)
})

test('sweep · both roots, periodic representatives and an unreachable boundary retain the source', () => {
  const before = structuredClone(standard)
  const a = solution(standard)
  assert.equal(a.answers.length, 2)
  close(a.answers[0].deg, 120)
  close(a.answers[1].deg, 240)
  for (const x of a.answers) close(x.value, 0.75)
  close(a.low, 0)
  close(a.high, 1)
  for (const goal of ['max', 'min', 0, 1]) {
    const b = solution({ ...standard, goal })
    assert.equal(b.answers.length, 1)
    close(b.answers[0].value, goal === 'max' || goal === 1 ? 1 : 0)
  }
  for (const start of [-720, -696, -380, -190, -0.003, 50, 179.9, 181, 278, 345, 719.99, 720]) {
    const s = replaceAngle(standard, start)
    for (const x of solution(params(s)).answers) {
      assert.ok(x.deg >= -720 && x.deg <= 720)
      close(x.value, 0.75)
      close(principal(nearby(x.deg + 720, start)), principal(x.deg))
    }
  }
  const p = params(score(2, [beat('H', 1, 0), beat('RY', 0, 1)]), 1, 0.75, {
    kind: 'prob',
    read: '11',
    basis: 'ZZ',
  })
  const u = solution(p)
  assert.equal(u.attainable, false)
  close(u.best, 0.5)
  close(u.answers[0].value, 0.5)
  assert.ok(validScore(previewAt(p, 60)))
  assert.deepEqual(standard, before)
})

test('sweep · changing the basis reveals the effect of a relative phase with independent Y signs', () => {
  const p = params(bell, 2, 0.2)
  const a = solution(p)
  assert.ok(a.flat && !a.attainable)
  close(a.best, 0.5)
  for (const [name, target] of [
    ['XY', 1],
    ['YX', 1],
    ['XX', 0],
    ['YY', 0],
    ['ZZ', 1],
    ['IZ', 0],
  ]) {
    const q = { ...p, meter: pauli(bell, name) }
    close(readAt(q, 90).value, target)
    close(valueAt(solution(q).f, 90), target)
  }
  const witness = witnesses({ source: bell, index: 2 })
  assert.equal(witness.length, 15)
  close(witness[0].radius, 1)
  assert.equal(new Set(witness.map((x) => x.meter.read)).size, 15)
  for (const w of witness) close(w.radius, solution({ ...p, meter: w.meter }).radius)
  const flat = params(score(1, [beat('RZ', 0, 0)]), 0, 0)
  assert.ok(solution(flat).attainable && solution(flat).flat)
  assert.ok(witnesses({ source: flat.source, index: 0 }).every((t) => t.radius === 0))
  const cp = score(2, [beat('H', 0, 0), beat('H', 1, 0), beat('CP', 1, 2, 0)])
  const d = params(cp, 2, 'min', pauli(cp, 'IX'))
  close(solution(d).best, 0)
  close(readAt(d, 90).value, 0.5)
  assert.equal(axisName(previewAt(d, 90)), 'ZX')
  assert.equal(axisName(cp), 'ZZ')
})

test('sweep · adaptive witnesses match every measured Pauli for a six-wire noncommuting score', () => {
  const ops = ['RX', 'RY', 'RZ']
  const notes = Array.from({ length: 6 }, (_, q) => beat('RY', q, 0, -1, 29 + q * 16))
  for (let i = 0; i < 12; i++)
    notes.push(
      beat(i % 2 ? 'CX' : 'CP', i % 6, i * 2 + 1, (i + 1) % 6, 53),
      beat(ops[i % 3], (i + 1) % 6, i * 2 + 2, -1, (i * 113) % 341),
    )
  const s = score(6, notes.reverse(), ['Z', 'Y', 'Z', 'X', 'X', 'Z'])
  const index = ordered(s.notes).findIndex((g) => g.op === 'CP')
  const d = { source: s, index }
  const rows = witnesses(d)
  assert.equal(rows.length, 4095)
  for (let k = 0; k < rows.length; k++) {
    const t = rows[k]
    assert.ok(k === 0 || t.radius <= rows[k - 1].radius + 1e-12)
    if (k < 4 || k % 47 === 0) close(t.radius, solution({ ...d, meter: t.meter, goal: -0.1 }).radius)
  }
  assert.equal(
    ordered(previewAt({ ...d, meter: rows.at(0).meter, goal: 'max' }, -28).notes)[index].deg,
    -28,
  )
})

test('sweep · local trial and CSV retain all counts, Wilson bounds and exact subseeds', () => {
  for (const p of [standard, params(bell, 2, -0.5, pauli(bell, 'YX'))]) {
    const sample = trial(p, settings)
    assert.deepEqual(sample, trial(p, settings))
    assert.equal(new Set(sample.rows.map((row) => row.seed)).size, 24)
    const csv = sweepCsv(p, settings).trim().split('\r\n')
    assert.equal(csv.length, 25)
    for (const [index, row] of sample.rows.entries()) {
      const fields = csv[index + 1].split(',')
      assert.equal(fields[5], 'm_' + p.meter.read)
      assert.deepEqual(fields.slice(13).map(Number), row.counts)
      assert.ok(row.deg === index * 15)
      assert.ok(row.interval[0] <= row.value + EPS && row.value <= row.interval[1] + EPS)
      assert.equal(
        row.counts.reduce((x, y) => x + y, 0),
        128,
      )
    }
    const raw = sweepReport(p, 18.2, settings)
    assert.ok(
      replay(JSON.parse(JSON.stringify(raw)))
        .join('')
        .includes('重放 24'),
    )
    assert.ok(replay(sweepReport(p, -720, null)).length)
    for (const tamper of [
      (q) => (q.selected.deg += 0.33),
      (q) => (q.analysis.answers[0].value += 0.2),
      (q) => q.samples.plan.seed--,
      (q) => (q.samples.rows[3].counts[1] += 1e-12),
      (q) => q.samples.rows[0].positive++,
      (q) => q.samples.rows[1].deg++,
      (q) => (q.analysis.low -= 0.01),
      (q) => (q.analysis.attainable = !q.analysis.attainable),
      (q) => q.samples.rows[0].interval.reverse(),
      (q) => (q.samples.fit.sin += 0.1),
      (q) => (q.spec.meter.basis = 'X'),
      (q) => (q.selected.score.notes[0].deg += 0.1),
      (q) => q.samples.rows.push(q.samples.rows[0]),
      (q) => (q.network = 'hardware'),
    ]) {
      const q = structuredClone(raw)
      tamper(q)
      assert.throws(() => replay(q))
    }
  }
})
test('sweep · strict validation rejects unsupported programs, empty masks and bad numeric fields', () => {
  const bad = { ...standard, source: score(1, [beat('CX', 0, 0)]) }
  for (const s of [
    bad,
    { ...standard, source: blank(1) },
    { ...standard, index: '0' },
    { ...standard, goal: 1.01 },
    { ...standard, goal: -0.01 },
    { ...standard, extras: 1 },
  ]) {
    assert.equal(validSweep(s), false)
    assert.throws(() => solution(s))
    assert.throws(() => trial(s, settings))
  }
  for (const m of [
    null,
    { kind: 'pauli', read: 'I', basis: 'Z' },
    { kind: 'pauli', read: 'Z', basis: 'X' },
    { kind: 'prob', read: '*', basis: 'X' },
    { kind: 'prob', read: '０', basis: 'Z' },
  ]) {
    assert.equal(validMeter(one, m), false)
  }
  for (const v of [NaN, Infinity, -Infinity]) {
    for (const fn of [
      () => principal(v),
      () => nearby(v, 0),
      () => valueAt(solution(standard).f, v),
      () => nearby(0, v),
    ])
      assert.throws(fn)
  }
  for (const p of [{ points: 100 }, { shots: 999 }, { seed: 4294967296 }, { seed: 1.5 }, { seed: '0' }])
    assert.throws(() => trial(standard, { ...settings, ...p }))
})
test('sweep · typed assistant requests and follow-ups use explicit gates, masks and signed Pauli goals', () => {
  for (const [prompt, index, word, goal, basis] of [
    ['只改 RY，让 Q0 读到 1 的概率达到 75%', 0, '*1', 0.75, 'ZZ'],
    ['只调第 1 拍 Q0 的 RY，让 Q1 测到 0 的概率到 0.8', 0, '0*', 0.8, 'ZZ'],
    ['调节 RY，P(11) 最大', 0, '11', 'max', 'ZZ'],
    ['扫一下第 3 拍的 RZ，看看 XX 关联', 2, 'XX', 'max', 'XX'],
    ['请扫描 RZ，XY 期望值最小', 2, 'XY', 'min', 'XY'],
    ['调整 RZ 把 XI 期望调到 −0.3', 2, 'XI', -0.3, 'XZ'],
    ['请帮我调 RY 使 Q0 测 X 读到 1 的几率最大', 0, '*1', 'max', 'ZX'],
    ['只改 RZ，按 YX 基读到 01 的概率调到 0.65', 2, '01', 0.65, 'YX'],
  ]) {
    const intent = sweepIntent(bell, prompt)
    assert.ok(intent?.open, prompt)
    const q = intent.open
    assert.deepEqual([q.index, q.meter.read, q.goal, q.meter.basis], [index, word, goal, basis])
    const { question, ...spec } = q
    assert.equal(question, prompt)
    assert.ok(validSweep(spec))
  }
  for (const prompt of [
    '重写为 GHZ 态',
    '只改 RY 的角度为 36 度',
    '帮我检查一下 X 期望值',
    '扫一眼有没有问题',
    '请问 YY 关联？',
  ])
    assert.equal(sweepIntent(bell, prompt), null)
  for (const prompt of [
    '扫描 RZ 让 XXX 关联最高',
    '扫描 RZ，XX 期望是 1.2',
    '只调 RZ，P(11) 为 30% 且 P(01) 最大',
    '扫描 RY，Q2 测到 1 的概率最大',
    '只改第 8 拍 RY，P(00) 为 0.3',
    '扫一下 RX',
  ])
    assert.ok(sweepIntent(bell, prompt)?.issue, prompt)
  const same = score(2, [beat('RY', 0, 0), beat('RY', 1, 0)])
  assert.ok(sweepIntent(same, '扫描 RY')?.issue)
  assert.equal(sweepIntent(same, '扫描第 1 拍 Q1 的 RY').open.index, 1)
})
