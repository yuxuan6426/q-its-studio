import assert from 'node:assert/strict'
import test from 'node:test'
import { questionFor } from '../server/copilot.mjs'
import { plan, simpleLimits } from '../src/composer/copilot.ts'
import { estimate, observe, product, projection } from '../src/composer/observe.ts'
import { beat, blank, score } from '../src/composer/score.ts'
import { standard } from '../src/composer/targets.ts'
import { probabilities, state } from '../src/composer/wave.ts'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-11, `${a} differs from ${b}`)
const ghz = (n) =>
  score(n, [beat('H', 0, 0), ...Array.from({ length: n - 1 }, (_, q) => beat('CX', q, q + 1, q + 1))])
const ask = (s, q) => ({ mode: 'draft', request: q, score: s, limits: standard, history: [] })
const answer = (reply) => ({
  type: 'answer',
  target: null,
  reply,
  sheet: '',
  limits: simpleLimits(standard),
})
const words = (n, alphabet) =>
  n ? words(n - 1, alphabet).flatMap((t) => [...alphabet].map((x) => t + x)) : ['']

test('all Pauli products on GHZ agree with X/Y parity and Z selection rules', () => {
  for (let n = 1; n <= 6; n++) {
    const s = ghz(n)
    for (const pattern of words(n, 'IXYZ')) {
      const y = pattern.split('Y').length - 1,
        z = pattern.split('Z').length - 1
      const diagonal = !/[XY]/.test(pattern),
        offDiagonal = !/[IZ]/.test(pattern)
      const expected = diagonal ? Number(z % 2 === 0) : offDiagonal ? Math.cos((y * Math.PI) / 2) : 0
      const p = product(s, pattern)
      close(p.value, expected)
      close(
        p.p.reduce((a, v) => a + v, 0),
        1,
      )
    }
  }
})

test('the rightmost factor acts on Q0, also for nonpalindromic products and Y signs', () => {
  const s = score(
    4,
    [beat('H', 0, 0), beat('H', 1, 0), beat('S', 1, 1), beat('X', 3, 0)],
    ['Z', 'Z', 'X', 'Y'],
  )
  for (const [text, answer] of [
    ['IIIX', 1],
    ['IIYI', 1],
    ['ZIYX', -1],
    ['XIII', 0],
    ['IYII', 0],
    ['XYYZ', 0],
  ]) {
    close(product(s, text).value, answer)
  }
  close(observe(s, 'Q0 和 Q3 的 XZ 关联是多少？').value, -1)
  close(observe(s, 'Q3 和 Q0 的 ZX 关联是多少？').value, -1)
  close(observe(s, 'Q3 测 Z、Q0 测 X 的关联是多少？').value, -1)
  close(observe(s, '求一下 ZIYX').value, -1)
  assert.equal(observe(s, '⟨ZIYX⟩ 等于多少？').title, '⟨ZIYX⟩')
  assert.deepEqual(product(s, 'ZIIX').axes, ['X', 'Z', 'X', 'Z'])
  assert.throws(() => product(s, 'ZIX'))
  assert.throws(() => product(s, 'ZACX'))
  assert.throws(() => projection(s, ['X'], '不完整'))
  assert.throws(() => projection(s, s.axes, '权重错误', () => 2))
})

test('five-wire readouts distinguish the preparation from a hypothetical measurement', () => {
  const s = { ...ghz(5), axes: ['Y', 'X', 'X', 'X', 'X'] }
  const original = structuredClone(s)
  const tests = [
    ['现在理想情况下，00000 的概率是多少？', 1 / 32],
    ['Q4 读到 1 的概率是多少？', 0.5],
    ['当前作品 Q0 和 Q4 的 ZZ 关联是多少？', 1],
    ['全测 Z 读到 11111 的概率是多少？', 0.5],
    ['全测 X 出现奇数个 1 的概率是多少？', 0],
    ['含偶数个 1 的概率是多少？', 0.5],
    ['Q0 和 Q4 不同的概率是多少？', 0.5],
  ]
  for (const [text, expected] of tests) close(observe(s, text).value, expected)
  const x = observe(s, '现在全测 X 会得到什么？')
  assert.equal(x.kind, 'distribution')
  assert.equal(x.value, null)
  assert.match(x.summary, /16 项，每项 6.25%/)
  assert.deepEqual(x.p, probabilities(state({ ...s, axes: Array(5).fill('X') })))
  assert.deepEqual(s, original)
})

