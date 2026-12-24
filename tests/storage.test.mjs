import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createLocalSessionStore,
  LOCAL_SESSION_KEY as key,
  LOCAL_SESSION_BACKUP_KEY as backup,
  MAX_LOCAL_SESSION_BYTES as limit,
} from '../src/infra/localSessionStore.ts'
import { createTutorSessionGate } from '../src/infra/tutorSession.ts'
import { initial, isLedger } from '../src/domain/session.ts'
import { simulate } from './factory.mjs'

function memory() {
  const cells = new Map()
  const db = { getItem: (k) => cells.get(k) ?? null, setItem: (k, v) => cells.set(k, v) }
  return { cells, db, open: () => createLocalSessionStore(isLedger, () => db) }
}
function started() {
  const s = initial()
  s.tracks.full = simulate('full', {}, 'forecast')
  s.active = 'full'
  return s
}
test('idempotent loads, no shared references, no creation until first choice', () => {
  const { open, cells } = memory(),
    a = open()
  assert.equal(a.load().status, 'empty')
  assert.equal(a.load().status, 'empty')
  assert.equal(cells.size, 0)
  const record = started()
  assert.equal(a.save(record).status, 'saved')
  record.active = 'quick'
  const read = a.load()
  assert.equal(read.payload.active, 'full')
  read.payload.active = 'quick'
  assert.equal(open().load().payload.active, 'full')
  assert.equal(a.load().payload.active, 'full')
})
test('recover corrupt primary; never copy unreadable bytes over good backup', () => {
  const { open, cells } = memory()
  const a = open()
  a.save(initial())
  a.save(started())
  const old = cells.get(backup)
  cells.set(key, '{unreadable')
  const b = open(),
    data = b.load()
  assert.equal(data.status, 'recovered-backup')
  assert.deepEqual(data.payload, initial())
  assert.equal(b.save(started()).status, 'saved')
  assert.equal(cells.get(backup), old)
  assert.deepEqual(open().load().payload, started())
})
test('corrupt, future-version and oversized local data are preserved verbatim', () => {
  for (const [raw, expected] of [
    ['{', 'corrupt'],
    ['{"version":2}', 'unsupported-version'],
    ['汉'.repeat(Math.ceil(limit / 3)), 'too-large'],
  ]) {
    for (const k of [backup, key]) {
      const { cells, open } = memory()
      cells.set(k, raw)
      const reader = open()
      assert.equal(reader.load().status, expected)
      assert.equal(reader.save(started()).status, expected)
      assert.equal(cells.get(k), raw)
      assert.equal(cells.size, 1)
    }
  }
})
test('two open pages, a backup-write race, and a primary-write race detect visible conflicts', () => {
  const { cells, open, db } = memory()
  const a = open(),
    b = open()
  a.load()
  b.load()
  a.save(started())
  assert.equal(b.save(initial()).status, 'conflict')
  assert.equal(b.load().status, 'conflict')
  assert.deepEqual(open().load().payload, started())
  const primary = cells.get(key)
  const c = open()
  c.load()
  const raw = db.setItem
  db.setItem = (k, v) => {
    raw(k, v)
    if (k === backup) cells.set(key, 'elsewhere')
  }
  assert.equal(c.save(initial()).status, 'conflict')
  assert.equal(cells.get(key), 'elsewhere')
  cells.set(key, primary)
  db.setItem = (k, v) => {
    raw(k, v)
    if (k === key) cells.set(key, 'interrupted')
  }
  assert.equal(open().save(initial()).status, 'conflict')
  assert.equal(cells.get(key), 'interrupted')
})
test('temporary storage failure and quota errors are recoverable', () => {
  const { db, open } = memory()
  let locked = true
  const s = createLocalSessionStore(isLedger, () => {
    if (locked) throw Error('blocked')
    return db
  })
  assert.equal(s.load().status, 'unavailable')
  assert.equal(s.save(initial()).status, 'unavailable')
  locked = false
  assert.equal(s.save(initial()).status, 'saved')
  const write = db.setItem
  db.setItem = (k, v) => {
    if (k === key) throw Error('quota')
    write(k, v)
  }
  assert.equal(s.save(started()).status, 'write-failed')
  assert.deepEqual(open().load().payload, initial())
  db.setItem = write
  assert.equal(s.save(started()).status, 'saved')
  assert.deepEqual(open().load().payload, started())
  assert.equal(s.save({}).status, 'invalid-payload')
})
test('an abort invalidates the captured request before synchronous abort listeners run', () => {
  const g = createTutorSessionGate(),
    c = new AbortController(),
    ticket = g.capture()
  let accepted
  c.signal.addEventListener('abort', () => {
    accepted = g.accepts(ticket)
  })
  assert.ok(g.accepts(ticket))
  const next = g.reset(c)
  assert.equal(accepted, false)
  assert.ok(g.accepts(next))
  assert.ok(!g.accepts(ticket))
})
