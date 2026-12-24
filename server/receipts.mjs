import { readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { tianyanReader } from './tianyan.mjs'

const minute = 60000
const allowed = new Set(['tianyan_sw', 'tianyan_s', 'tianyan_tn', 'tianyan_swn', 'tianyan176'])
const hours = 60 * minute
// Bind the private receipt to this exact local job before any read-only query.
// A receipt predating handoff lacks this binding. Keep it for manual recovery.
function readTicket(root, job) {
  const path = join(root, job.id + '.receipt')
  const file = lstatSync(path)
  if (!file.isFile() || file.size > 4096) return
  const { job: id, ids, time, pair, shots, backend } = JSON.parse(readFileSync(path, 'utf8'))
  const age = Date.parse(time) - Date.parse(job.at)
  if (
    id !== job.id ||
    !Array.isArray(ids) ||
    ids.length !== 1 ||
    typeof ids[0] !== 'string' ||
    !/^[0-9]{1,25}$/.test(ids[0]) ||
    !Number.isFinite(age) ||
    age < -10000 ||
    age > 5 * minute ||
    !allowed.has(backend) ||
    (backend === 'tianyan176') !== job.hardware ||
    shots !== job.shots ||
    !Array.isArray(pair) ||
    pair.length !== (job.width ?? 2) ||
    !pair.every(
      (q, i) =>
        Number.isInteger(q) && q >= 0 && q < 66 && (job.hardware ? i === 0 || pair[i - 1] < q : q === i),
    ) ||
    JSON.stringify([backend, pair]) !== JSON.stringify(job.target)
  )
    return
  return { reference: ids[0], pair, shots, backend }
}

// Polling is part of the service lifecycle. It never calls a submit endpoint.
// A service restart resumes only verified private receipts. Closing cancels all
// timers and blocks callbacks from former owners of the ledger.
export function receiptReader(
  opts,
  finish,
  { client, now = Date.now, later = setTimeout, clear = clearTimeout } = {},
) {
  const api = client ?? tianyanReader(opts?.key)
  const pending = new Map()
  let closed = false
  function watch(job) {
    if (closed || !opts?.handoff || !job.target || pending.has(job.id)) return false
    let ticket
    try {
      ticket = readTicket(opts.root, job)
    } catch {
      return false
    }
    if (!ticket) return false
    const start = Date.parse(job.at)
    if (now() - start > 7 * 24 * hours) return false
    const deadline = start + (job.hardware ? 24 * hours : 30 * minute)
    const state = { ticket, start }
    pending.set(job.id, state)
    function plan(ms) {
      state.timer = later(poll, ms)
      state.timer?.unref?.()
    }
    async function poll() {
      if (closed || pending.get(job.id) !== state) return
      let result
      try {
        result = await api.query(ticket)
      } catch {
        // The outcome can still be pending after a transport error.
      }
      if (closed || pending.get(job.id) !== state) return
      if (result || now() >= deadline) {
        pending.delete(job.id)
        finish(job.id, result ?? { error: 'uncertain' })
        return
      }
      const age = now() - start
      const delay =
        age >= 3 * hours
          ? 120000
          : age >= 30 * minute
            ? 60000
            : age >= 5 * minute
              ? 30000
              : job.hardware
                ? 12000
                : 6000
      plan(Math.min(deadline - now(), delay))
    }
    plan(1250)
    return true
  }
  function busy(spec, guest) {
    for (const [id, job] of pending) {
      if (!guest || guest.owns(id)) return true
      // Once an old hardware queue has exceeded the initial three-hour window,
      // continue to read its receipt without monopolising the shared device.
      if (
        spec.backend === job.ticket.backend &&
        (spec.backend !== 'tianyan176' || now() - job.start < 3 * hours)
      )
        return true
    }
    return false
  }
  function close() {
    closed = true
    for (const row of pending.values()) clear(row.timer)
    pending.clear()
    api.close()
  }
  return { watch, busy, close, resources: () => (!closed && opts?.handoff ? api.resources() : null) }
}
