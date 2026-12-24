import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan, draftReference, validAsk, validIdea, simpleLimits } from '../src/composer/copilot.ts'
import {
  branchRequest,
  readBranches,
  validBranches,
  branchesText,
  sameBranches,
  tableInput,
} from '../src/composer/branches.ts'
import { state, probabilities } from '../src/composer/wave.ts'
import { standard } from '../src/composer/targets.ts'
import { blank, axisName, validScore } from '../src/composer/score.ts'
import { questionFor } from '../server/copilot.mjs'

const prompt = '100、010、001 按 5:3:2，第二项相位 π/2'
const sheet = '100 5 0\n010 3 90\n001 2 0'
const make = (request, v) => ({
  score: v?.score ?? blank(3),
  request,
  mode: 'draft',
  limits: standard,
  history: [],
  ...(v ? { reference: draftReference(v) } : {}),
})
const ask = (request, v, proposal) => plan(make(request, v), proposal)
const idea = (text = sheet, over = {}) => ({
  type: 'branches',
  target: null,
  sheet: text,
  reply: '这份目标表已按顺序列出各项。',
  limits: simpleLimits(standard),
  ...over,
})
const base = ask(prompt + '，最后都测 X。最多 20 个门。')
const near = (u, v) => assert.ok(Math.abs(u - v) < 1e-8, u + ' ≠ ' + v)

test('ordered branches · preserve user order and verify mixed Pauli readouts directly from input weights', () => {
  const weights = [5, 3, 2],
    phases = [0, 90, 0]
  for (const order of [
    '001 010 100',
    '001 100 010',
    '010 001 100',
    '010 100 001',
    '100 001 010',
    '100 010 001',
  ]) {
    const labels = order.split(' ')
    for (const axes of ['XYZ', 'ZZZ', 'YYY', 'ZXY']) {
      const v = ask(order.replaceAll(' ', '、') + ' 按 5:3:2，第二项相位 90°，测' + axes)
      assert.ok(validScore(v.score))
      assert.deepEqual(v.branches.order, labels)
      assert.equal(axisName(v.score), axes)
      const distribution = probabilities(state(v.score))
      for (let k = 0; k < 8; k++) {
        const outcome = k.toString(2).padStart(3, '0')
        let re = 0,
          im = 0
        for (const [i, label] of labels.entries()) {
          let a = Math.sqrt(weights[i] / 10),
            angle = (phases[i] * Math.PI) / 180
          for (const [j, basis] of [...axes].entries()) {
            if (basis === 'Z') {
              if (label[j] !== outcome[j]) a = 0
            } else {
              a *= Math.SQRT1_2
              if (label[j] === '1')
                angle += (outcome[j] === '1' ? Math.PI : 0) - (basis === 'Y' ? Math.PI / 2 : 0)
            }
          }
          re += a * Math.cos(angle)
          im += a * Math.sin(angle)
        }
        near(distribution[k], re * re + im * im)
      }
    }
  }
})

test('follow-up · distinguish absolute probabilities, relative weights, phase shifts and branch reorder', () => {
  assert.equal(axisName(base.score), 'XXX')
  assert.equal(branchesText(base.branches), sheet)
  const first = ask('把第二项改成40%，第三项相位再加45度。', base)
  const p = probabilities(state(first.score, false))
  near(p[2], 0.4)
  near(p[4], (0.6 * 5) / 7)
  near(p[1], (0.6 * 2) / 7)
  assert.equal(first.branches.shape.phases[1], 45)
  assert.match(first.reply, /其余.*比例/)
  const second = ask('顺序改成001、100、010，权重改为2:5:3，相位保持不变', first)
  assert.equal(axisName(second.score), 'XXX')
  assert.equal(branchesText(second.branches), '001 2 45\n100 5 0\n010 3 90')
  assert.equal(second.limits.maxGates, 20)
  const third = ask('第二项权重改为 4，第三项相位再加 −π/2。', second)
  assert.equal(branchesText(third.branches), '001 2 45\n100 4 0\n010 3 0')
  assert.equal(branchesText(base.branches), sheet)
  assert.ok(validAsk(make('只把 Q0 改测 Y', third)))
})

test('readout overrides retain other wires of the selected draft, explicit rest and global settings', () => {
  for (const [q, axis] of [
    ['改成XYZ读出', 'XYZ'],
    ['读出改为XYZ', 'XYZ'],
    ['只把Q0改测Y', 'XXY'],
    ['Q0测Y，其他测Z', 'ZZY'],
    ['Q2改测Y，Q1测Z', 'YZX'],
  ]) {
    const next = ask(q, base)
    assert.equal(axisName(next.score), axis, q)
    assert.equal(branchesText(next.branches), sheet)
  }
  assert.equal(axisName(ask(prompt + '，所有轨读出用X，Q0改测Y').score), 'XXY')
  for (const q of ['Q3改测Y', '读出改为XY', '读出XXX和YYY', 'Q0测X，Q0测Y'])
    assert.equal(ask(prompt + '，' + q).score, null, q)
})

