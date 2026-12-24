import { integer } from '../lab/engine.ts'
import {
  asNote,
  bare,
  checkProgram,
  identity,
  measured,
  nativeCode,
  outputs,
  permute,
  validPath,
  validPermutation,
  type Native,
  type Program,
  type Verified,
} from './compiler.ts'
import { apply, initial, probabilities } from './wave.ts'
import { word } from './score.ts'

export type Pulse = { gate: Native; index: number; layer: number }
export type Layer = { pulses: Pulse[]; ones: number[] }
export const nativeAxes = (p: number[]) => p.map((q) => measured(p).indexOf(q))
export function decode(raw: number, r: Program, p: number[]) {
  const n = p?.length
  if (
    !Array.isArray(p) ||
    !validPermutation(r.layout, n) ||
    (!validPath(p, n, false) && !validPath(p, n, true)) ||
    !integer(raw, 0, (1 << p.length) - 1)
  )
    throw Error('读数超出位数范围')
  const order = measured(p)
  return outputs(r, p).reduce((m, q, i) => m | (((raw >> order.indexOf(q)) & 1) << i), 0)
}
function singleFrequencies(state: Float64Array, n: number) {
  const p = probabilities(state)
  return identity(n).map((q) => p.reduce((s, v, i) => s + (i & (1 << q) ? v : 0), 0))
}
// As-soon-as-possible scheduling along each wire. Only mutually disjoint gates
// are allowed to share a layer. This is a logical schedule, not a pulse clock.
export function buildTrace(v: Verified, path: number[], input = 0) {
  const n = v.layout.length,
    width = 1 << n
  if (!integer(input, 0, width - 1) || !checkProgram(bare(v), n)) throw Error('请检查编译参数')
  const lines = nativeCode(v, path).split('\n')
  const ready = Array<number>(n).fill(0)
  const states = initial(n, input)
  const layers: Layer[] = [{ pulses: [], ones: singleFrequencies(states, n) }]
  const all = v.gates.map((gate, index) => {
    const [op, q, j] = gate
    const layer = 1 + (op === 'CZ' ? Math.max(ready[q], ready[j]) : ready[q])
    ready[q] = layer
    if (op === 'CZ') ready[j] = layer
    const pulse = { gate, index, layer }
    if (!layers[layer]) layers[layer] = { pulses: [], ones: [] }
    layers[layer].pulses.push(pulse)
    return pulse
  })
  if (v.depth !== layers.length - 1) throw Error('编译深度与分层不一致')
  for (const item of layers.slice(1)) {
    for (const pulse of item.pulses) apply(states, asNote(pulse.gate))
    item.ones = singleFrequencies(states, n)
  }
  const physical = probabilities(states),
    axis = nativeAxes(path)
  const readings = physical
    .map((p, i) => {
      const raw = permute(i, axis),
        logical = decode(raw, v, path)
      return { p, raw, logical, source: word(raw, n), target: word(logical, n) }
    })
    .sort((a, b) => a.logical - b.logical)
  return { layers, all, lines, readings }
}
export function explainNative([op, , v]: Native) {
  if (op === 'CZ') return '两位都为 1 的分量反相。单看此刻的 Z 读数，可能看不出变化。'
  if (op === 'RZ')
    return '绕 Z 轴转 ' + Number(((v * 180) / Math.PI).toFixed(5)) + '°，改变两分量的相对相位。'
  return '绕 ' + op[0] + ' 轴转 ' + (op[2] === 'P' ? '+' : '−') + '90°。'
}
