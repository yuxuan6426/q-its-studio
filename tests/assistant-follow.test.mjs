import test from 'node:test'
import assert from 'node:assert/strict'
import { questionFor } from '../server/copilot.mjs'
import { plan, validAsk, draftReference, simpleLimits } from '../src/composer/copilot.ts'
import { requirements } from '../src/composer/requirements.ts'
import { asKey, beat, blank, score, validScore, counts } from '../src/composer/score.ts'
import { goal, standard, targetCheck } from '../src/composer/targets.ts'
import { probabilityEntries, state } from '../src/composer/wave.ts'
import { textScore } from '../src/composer/text.ts'

const ask = (request, prev, limits = standard) => ({
  mode: 'draft',
  request,
  limits,
  score: prev?.score ?? blank(3),
  history: [],
  ...(prev ? { reference: draftReference(prev) } : {}),
})
const mock = (target) => ({
  type: 'target',
  target,
  sheet: '',
  limits: simpleLimits(standard),
  reply: '根据当前目标搭建了可对照的草稿，可以切换测量方向检验。',
})
const circuit = (s) => ({ ...mock(null), type: 'circuit', sheet: textScore(s) })
const deny = (answer) => assert.equal(answer.score, null, answer.changes.join(' '))
function pair(result, first, second, p, phase, axes = 'ZZZ') {
  const s = result.score
  assert.ok(validScore(s), result.reply + ' ' + result.reason)
  assert.equal(s.axes.join(''), axes)
  const list = probabilityEntries(state(s, false)).filter((x) => x.p > 1e-10)
  assert.equal(list.length, 2)
  const a = list.find((x) => x.name === first),
    b = list.find((x) => x.name === second)
  assert.ok(a && b && Math.abs(a.p - p) < 1e-9 && Math.abs(b.p - (1 - p)) < 1e-9)
  assert.ok(Math.abs(Math.sin(((b.phase - a.phase - phase) * Math.PI) / 360)) < 1e-9)
}

test('the plain-language entangled pair example produces a verified two-wire Bell pair offline', () => {
  pair(plan(ask('做一对总是一起亮灭的双比特纠缠')), '00', '11', 0.5, 0, 'ZZ')
  pair(plan(ask('请帮我制备一对同亮同灭的纠缠态')), '00', '11', 0.5, 0, 'ZZ')
  deny(plan(ask('不要做一对总是一起亮灭的双比特纠缠')))
})