test('resolvable tables · do not let a plausible model response hide a wrong order, phase, weight or an unmatched input', () => {
  const v = ask(prompt, undefined, idea())
  assert.equal(v.source, 'model')
  assert.equal(v.inferred, false)
  const q = make('第二项权重改为 4，Q1 测 Y', v)
  const payload = questionFor(q)
  assert.equal(payload.selectedBranches, sheet)
  assert.equal(payload.resolvedBranches, sheet.replace('010 3', '010 4'))
  assert.equal(payload.requestedReadout, 'ZYZ')
  for (const text of ['010 3 90\n100 5\n001 2', '100 5\n010 3\n001 2', '100 2 0\n010 3 90\n001 5 0']) {
    const corrected = ask(prompt, undefined, idea(text))
    assert.equal(corrected.source, 'local')
    assert.equal(branchesText(corrected.branches), sheet)
  }
  assert.equal(validAsk({ ...q, score: blank(3) }), false)
  assert.equal(validIdea(idea(sheet, { target: {} })), false)
  assert.equal(validIdea(idea(sheet, { reply: '我已在天衍真机执行。' })), false)
  assert.equal(validIdea(idea('10 1\n00 1\n10 1')), false)
  assert.equal(validIdea(idea('11 2\n01 1')), false)
  assert.equal(validIdea(idea('00 1\n11 1\n01 0')), false)
  assert.equal(validBranches({ ...v.branches, order: ['001', '010', '000'] }), false)
  assert.equal(validBranches({ ...v.branches, order: ['001', '010', '001'] }), false)
  assert.equal(validBranches(v.branches, blank(3)), false)
})

test('no silent reinterpretation of incompatible branch constraints, invalid weights, partial gate edits or questions', () => {
  for (const q of [
    '100、010、001振幅权重5:3:2',
    '100、010、001按50%:30%:30%',
    '100、010、001均分，权重5:3:2',
    '100、010、001按5:3:2，但不能包含010',
    '100、010、001概率0.8、0.3、0.2',
    '100、010、001按5:3:2，第二项相位差90°',
    '100、010、001按5:3:2，第4项相位90°',
    '100、010、001按5:3:2，第二项相位π/0',
  ]) {
    assert.equal(ask(q).score, null, q)
    assert.equal(ask(q, undefined, idea()).score, null, q)
  }
  for (const q of [
    '最多-1个门',
    '门数上限1',
    '深度1以内',
    '禁止纠缠门',
    '双轨门上限1',
    '最大深度1',
    '请不要用双轨门',
    '深度不能大于1',
    '只用 H 和 CX',
  ])
    assert.equal(ask(prompt + '，' + q).score, null, q)
  for (const q of [
    '第二项相位保持不变，第二项相位改为0度',
    '第二项概率改为40%，权重不变',
    '第二项权重改成1/2',
    '第二项权重改成2e2',
    '把第二项权重改为4，Q0加X门',
    '把第三项改为40%，并在Q0加H门',
    '如果我把第二项相位改成180度会发生什么？',
    '第二项相位改成0度，不要动我的线路',
  ])
    assert.equal(ask(q, base, idea()).score, null, q)
  assert.equal(ask('改成等权，第二项相位加90°', base).branches.shape.weights[1], 1)
  const step = ask('只把 Q0 改成 Y 基', base)
  assert.deepEqual(step.score.notes, base.score.notes)
  assert.equal(axisName(ask('第二项相位加90°', step).score), 'XXY')
})

test('implicit branches · reject model contradictions and label compatible inferences', () => {
  for (const q of [
    '我要三项等概率，绝对不要010',
    '生成3个结果，第一项概率80%',
    '生成四个等概率读数，不要第三项有相位',
    '三种读数，不能包含100',
    '三路叠加，第二项概率为一半',
    '三项叠加，第一项一定是001',
    '生成三种结果，第一项占七成',
    '需要三种读数，要求包括000',
    '第4项相位90°',
  ])
    assert.equal(ask(q, undefined, idea()).score, null, q)
  for (const [q, table] of [
    ['做一个三比特单激发态，最左边为1的分支概率60%，中间和右边各占20%。', '100 60\n010 20\n001 20'],
    ['想在三轨上做三个分支，按从左往右单个亮灯的顺序平分概率，最后一支反相。', '100 1\n010 1\n001 1 180'],
  ]) {
    const v = ask(q, undefined, idea(table))
    assert.equal(v.inferred, true, q)
    assert.match(v.reply, /核对/)
    assert.ok(validScore(v.score))
    assert.equal(ask(q, undefined, idea()).score, null)
  }
})

test('table import · relative weights and angles round trip in order, reject hidden support', () => {
  const b = readBranches(sheet)
  assert.ok(tableInput(sheet))
  assert.ok(sameBranches(b, readBranches('100 50 0;010 30 90;001 20 0')))
  assert.ok(!sameBranches(b, readBranches('010 30 90;100 50 0;001 20 0')))
  assert.deepEqual(branchRequest(sheet).branches, b)
  assert.equal(validBranches(b, base.score), true)
  const copy = structuredClone(b)
  copy.shape.weights[0] = 0.1
  assert.equal(validBranches(copy), false)
  for (const invalid of [
    '100 1;010 1;001 0',
    '11 1;00 1;11 1',
    '0 1;10 1;11 1',
    '00 1;11 1;10 1 361',
    '100 1e-17;010 1;001 2',
  ])
    assert.throws(() => readBranches(invalid))
})

test('unresolved cardinality · never silently turn three outcomes into two, eight, or an arbitrary edit', () => {
  const proposals = [
    undefined,
    idea('', { type: 'keep' }),
    idea('WIRES 3\nH Q1', { type: 'circuit' }),
    idea('', { type: 'target', target: { kind: 'uniform', n: 3, bits: [], weight: 0.5, phase: 0 } }),
  ]
  for (const context of [base, undefined])
    for (const proposal of proposals) {
      for (const q of [
        '给我三个等概率读数',
        '给我三种读数，必须包括000和111',
        '做一个单激发态，第一项概率50%，其他两项平分',
        '我想做四项，全部测X',
      ]) {
        assert.equal(ask(q, context, proposal).score, null, q)
      }
    }
  assert.equal(ask('请做三比特 W 态，三种读数等概率').target.kind, 'one')
  assert.equal(ask('三位W态', undefined, idea()).score, null)
  assert.equal(branchesText(ask('100 010 001 按5:3:2，第二项相位90°').branches), sheet)
})