test('marginal events and mean signs use the actual integer counts', () => {
  const s = ghz(2),
    counts = [42, 4, 2, 52]
  const p = observe(s, 'Q0 读到 1 的概率是多少？')
  assert.deepEqual(estimate(p, counts), { value: 0.56, text: '56%', positive: 56, tally: 56, total: 100 })
  const z = observe(s, 'ZZ 关联是多少？')
  assert.deepEqual(estimate(z, counts), {
    value: 0.88,
    text: '+0.88',
    positive: 94,
    tally: 88,
    total: 100,
  })
  assert.equal(estimate(observe(s, '两个读数相同的概率是多少？'), counts).positive, 94)
  assert.equal(estimate(observe(s, '分布如何？'), counts), null)
  assert.throws(() => estimate(p, [-1, 10, 10, 15]))
  assert.throws(() => estimate(p, [0, 0, 0, 0]))
  assert.throws(() => estimate(p, [1, 2]))
})

test('ideal proof cards refuse counterfactual edits, noisy observations, conditions and ambiguity', () => {
  const s = ghz(3)
  const no = [
    '去掉最后的 CX，读到 111 的概率是多少？',
    '若把第一个 H 替换为 X，得到 111 的概率是多少？',
    '考虑退相干后，000 的概率是多少？',
    '加入 10% 读出翻转后，000 的概率是多少？',
    '读数不是 000 的概率是多少？',
    '我想让 111 的概率达到 80%，需要改哪些门？',
    '条件是 Q0 为 1，Q1 读到 1 的概率是多少？',
    '第 1 拍 000 的概率是多少？',
    '上次真机的 000 概率是多少？',
    'XX 关联是多少？',
    'Q0 和 Q0 的 ZZ 期望值是多少？',
    'Q8 读到 0 的概率是多少？',
    '000 和 111 的概率是多少？',
    '000 的概率是否超过 20%？',
    'Q0 读到 0 的振幅是多少？',
    '请改成全 X',
    '测量完我能用同一份样本再换个基吗？',
    'Q0 和 Q1 相关系数是多少？',
    '制备 W 态后，111 的概率是多少？',
    '全测 X 含奇数个 0 的概率是多少？',
  ]
  for (const text of no) assert.equal(observe(s, text), null, text)
  assert.equal(observe(score(2, [beat('CX', 0, 0)]), 'XX 期望是多少？'), null)
})

test('an explainer can select a verified next experiment but cannot change the numeric answer or the circuit', () => {
  const q = ask(ghz(3), 'XXX 的期望值是多少？')
  const info = questionFor(q).idealObservation
  assert.equal(info.summary, '+1')
  const subset = questionFor(ask(ghz(3), 'Q0 与 Q2 测 X，同值率是多少？'))
  assert.equal(subset.requestedReadout, 'XZX')
  assert.equal(subset.idealObservation.basis, subset.requestedReadout)
  assert.equal(questionFor(ask(ghz(3), '不改门序，Q2 改测 Y，其余测 Z。')).requestedReadout, 'YZZ')
  const accepted = plan(q, answer(info.experiments[2]))
  assert.equal(accepted.source, 'model')
  assert.equal(accepted.reply, info.experiments[2])
  for (const bad of [
    '这个方向给出负值，应该优先检查位序。',
    '正负两组等概率。',
    '这条线路几乎每次都能读到一，另外那个结果很罕见。',
  ]) {
    const r = plan(q, answer(bad))
    assert.equal(r.source, 'local')
    assert.notEqual(r.reply, bad)
    assert.equal(r.observation.value, 1)
    assert.equal(r.score, null)
  }
  const wrong = plan(q, { ...answer('试着进行制备。'), type: 'circuit', sheet: 'WIRES 3;X Q0' })
  assert.equal(wrong.score, null)
  assert.equal(wrong.observation.value, 1)
  assert.equal(plan(ask(blank(3), '现在的分布如何？')).observation.p[0], 1)
})