test('selected drafts keep the author’s ordering, relative phase and readout across multiple edits', () => {
  for (const [a, b] of [
    ['110', '001'],
    ['001', '110'],
  ]) {
    for (const mode of ['', '，然后测 X', '，最后按 XYZ 读出']) {
      const axes = !mode ? 'ZZZ' : mode.includes('XYZ') ? 'ZYX' : 'XXX'
      const base = plan(ask('只出现 ' + a + ' 和 ' + b + '，第一项 60%，第二项 40%，相位 90°' + mode))
      pair(base, a, b, 0.6, 90, axes)
      const edits = [
        ['第一项改成 80%', 0.8, 90],
        ['第二项概率改成 80%', 0.2, 90],
        ['后者占 25%', 0.75, 90],
        ['改回等概率', 0.5, 90],
        ['相位 π/2', 0.6, 90],
        ['3 比 2', 0.6, 90],
        ['7:3', 0.7, 90],
        ['第二项相对相位改成 -45°', 0.6, -45],
        ['把第二项的相位再增加 90°', 0.6, 180],
      ]
      for (const [prompt, probability, phase] of edits) {
        const q = JSON.parse(JSON.stringify(ask(prompt, base)))
        assert.ok(validAsk(q))
        const next = plan(q)
        pair(next, a, b, probability, phase, axes)
        pair(plan(ask('调整到 4:1', next)), a, b, 0.8, phase, axes)
      }
    }
  }
})
test('a model may encode the same state with reversed labels without redefining first and second', () => {
  const source = plan(ask('110 和 001，第一项 70%，相位 90°'))
  const q = ask('改成 8:2', source)
  const reversed = plan(q, mock(goal('duo', 3, ['001', '110'], 0.2, -90)))
  pair(reversed, '110', '001', 0.8, 90)
  pair(plan(ask('第一项改为 35%', reversed)), '110', '001', 0.35, 90)
  const input = questionFor(q)
  assert.deepEqual(input.selectedGoal.bits, ['110', '001'])
  assert.equal(input.resolvedGoal.weight, 0.8)
  assert.equal(input.resolvedGoal.phase, 90)
  for (const change of [
    { ...q.reference, target: goal('cat', 3) },
    { ...q.reference, allowed: ['ZZ'] },
    { ...q.reference, allowed: ['H', 'H'] },
    { ...q.reference, arbitrary: true },
    null,
  ]) {
    assert.equal(validAsk({ ...q, reference: change }), false)
  }
})
test('budgets cover Chinese prefixes, suffixes, inequalities and silent model violations', () => {
  for (const request of [
    '四轨 GHZ，深度不超过 2',
    '四轨 GHZ，最多两层',
    '四轨 GHZ，总门数 <= 3',
    '三轨 GHZ，深度≤2',
    '三轨 GHZ，最大门数为2',
    '三轨 GHZ，双轨门≤1',
    '三轨 GHZ，请把双比特门限制在1个',
    '三轨 GHZ，不允许使用双比特门',
    '三轨 GHZ，只准用 X 和 Z',
    '三轨 GHZ，只允许 X 和 UNKNOWN',
    '三轨 GHZ，禁止 CX、CZ、CP 和 SWAP',
    '三轨 GHZ，门数小于3',
  ]) {
    const q = ask(request)
    const a = plan(q)
    deny(a)
    assert.ok(a.reason, request)
    deny(plan(q, mock(goal('cat', request[0] === '四' ? 4 : 3))))
  }
  const original = plan(ask('用 3 个门做三比特 GHZ 态，只允许 H 和 CX'))
  const following = ask('改为四轨 GHZ，其他要求不变', original)
  assert.deepEqual(questionFor(following).allowedGates, ['H', 'CX'])
  assert.equal(questionFor(following).limits.maxGates, 3)
  for (const request of ['制备三位全一态', '改为四轨 GHZ，其他要求不变', '末尾加 X Q0', '改成 8:2'])
    deny(plan(ask(request, original)))
  const relaxed = plan(ask('改成四轨 GHZ，门数放宽到4', original))
  assert.equal(counts(relaxed.score).total, 4)
  assert.deepEqual(relaxed.allowed, ['H', 'CX'])
  deny(plan(ask('取消之前的门数上限，改为四轨 GHZ', original, { ...standard, maxGates: 3 })))
  const goals = plan(ask('取消之前的门集限制，改成三轨全一态', original))
  assert.ok(targetCheck(goals.score, goal('ones', 3)).match)
  assert.ok(requirements(ask('三轨 GHZ，最多十个门')).limits.maxGates === 10)
})
test('a feasible restricted synthesis rewrites CX into allowed gates and checks the resulting state', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    for (const allowed of [
      ['H', 'CZ'],
      ['RY', 'CZ'],
      ['RY', 'CP'],
      ['H', 'CX'],
    ]) {
      const answer = plan(ask(n + ' 轨 GHZ，只准用 ' + allowed.join(' 和 ')))
      assert.ok(targetCheck(answer.score, goal('cat', n)).match)
      assert.ok(answer.score.notes.every((g) => allowed.includes(g.op)))
    }
    const answer = plan(ask(n + ' 轨全一态，只允许 RY'))
    assert.ok(targetCheck(answer.score, goal('ones', n)).match)
    assert.ok(answer.score.notes.every((g) => g.op === 'RY'))
  }
})
test('preparation and chosen readout axes are checked independently for text, targets and supplied circuits', () => {
  const ghz = score(3, [beat('H', 0, 0), beat('CX', 0, 1, 1), beat('CX', 1, 2, 2)])
  for (const text of ['然后测 X', '再读 XXX', '接着测 X', '全部用 X 基测量']) {
    const q = ask('制备三轨 GHZ，' + text)
    for (const reply of [undefined, mock(goal('cat', 3)), circuit({ ...ghz, axes: ['X', 'X', 'X'] })])
      pair(plan(q, reply), '000', '111', 0.5, 0, 'XXX')
    deny(plan(q, circuit(ghz)))
  }
  const q = ask('制备三轨 GHZ，只把 Q0 改为 X 测量，其他仍测 Z')
  pair(plan(q), '000', '111', 0.5, 0, 'XZZ')
  pair(plan(q, circuit({ ...ghz, axes: ['X', 'Z', 'Z'] })), '000', '111', 0.5, 0, 'XZZ')
  deny(plan(q, circuit({ ...ghz, axes: ['X', 'X', 'X'] })))
  deny(plan(ask('制备三轨 GHZ，最后测 XY')))
})
test('a local readout, preserved wire and named pair cannot be replaced by an unrelated global model draft', () => {
  const base = score(3, [beat('X', 1, 0)])
  const q = (request) => ({ ...ask(request), score: base })
  const wrong = mock(goal('cat', 3))
  for (const text of ['让 Q0 和 Q2 纠缠，Q1 保持 |0>', '只让 Q0 与 Q2 联动，其余轨保持零态']) {
    pair(plan(q(text)), '000', '101', 0.5, 0)
    deny(plan(q(text), wrong))
  }
  pair(plan(q('让 Q0 与 Q2 纠缠，Q1 不动')), '010', '111', 0.5, 0)
  const edit = q('仅把 Q0 的测量改成 X，保留其他操作')
  assert.equal(asKey(plan(edit).score), asKey({ ...base, axes: ['X', 'Z', 'Z'] }))
  deny(plan(edit, wrong))
  const body = ask('先在 Q1 加 H，接着让 Q1 控制 Q2 翻转，不碰 Q0')
  pair(plan(body), '000', '110', 0.5, 0)
  deny(plan(body, circuit(plan(ask('制作三轨 GHZ')).score)))
})

