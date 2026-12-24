import assert from 'node:assert/strict'
import { test } from 'node:test'
import { asLogical, runReport } from '../src/composer/records.ts'
import { score, beat } from '../src/composer/score.ts'
import { verify, nativeCode, outputs, compileDirect } from '../src/composer/compiler.ts'
import { bell, shotsList } from '../src/lab/engine.ts'
import { id, report } from '../src/lab/runs.ts'
import {
  checkRequest,
  fromCompiled,
  hasOpenRequest,
  keepTickets,
  mayRecover,
  rawTable,
  readCompiled,
  readReceipt,
  receipt,
  receiptInfo,
  recover,
  remember,
  validTickets,
} from '../src/lab/recovery.ts'
import { replay } from '../tools/replay.mjs'

const pair = () => ({
  backend: 'tianyan176',
  id: id(),
  pair: [20, 26],
  shots: 64,
  d: bell(),
  noise: [0, 0],
})
const rows = (columns, values, shots = 64) => [
  columns,
  ...Array.from({ length: shots }, (_, i) => values[i % values.length]),
]
const table = () =>
  rawTable(
    rows(
      ['Q26', 'Q20'],
      [
        ['0', '1'],
        ['1', '0'],
        ['1', '1'],
        ['1', '0'],
      ],
    ),
  )
