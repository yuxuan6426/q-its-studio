import { ideal, rotation, validDesign, type Design, type Bit } from '../lab/engine.ts'
import { beat, makeCompact, score, validScore, type Basis } from './score.ts'
import { probabilities, state } from './wave.ts'

// A general XZ axis is written as explicit rotations. Cardinal directions
// keep their measurement labels so changing the readout stays intuitive.
export function toRoll(d: Design) {
  if (!validDesign(d)) throw Error('双比特线路未通过检查。')
  const gates = d.gates.slice()
  const axes = [...d.axes].reverse().map((x, q): Basis => {
    if (x === 'Y') return 'Y'
    if (x === 90) return 'X'
    if (x !== 0) gates.push(...rotation(x, q as Bit))
    return 'Z'
  })
  const bits = gates.map(([op, q, deg], i) => {
    if (op === 'CZ') return beat('CZ', 0, i, 1)
    if (op === 'RZ') return beat('RZ', q, i, -1, deg)
    return beat(op.startsWith('X') ? 'RX' : 'RY', q, i, -1, op.endsWith('P') ? 90 : -90)
  })
  const next = makeCompact(score(2, bits, axes))
  const p = probabilities(state(next))
  if (!validScore(next) || !ideal(d).every((x, i) => Math.abs(x - p[i]) < 1e-9))
    throw Error('转换未通过读出校验。')
  return next
}
