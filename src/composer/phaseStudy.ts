import { beat, score } from './score.ts'
import { inspectBasis, rankReadouts } from './distinguish.ts'
import { compileDirect, identity, nativeCode, verify } from './compiler.ts'

export const phaseAxes = ['ZZZ', 'YXX'] as const
export const phaseBackends = ['tianyan_sw', 'tianyan176'] as const
export type StudyAxis = (typeof phaseAxes)[number]
export type StudyDevice = (typeof phaseBackends)[number]
export const phaseShots = 1024
const prepare = (sign: number) =>
  score(3, [
    beat('RY', 0, 0, -1, (Math.acos(0.4) * 180) / Math.PI),
    beat('RZ', 0, 1, -1, sign * 90),
    beat('CX', 0, 2, 1),
    beat('CX', 1, 3, 2),
    beat('X', 0, 4),
  ])
export const phasePlan = rankReadouts(prepare(1), prepare(-1))

// Interleave the branches and reverse their order in the second comparison.
// Choose the measurement and decision rule before reading any device counts.
export const sequence = [
  { axis: 'ZZZ', branch: 'A' },
  { axis: 'YXX', branch: 'B' },
  { axis: 'YXX', branch: 'A' },
  { axis: 'ZZZ', branch: 'B' },
] as const

export function phasePrograms(backend: StudyDevice) {
  const path = backend === 'tianyan176' ? [13, 20, 26] : identity(3)
  return sequence.map(({ axis, branch }) => {
    const exp = inspectBasis(phasePlan, axis)
    const score = branch === 'A' ? exp.a : exp.b
    const program = compileDirect(score)
    verify(score, program)
    return {
      axis,
      branch,
      score,
      program,
      path,
      backend,
      shots: phaseShots,
      qcis: nativeCode(program, path),
    }
  })
}

// Third path was added only after the second had no completed circuits.
// It is a separate exploratory run with a non-monotone physical mapping.
export const probePaths = [
  [13, 20, 26],
  [8, 14, 21],
  [56, 62, 57],
] as const
export const probeShots = 512

// Diagnostic follow-up. The two ways of preparing each deterministic
// word have identical ideal Z outcomes, with different native gate lists.
export function probePrograms(track: 0 | 1 | 2) {
  const path = [...probePaths[track]]
  const backend = 'tianyan176' as const
  const cases = [
    { branch: 'direct001', notes: [beat('X', 0, 0)] },
    { branch: 'linked001', notes: [beat('CX', 0, 2, 1), beat('CX', 1, 3, 2), beat('X', 0, 4)] },
    {
      branch: 'linked110',
      notes: [beat('X', 0, 0), beat('CX', 0, 2, 1), beat('CX', 1, 3, 2), beat('X', 0, 4)],
    },
    { branch: 'direct110', notes: [beat('X', 1, 0), beat('X', 2, 0)] },
  ]
  const controls = cases.map(({ branch, notes }) => {
    const s = score(3, notes)
    const program = compileDirect(s)
    verify(s, program)
    return {
      axis: 'ZZZ' as const,
      branch,
      score: s,
      program,
      path,
      backend,
      shots: probeShots,
      qcis: nativeCode(program, path),
    }
  })
  const pairs = phasePrograms(backend).map((v) => ({
    ...v,
    shots: probeShots,
    path,
    qcis: nativeCode(v.program, path),
  }))
  return [...controls, ...pairs]
}
