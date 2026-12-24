import { bare, compileDirect, nativeCode, verify } from './compiler.ts'
import { feed, hiddenSign } from './probes.ts'
import { beat, score as makeScore, type Basis } from './score.ts'

export const signSchedule = [
  ['00', 'ZZ'],
  ['11', 'ZZ'],
  ['01', 'ZZ'],
  ['10', 'ZZ'],
  ['0+', 'ZZ'],
  ['0+', 'XX'],
] as const
export const signDevices = ['tianyan_sw', 'tianyan176'] as const
export type SignDevice = (typeof signDevices)[number]
export function signCircuits(backend: SignDevice) {
  if (!signDevices.includes(backend)) throw Error('翻转实验设备不符。')
  const path = backend === 'tianyan_sw' ? [0, 1] : [20, 26]
  return signSchedule.flatMap(([input, axis], j) =>
    (j % 2 ? (['B', 'A'] as const) : (['A', 'B'] as const)).map((side) => {
      const base = side === 'A' ? hiddenSign.a : hiddenSign.b
      const score = { ...feed(base, input)!, axes: [axis[1], axis[0]] as Basis[] }
      const program = bare(verify(score, compileDirect(score)))
      return {
        input,
        axis,
        side,
        backend,
        path,
        score,
        program,
        qcis: nativeCode(program, path),
        shots: 512,
      }
    }),
  )
}

// Follow-up controls use the very same excitation prelude and inverse
// target rotations. Q0 receives an explicit cancelling pair on zero inputs
// to keep both wires present even when there is no entangling operation.
export const controlsOrder = ['01', '10', '00', '11'] as const
export const signControls = ['read', 'round', 'linked'] as const
export function signChecks(backend: SignDevice) {
  if (!signDevices.includes(backend)) throw Error('翻转实验设备不符。')
  const path = backend === 'tianyan_sw' ? [0, 1] : [20, 26]
  return controlsOrder.flatMap((input, k) => {
    const start =
      input[1] === '1' ? [beat('X', 0, 0)] : [beat('RY', 0, 0, -1, 90), beat('RY', 0, 1, -1, -90)]
    if (input[0] === '1') start.push(beat('X', 1, 0))
    return signControls.map((_, j) => {
      const side = signControls[(j + k) % 3]
      const gates = [...start]
      if (side !== 'read') {
        gates.push(beat('RY', 1, 2, -1, -90))
        if (side === 'linked') gates.push(beat('CZ', 0, 3, 1))
        gates.push(beat('RY', 1, 4, -1, 90))
      }
      const score = makeScore(2, gates)
      const program = bare(verify(score, compileDirect(score)))
      return {
        input,
        axis: 'ZZ' as const,
        side,
        backend,
        path,
        score,
        program,
        qcis: nativeCode(program, path),
        shots: 512,
      }
    })
  })
}
