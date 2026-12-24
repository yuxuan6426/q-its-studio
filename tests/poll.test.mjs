import test from 'node:test'
import assert from 'node:assert/strict'
import { readTimer, reconnectDelays } from '../src/lab/poll.ts'

function fixture() {
  let available = true,
    listener,
    seq = 0,
    reads = 0
  const timers = new Map()
  const timer = readTimer(
    () => {
      reads++
    },
    {
      available: () => available,
      onChange: (f) => {
        listener = f
        return () => {
          listener = null
        }
      },
      schedule: (action, delay) => {
        timers.set(++seq, { action, delay })
        return seq
      },
      clear: (id) => timers.delete(id),
    },
  )
  const fire = () => {
    const [key, task] = timers.entries().next().value
    timers.delete(key)
    task.action()
    return task.delay
  }
  return {
    timer,
    timers,
    fire,
    active: () => Boolean(listener),
    reads: () => reads,
    show: (v) => {
      available = v
      listener?.()
    },
  }
}
test('hidden or disconnected tabs pause queued reads and perform just one when visible again', () => {
  const f = fixture()
  f.timer.after(30000)
  f.show(false)
  assert.equal(f.timers.size, 0)
  f.timer.after(15000)
  assert.equal(f.timers.size, 0)
  f.show(true)
  f.show(true)
  assert.equal(f.timers.size, 1)
  assert.equal(f.fire(), 240)
  assert.equal(f.reads(), 1)
  f.show(false)
  f.show(true)
  assert.equal(f.timers.size, 0)
  f.timer.after(12000)
  assert.equal(f.fire(), 12000)
})
test('one timer replaces earlier reads; closing prevents stale callbacks and detaches listeners', () => {
  const f = fixture()
  f.timer.after(100)
  f.timer.after(500)
  assert.equal(f.timers.size, 1)
  assert.equal(f.fire(), 500)
  f.timer.after(100)
  const stale = f.timers.values().next().value.action
  f.timer.close()
  f.timer.close()
  assert.equal(f.active(), false)
  assert.equal(f.timers.size, 0)
  f.show(true)
  f.timer.after(1)
  stale()
  assert.equal(f.reads(), 1)
  assert.equal(f.timers.size, 0)
  assert.deepEqual(reconnectDelays, [2000, 15000, 60000, 120000])
})
