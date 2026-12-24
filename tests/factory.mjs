import assert from 'node:assert/strict'
import { changed, current, fresh, ready, submit } from '../src/domain/session.ts'

export const gold = {
  observe: { claim: 'open' },
  reason: { why: 'ambiguous' },
  probe: { next: 'fresh' },
  forecast: { A: 'none', B: 'all', C: 'half' },
  verify: { angle: '90', revision: 'distinct', evidence: 'phase' },
  swap: { flipped: '1', cause: 'limited' },
  diagnose: { design: 'ZX_right', expect: 'one-half' },
  debrief: {},
  transfer: { limit: 'no', example: 'anti', test: 'XX', psi: 'all', mix: 'half' },
}
export function fill(a, input) {
  const step = current(a)
  for (const [key, value] of Object.entries(input)) {
    if (key === 'evidence' && a.mode === 'quick') continue
    const after = changed(a, key, value)
    assert.equal(after.draft[key], value, step + ' → ' + key + '=' + value)
    a = after
  }
  assert.ok(ready(a), step + ' ready')
  return submit(a, step)
}
export function simulate(mode = 'full', overrides = {}, until = 'summary') {
  let a = fresh(mode)
  while (current(a) !== until) {
    const step = current(a)
    assert.notEqual(step, 'summary', 'unreachable step ' + until)
    a = fill(a, overrides[step] ?? gold[step])
  }
  return a
}
export function combinations(fields) {
  return fields.reduce(
    (rows, q) => rows.flatMap((row) => q.options.map(([code]) => ({ ...row, [q.key]: code }))),
    [{}],
  )
}