test('pure questions never become replacement drafts, and explicit readout or weighting requests still edit', () => {
  const s = ghz(3)
  const wrong = { ...answer('请观察草稿的几个亮项。'), type: 'circuit', sheet: 'WIRES 3;X Q0' }
  for (const q of [
    '不改线路，告诉我测量分布。',
    '求 XYZU 的期望值。',
    '三轨 GHZ 在真机上会读到哪些位串？',
    '如果 Q0 读到 1，概率分布是什么？',
    'Q0 测到 1，概率分布是多少？',
    '不要算 111 的概率，讲讲怎么读图？',
  ]) {
    assert.equal(plan(ask(s, q), wrong).score, null, q)
  }
  for (const q of [
    'Q0 测到 1，概率分布是多少？',
    'Q0 与 Q1 同值为 1 的概率是多少？',
    '奇数位出现 1 的概率是多少？',
  ])
    assert.equal(observe(s, q), null, q)
  for (const q of ['Pauli XXX 的期望值是多少？', 'Q0、Q1 和 Q2 都测 X，三者相关性是多少？'])
    close(observe(s, q).value, 1)
  assert.deepEqual(plan(ask(s, '不改门序，Q2 改测 Y，其余测 Z。')).score.axes, ['Z', 'Z', 'Y'])
  for (const q of [
    '制备 110 和 001，要求概率 7:3。',
    '只出现 001 和 110，要求第一项概率 70%，第二项概率 30%。',
    '制备 110 和 001，要求按 7:3 分配概率。',
  ])
    close(plan(ask(s, q)).target.weight, 0.7)
})

test('common phrasings, formula notation, hypothetical X readout and explicit equalities', () => {
  const s = ghz(3)
  for (const q of [
    '帮我看看，会得到哪些结果？',
    '哪些结果可能出现？',
    '这条线路最后的输出是什么？',
    '只问一下，这条线路会亮哪几个串？',
  ])
    assert.equal(observe(s, q).kind, 'distribution')
  for (const [q, t] of [
    ['111 的概率大概有多少？', 0.5],
    ['P(111) 是多少？', 0.5],
    ['若均用 X 基测量，读出 101 的概率是多少？', 0.25],
    ['Q0 跟 Q1 一样的概率是多少？', 1],
    ['保持原变换，仅修改读出为 XXX，出现偶数个 1 的概率有多大？', 1],
    ['XXX 的均值是多少？', 1],
  ])
    close(observe(s, q).value, t)
  for (const q of [
    '用 III 读出，概率分布是什么？',
    'Q0 用 XYZ 基测量，读到 1 的概率是多少？',
    'Q0 测 X，Q1 测 Y，Q2 测 Z，给出 XXX 的期望值。',
    '求出现偶数个 1，得到 111 的概率。',
  ])
    assert.equal(observe(s, q), null)
})

test('incomplete and out-of-range Pauli requests clarify the input without guessing a number', () => {
  const s = ghz(3)
  for (const [q, match] of [
    ['ZZ 的均值是多少？', /ZIZ/],
    ['Q0 与 Q6 的 ZZ 关联是多少？', /Q6 超出范围/],
    ['Q1 和 Q1 的 XX 期望是多少？', /重复的轨号/],
    ['Q0 与 Q2 的 XXX 关联是多少？', /2 轨.*3 个方向/],
  ]) {
    const v = plan(ask(s, q), answer('给定结果为零'))
    assert.equal(v.intent, 'answer')
    assert.equal(v.score, null)
    assert.equal(v.observation, undefined)
    assert.match(v.reply, match)
  }
  assert.equal(plan(ask(s, 'ZIZ 的均值是多少？')).observation.value, 1)
})
