import { compile, exact, integer, shotsList } from './engine.ts'
import { id, validSpec, validTrial, type JobSpec, type Trial } from './runs.ts'
import {
  bare,
  measured,
  nativeCode,
  outputs,
  validPath,
  verify,
  type Verified,
} from '../composer/compiler.ts'
import { validScore } from '../composer/score.ts'
import {
  validRecord,
  validRun,
  verifiedRun,
  type RecordRun,
  type RunRequest,
} from '../composer/records.ts'

export type Request = RunRequest | JobSpec
export type Ticket<T extends Request = Request> = { savedAt: string; request: T }
export const keepTickets = 8
export type Table = { columns: number[]; raw: number[]; shots: number }
export const mayRecover = (error: unknown) => ['uncertain', 'missing', 'readout'].includes(String(error))
export function remember<T extends Request>(tickets: Ticket<T>[] | undefined, request: T) {
  const prev = tickets ?? []
  return [
    { request, savedAt: new Date().toISOString() },
    ...prev.filter((v) => v.request.id !== request.id),
  ].slice(0, keepTickets)
}
export function validTickets(t: unknown, score: boolean) {
  return (
    Array.isArray(t) &&
    t.length <= keepTickets &&
    t.every(
      (s) =>
        exact(s, ['savedAt', 'request']) &&
        typeof s.savedAt === 'string' &&
        s.savedAt.length === 24 &&
        Number.isFinite(Date.parse(s.savedAt)) &&
        (score
          ? validRun(s.request)
          : validSpec(s.request, false) && validPath(s.request.pair, 2, true)) &&
        (s.request as Request).backend === 'tianyan176',
    ) &&
    new Set(t.map((s) => s.request.id)).size === t.length
  )
}
export function checkRequest(input: unknown): input is Request {
  if (verifiedRun(input)) return input.backend === 'tianyan176'
  return validSpec(input, false) && input.backend === 'tianyan176' && validPath(input.pair, 2, true)
}
export function receiptInfo(task: Request) {
  const multi = 'score' in task
  const qcis = multi ? nativeCode(task.program, task.path) : compile(task.d, task.pair)
  const readout = multi ? outputs(task.program, task.path) : task.pair
  return { qcis, readout }
}
export function hasOpenRequest(task: Request, open: (Request | null | undefined)[]) {
  if (task.backend !== 'tianyan176') return false
  const { qcis, readout } = receiptInfo(task)
  return open.some((x) => {
    if (!x || x.backend !== task.backend || x.shots !== task.shots) return false
    const other = receiptInfo(x)
    return other.qcis === qcis && sameList(other.readout, readout)
  })
}
export function receipt(task: Request) {
  if (!checkRequest(task)) throw Error('只支持天衍 176 的有效提交底稿。')
  const { id: _id, ...request } = task
  const { qcis, readout } = receiptInfo(task)
  return { format: 'qits.submission.1', request, qcis, readout }
}
const sameList = (a: unknown, b: number[]) =>
  Array.isArray(a) && a.length === b.length && b.every((v, i) => a[i] === v)

