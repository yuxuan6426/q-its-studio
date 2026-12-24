// The stabilizer simulator takes Clifford instructions, not the native
// half-pulses accepted by the state-vector and tensor-network simulators.
const pulses: Record<string, string> = {
  X2P: 'HSH',
  X2M: 'HSSSH',
  Y2P: 'SSH',
  Y2M: 'HSS',
}
export const stabilizerLimit = 320
export type Converted = { ok: true; text: string } | { ok: false; reason: string }
export function convertCircuit(backend: string, native: string): Converted {
  if (backend !== 'tianyan_s') return { ok: true, text: native }
  const lines: string[] = [],
    measured: string[] = []
  const invalid = { ok: false, reason: '无法转换为稳定子指令。可改用全振幅或张量网络。' } as const
  for (const line of native.split('\n')) {
    if (/^M Q[0-5]$/.test(line)) {
      measured.push(line)
      continue
    }
    if (measured.length) return invalid
    if (/^CZ Q[0-5] Q[0-5]$/.test(line)) {
      lines.push(line)
      continue
    }
    const [gate, wire, angle, extra] = line.split(' ')
    if (!/^Q[0-5]$/.test(wire) || extra !== undefined) return invalid
    let symbols
    if (gate === 'RZ') {
      const rotation = Number(angle)
      const turns = Math.round(rotation / (Math.PI / 2))
      if (!Number.isFinite(rotation) || Math.abs(rotation - (turns * Math.PI) / 2) > 1e-11)
        return {
          ok: false,
          reason: '这条线路含非 90° 整数倍的旋转，不能交给稳定子。可选全振幅或张量网络，角度将保持不变。',
        }
      // A whole turn can be the only instruction on an otherwise idle wire.
      symbols = 'S'.repeat(((turns % 4) + 4) % 4) || 'HH'
    } else {
      if (!Object.hasOwn(pulses, gate) || angle !== undefined) return invalid
      symbols = pulses[gate]
    }
    for (const op of symbols) lines.push(op + ' ' + wire)
  }
  if (!measured.length || !lines.length) return invalid
  if (lines.length > stabilizerLimit)
    return { ok: false, reason: '展开后超过 320 个稳定子门。请简化线路，或选择全振幅或张量网络。' }
  return { ok: true, text: [...lines, ...measured].join('\n') }
}

export function submittedCode(backend: string, native: string) {
  const converted = convertCircuit(backend, native)
  if (!converted.ok) throw Error(converted.reason)
  return converted.text
}

export function pollDelay(at: string, normal: number, now = Date.now()) {
  const elapsed = now - Date.parse(at)
  return elapsed >= 1800000 ? 60000 : elapsed >= 600000 ? 30000 : elapsed >= 60000 ? 10000 : normal
}
