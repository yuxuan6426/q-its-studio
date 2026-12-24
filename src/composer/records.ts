import { exact, profile, integer, isNoise, randomSeed, shotsList, type Noise } from '../lab/engine.ts'
import { id, isId, platforms, type Platform } from '../lab/runs.ts'
import { convertCircuit, submittedCode } from '../lab/simulators.ts'
import {
  bare,
  checkProgram,
  fromRaw,
  identity,
  maxNative,
  nativeCode,
  outputs,
  validPath,
  verify,
  type Program,
} from './compiler.ts'
import { asKey, validScore, type Score } from './score.ts'
import { distance, flipNoise, probabilities, sampleFrequencies, state, validBins } from './wave.ts'
export type RunRequest = {
  id: string
  backend: Platform
  shots: number
  noise: Noise
  score: Score
  path: number[]
  program: Program
}
export type RecordRun = RunRequest & { at: string; raw: number[]; seed: number | null }
export type PageRun = { r: RecordRun; note: string; imported: boolean }
export function validRun(raw: unknown, local = false, extra: string[] = []): raw is RunRequest {
  if (
    !exact(raw, ['id', 'backend', 'shots', 'noise', 'score', 'path', 'program', ...extra]) ||
    !isId(raw.id) ||
    !validScore(raw.score) ||
    !isNoise(raw.noise) ||
    typeof raw.backend !== 'string' ||
    !Object.hasOwn(platforms, raw.backend) ||
    typeof raw.shots !== 'number' ||
    !shotsList.includes(raw.shots)
  )
    return false
  const { backend, noise, score: s } = raw
  if (backend === 'local' ? !local : (backend === 'tianyan_swn') !== noise.some(Boolean)) return false
  if (!validPath(raw.path, s.n, backend === 'tianyan176') || !checkProgram(raw.program, s.n)) return false
  if (backend === 'tianyan_s' && !convertCircuit(backend, nativeCode(raw.program, raw.path)).ok)
    return false
  return backend === 'local' || raw.program.gates.length <= maxNative
}
export function verifiedRun(raw: unknown): raw is RunRequest {
  if (!validRun(raw)) return false
  try {
    verify(raw.score, raw.program)
    return true
  } catch {
    return false
  }
}
export function expectedBins(s: Score, noise: Noise = [0, 0], mapping?: number[]) {
  return flipNoise(
    probabilities(state(s)),
    s.n,
    noise,
    mapping?.map((q) => profile(noise, s.n)[q]),
  )
}
export function localRun(
  s: Score,
  program: Program,
  shots: number,
  noise: Noise = [0, 0],
  seed = randomSeed(),
): RecordRun {
  const result: RecordRun = {
    score: s,
    id: id(),
    backend: 'local',
    path: identity(s.n),
    noise,
    shots,
    program: bare(program),
    at: new Date().toISOString(),
    seed,
    raw: sampleFrequencies(expectedBins(s, noise), shots, seed),
  }
  if (!validRecord(result)) throw Error('本地采样记录无效。')
  return result
}
export const asLogical = (r: RecordRun) =>
  r.backend === 'local' ? r.raw : fromRaw(r.raw, r.program, r.path)
export const frequencies = (r: RecordRun) => asLogical(r).map((x) => x / r.shots)
export function description(r: RecordRun) {
  const logical = asLogical(r),
    ideal = expectedBins(r.score),
    expected = expectedBins(r.score, r.noise, r.backend === 'tianyan_swn' ? r.program.layout : undefined),
    observed = frequencies(r)
  return {
    logical,
    ideal,
    expected,
    observed,
    tv: distance(expected, observed),
    mapping: outputs(r.program, r.path),
    qcis: submittedCode(r.backend, nativeCode(r.program, r.path)),
  }
}
export function validRecord(x: unknown, deep = false): x is RecordRun {
  if (!validRun(x, true, ['raw', 'seed', 'at'])) return false
  const v = x as RecordRun
  if (
    typeof v.at !== 'string' ||
    v.at.length !== 24 ||
    !Number.isFinite(Date.parse(v.at)) ||
    new Date(v.at).toISOString() !== v.at ||
    !validBins(v.raw, v.score.n, v.shots)
  )
    return false
  if (v.backend === 'local' ? !integer(v.seed, 0, 4294967295) : v.seed !== null) return false
  if (!deep) return true
  try {
    verify(v.score, v.program)
    if (
      v.seed !== null &&
      !sampleFrequencies(expectedBins(v.score, v.noise), v.shots, v.seed).every((x, i) => v.raw[i] === x)
    )
      return false
    return true
  } catch {
    return false
  }
}
export function runReport(r: RecordRun) {
  if (!validRecord(r, true)) throw Error('无法复算该记录。')
  const { id: _id, at: _at, ...entry } = r
  const a = description(r)
  return {
    format: 'qits.score.1',
    entry,
    logical: a.logical,
    qcis: a.qcis,
    mapping: a.mapping,
    order: r.backend === 'local' ? 'logical' : 'ascending-physical-lsb',
  }
}
export function parseRun(raw: unknown): RecordRun {
  if (
    !exact(raw, ['format', 'entry', 'logical', 'qcis', 'mapping', 'order']) ||
    raw.format !== 'qits.score.1' ||
    !exact(raw.entry, ['backend', 'shots', 'noise', 'score', 'path', 'program', 'raw', 'seed'])
  )
    throw Error('不是编排台实验记录。')
  const r = { ...raw.entry, id: id(), at: new Date().toISOString() }
  if (!validRecord(r, true)) throw Error('未通过门、映射、采样或等价性复核。')
  const v = runReport(r)
  if (
    v.qcis !== raw.qcis ||
    v.order !== raw.order ||
    JSON.stringify(v.logical) !== JSON.stringify(raw.logical) ||
    JSON.stringify(v.mapping) !== JSON.stringify(raw.mapping)
  )
    throw Error('映射或测量数据无法复现。')
  return r
}
export const runMatches = (r: RecordRun, s: Score) => asKey(r.score) === asKey(s)