export function readReceipt(input: unknown): Request {
  if (
    !exact(input, ['format', 'request', 'qcis', 'readout']) ||
    input.format !== 'qits.submission.1' ||
    !input.request ||
    typeof input.request !== 'object' ||
    Array.isArray(input.request) ||
    Object.hasOwn(input.request, 'id')
  )
    throw Error('请选择从天衍补录导出的底稿。')
  const task = { ...input.request, id: id() }
  if (!checkRequest(task)) throw Error('底稿中的运行参数或线路未通过复算。')
  const { readout, qcis } = receiptInfo(task)
  if (input.qcis !== qcis || !sameList(input.readout, readout))
    throw Error('底稿中的读出映射或 QCIS 不符。')
  return task
}
export function readCompiled(input: unknown) {
  const bad = () => Error('编译文件的门序、读出或物理路径未通过核对。')
  if (
    !exact(input, ['format', 'score', 'chosen', 'path', 'qcis', 'readout']) ||
    input.format !== 'qits.compiled.1' ||
    !validScore(input.score) ||
    !exact(input.chosen, ['engine', 'gates', 'layout', 'size', 'cz', 'depth', 'error'])
  )
    throw bad()
  const { chosen, score, path } = input
  if (!validPath(path, score.n, true) && !validPath(path, score.n, false)) throw bad()
  const program = bare(chosen as Verified)
  const checked = verify(score, program)
  if (
    chosen.size !== checked.size ||
    chosen.cz !== checked.cz ||
    chosen.depth !== checked.depth ||
    typeof chosen.error !== 'number' ||
    !Number.isFinite(chosen.error) ||
    chosen.error < 0 ||
    Math.abs(chosen.error - checked.error) > 1e-11 ||
    input.qcis !== nativeCode(program, path) ||
    !sameList(input.readout, outputs(program, path))
  )
    throw bad()
  return { score, path, chosen: checked }
}
export function fromCompiled(data: unknown, shots: number): RunRequest {
  const { score, path, chosen } = readCompiled(data)
  const request: RunRequest = {
    id: id(),
    score,
    path,
    backend: 'tianyan176',
    shots,
    program: bare(chosen),
    noise: [0, 0],
  }
  if (!checkRequest(request)) throw Error('请选择「176 真机」的含映射 JSON，并核对采样数及原生门上限。')
  return request
}
export function sameColumns(a: number[], b: number[]) {
  return sameList(measured(a), measured(b))
}
// The official workbook uses one column per physical qubit. Assign the
// least significant bit to the smallest physical number, independent of
// the sheet's column order and of any compiler permutation.
export function rawTable(rows: string[][]): Table {
  if (
    !Array.isArray(rows) ||
    !shotsList.includes(rows.length - 1) ||
    !Array.isArray(rows[0]) ||
    !integer(rows[0].length, 1, 6)
  )
    throw Error('逐次读数应有 1 至 6 列，行数须与支持的采样次数相符。')
  const columns = Array.from(rows[0], (q) => {
    if (typeof q !== 'string' || !/^Q(?:0|[1-9][0-9]?)$/.test(q) || Number(q.slice(1)) > 65)
      throw Error('原始表头应为天衍 176 上的 Q 编号。')
    return Number(q.slice(1))
  })
  const n = columns.length
  if (new Set(columns).size !== n) throw Error('物理位表头有重复或空缺。')
  const order = measured(columns)
  const place = columns.map((q) => 1 << order.indexOf(q))
  const raw = Array<number>(1 << n).fill(0)
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    if (!Array.isArray(row) || row.length !== n) throw Error('第 ' + (i + 1) + ' 行的列数与表头不符。')
    let value = 0
    for (let j = 0; j < n; j++) {
      if (row[j] === '1') value += place[j]
      else if (row[j] !== '0') throw Error('第 ' + (i + 1) + ' 行含缺失值或非二进制读数。')
    }
    raw[value]++
  }
  return { columns, raw, shots: rows.length - 1 }
}

export function recover(task: Request, table: Table): RecordRun | Trial {
  if (!checkRequest(task)) throw Error('底稿未通过重算。')
  if (task.shots !== table.shots)
    throw Error('底稿要求 ' + task.shots + ' 次，但表内有 ' + table.shots + ' 行读数。请核对任务。')
  const wires = 'score' in task ? task.path : task.pair
  if (!sameColumns(wires, table.columns)) throw Error('表头与所选线路使用的物理位不相符。请核对任务。')
  const common = { id: id(), at: new Date().toISOString(), seed: null }
  if ('score' in task) {
    const r = { ...task, ...common, raw: table.raw.slice() }
    if (validRecord(r, true)) return r
  } else {
    const r = { ...task, ...common, counts: table.raw.slice() }
    if (validTrial(r)) return r
  }
  throw Error('原始计数未通过完整性检查。')
}