test('quantitative preparation copy does not repeat a wrong fraction supplied by the explainer', () => {
  const q = ask('制备 001 与 110，第一项 60%，第二项 40%，相位 90°')
  const received = {
    ...mock(goal('duo', 3, ['001', '110'], 0.6, 90)),
    reply: '第一项占三份中的三份，第二项占两份。先看两个亮起的读数，再改测量方向。',
  }
  const result = plan(q, received)
  pair(result, '001', '110', 0.6, 90)
  assert.doesNotMatch(result.reply, /份/)
  assert.match(result.changes[0], /001 占 60%，110 占 40%/)
  assert.match(result.reply, /测量方向/)
  for (const op of ['RX', 'RY', 'RZ']) {
    const q = ask('末尾加 ' + op + ' Q2 22.5')
    const s = plan(q).score
    assert.equal(asKey(plan(q, circuit(s)).score), asKey(s))
  }
})

test('a phase stated relative to the first named term survives two edits without a phase keyword', () => {
  const q = ask('制备 110 和 001，第一项占 70%，第二项占 30%，第二项相对第一项为 90 度。最多 7 个门。')
  const first = plan(q)
  pair(first, '110', '001', 0.7, 90)
  deny(plan(q, mock(goal('duo', 3, ['110', '001'], 0.7, 0))))
  const ratio = plan(ask('把第二项改成 40%，相位不变。', first))
  pair(ratio, '110', '001', 0.6, 90)
  const phase = plan(ask('保持比例，只给后一支再增加 45 度的相位。', ratio))
  pair(phase, '110', '001', 0.6, 135)
  assert.equal(phase.limits.maxGates, 7)
  for (const [phrase, deg] of [
    ['第二项相对于第一项为 π/2', 90],
    ['后者相对前者滞后 15 度', -15],
    ['第一项相对第二项是 65°', -65],
    ['前者相对于后者的相位为 90°', -90],
  ]) {
    const s = plan(ask('制备 101 和 001，概率 2:3，' + phrase))
    pair(s, '101', '001', 0.4, deg)
  }
})

test('changing only readout never rearranges preparation. The explicit UI lock takes precedence', () => {
  const prep = plan(ask('五轨 GHZ 态'))
  const q = ask('把 Q0 的读出改成 Y，其余轨测 X，其他不改。', prep)
  const y = plan(q)
  assert.equal(asKey(y.score), asKey({ ...prep.score, axes: ['Y', 'X', 'X', 'X', 'X'] }))
  const back = ask('把所有轨道读出改回 Z，保持变换。', y)
  assert.equal(asKey(plan(back).score), asKey(prep.score))
  assert.equal(plan(back).limits.keep, false)
  deny(plan({ ...back, limits: { ...standard, keep: true } }))
  deny(plan(q, circuit(prep.score)))
  for (const text of ['Q0 测 X，Q0 测 Y', 'Q9 测 X，其余轨测 Z', 'Q2 测 XXX，其余轨测 X']) {
    deny(plan(ask(text, prep)))
  }
})