// Implement SWAP as a final wiring change. Paired +/- rotations ensure
// all native positions are addressed without changing the state.
function compiled() {
  const s = score(3, [beat('SWAP', 0, 0, 1)])
  const path = [56, 62, 57]
  const program = {
    engine: 'qiskit',
    layout: [1, 0, 2],
    gates: [0, 1, 2].flatMap((i) => [
      ['Y2P', i, 0],
      ['Y2M', i, 0],
    ]),
  }
  const chosen = verify(s, program)
  return {
    format: 'qits.compiled.1',
    score: s,
    chosen,
    path,
    qcis: nativeCode(program, path),
    readout: outputs(program, path),
  }
}
test('recovery · synthetic device sheet restores reversed pair headers, without copying a request id', () => {
  const t = pair(),
    sheet = table()
  assert.deepEqual(sheet, { columns: [26, 20], shots: 64, raw: [0, 16, 32, 16] })
  const result = recover(t, sheet)
  assert.notEqual(t.id, result.id)
  assert.deepEqual(result.counts, sheet.raw)
  assert.equal(result.seed, null)
  assert.ok(replay(report(result)).length)
  sheet.raw[1] = 0
  assert.equal(result.counts[1], 16)
})
test('recovery · unsorted three-wire path composed with final layout, all eight basis words', () => {
  const draft = compiled()
  assert.deepEqual(draft.readout, [62, 56, 57])
  assert.deepEqual(readCompiled(draft).chosen, draft.chosen)
  assert.ok(replay(draft).length)
  for (const shots of shotsList) {
    const req = fromCompiled(draft, shots)
    for (let w = 0; w < 8; w++) {
      const bit = (k) => String((w >> k) & 1)
      const data = rawTable(rows(['Q57', 'Q62', 'Q56'], [[bit(2), bit(0), bit(1)]], shots))
      assert.equal(data.raw[(w & 1) * 4 + ((w >> 1) & 1) + ((w >> 2) & 1) * 2], shots)
      const result = recover(req, data)
      assert.equal(asLogical(result)[w], shots)
      assert.ok(replay(runReport(result)).length)
    }
  }
})
test('recovery · reject changed headers, missing or corrected probabilities, mismatched shot counts', () => {
  for (const input of [
    null,
    [],
    [[]],
    [['Q1'], ['1']],
    rows([], [[]]),
    rows(['Q0', 'Q0'], [['0', '1']]),
    rows(['Q01'], [['0']]),
    rows(['Q66'], [['0']]),
    rows(['Q-1'], [['0']]),
    rows(['q0'], [['0']]),
    rows(['Q0', 'Q1'], [['1']]),
    rows(['Q0'], [['1', '0']]),
    rows(['Q0'], [['0']], 65),
    ...[null, '', 0, 1, '1.0', '0.5', ' 1', '2'].map((x) => rows(['Q0'], [[x]])),
  ])
    assert.throws(() => rawTable(input))
  const t = pair()
  for (const values of [
    { columns: [20, 20] },
    { columns: [20, 25] },
    { shots: 512 },
    { raw: [0, 0, 1, 62] },
    { raw: [0, 0, -1, 65] },
  ]) {
    assert.throws(() => recover(t, { ...table(), ...values }))
  }
  assert.throws(() => recover({ ...t, pair: [20, 65] }, table()))
})
test('recovery · anonymous drafts recompile from each bench and reject forged mappings or extra fields', () => {
  for (const t of [pair(), fromCompiled(compiled(), 1024)]) {
    assert.ok(checkRequest(t))
    const data = receipt(t)
    assert.ok(!JSON.stringify(data).includes(t.id))
    assert.ok(replay(data).length)
    const fresh = readReceipt(data)
    assert.notEqual(fresh.id, t.id)
    assert.deepEqual({ ...fresh, id: t.id }, t)
    assert.deepEqual(receiptInfo(fresh), receiptInfo(t))
    for (const edit of [
      (d) => (d.request.id = id()),
      (d) => (d.request.backend = 'local'),
      (d) => (d.request.shots = 0),
      (d) => (d.request.extra = 'extra'),
      (d) => (d.qcis += ' '),
      (d) => d.readout.reverse(),
    ]) {
      const copy = structuredClone(data)
      edit(copy)
      assert.throws(() => readReceipt(copy))
      assert.throws(() => replay(copy))
    }
  }
  for (const edit of [
    (d) => d.chosen.cz++,
    (d) => d.chosen.depth++,
    (d) => (d.chosen.error = 1),
    (d) => d.chosen.layout.reverse(),
    (d) => (d.path[1] = 0),
    (d) => d.readout.reverse(),
    (d) => (d.qcis += ' extra'),
    (d) => d.chosen.gates.pop(),
  ]) {
    const draft = compiled()
    edit(draft)
    assert.throws(() => fromCompiled(draft, 64))
  }
  const s = score(3, [beat('H', 0, 0)]),
    program = compileDirect(s),
    chosen = verify(s, program),
    path = [0, 1, 2]
  const simulator = {
    format: 'qits.compiled.1',
    score: s,
    chosen,
    path,
    qcis: nativeCode(chosen, path),
    readout: outputs(chosen, path),
  }
  assert.deepEqual(readCompiled(simulator).chosen, chosen)
  if (!checkRequest({ ...pair(), pair: [0, 1] })) assert.throws(() => fromCompiled(simulator, 64))
})
test('recovery · ticket ring by request id, separate benches, no duplicate for an active equivalent', () => {
  assert.equal(keepTickets, 8)
  for (const v of ['uncertain', 'missing', 'readout']) assert.ok(mayRecover(v))
  for (const v of ['input', 'budget', 'storage', 'rejected', null]) assert.ok(!mayRecover(v))
  for (const [t, multi] of [
    [pair(), false],
    [fromCompiled(compiled(), 512), true],
  ]) {
    let tickets = []
    for (let k = 0; k < 10; k++) tickets = remember(tickets, { ...t, id: id() })
    const previous = tickets[3]
    tickets = remember(tickets, previous.request)
    assert.equal(tickets.length, keepTickets)
    assert.deepEqual(tickets[0].request, previous.request)
    assert.equal(validTickets(tickets, multi), true)
    assert.equal(validTickets(tickets, !multi), false)
    assert.equal(validTickets([previous, previous], multi), false)
    assert.equal(hasOpenRequest(t, [null, undefined, previous.request]), true)
    assert.equal(hasOpenRequest(t, [{ ...t, shots: 2048 }]), false)
    assert.equal(hasOpenRequest(t, [{ ...t, backend: 'local' }]), false)
  }
})
