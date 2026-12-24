import {
  beat,
  blank,
  controls,
  fitSteps,
  linked,
  maxEvents,
  maxSteps,
  maxWires,
  ordered,
  pending,
  rotary,
  score,
  symbols,
  touches,
  validScore,
  type Basis,
  type Note,
  type Score,
  type SymbolName,
} from './score.ts'
import { readings } from './wave.ts'
const fmt = (n: number) => String(n)
const angle = (deg: number) =>
  ((deg * Math.PI) / 180).toFixed(16).replace(/0+$/, '').replace(/\.$/, '') || '0'
const axes = (s: Score) => s.axes.map((v, i) => 'Q' + i + ' ' + v)
export function textScore(s: Score) {
  return [
    'WIRES ' + s.n,
    'STEPS ' + s.steps,
    ...ordered(s.notes).map(
      (g) =>
        '@' +
        (g.at + 1) +
        ' ' +
        g.op +
        ' Q' +
        g.q +
        (linked(g.op) ? (pending(g) ? ' ?' : ' Q' + g.to) : '') +
        (rotary(g.op) ? ' ' + fmt(g.deg) + '°' : ''),
    ),
    ...axes(s).map((x) => 'READ ' + x),
  ].join('\n')
}
export function qasm(s: Score, measured = true) {
  if (!validScore(s)) throw Error('请先补全线路。')
  const lines = ['OPENQASM 2.0;', 'include "qelib1.inc";', 'qreg q[' + s.n + '];']
  if (measured) lines.push('creg c[' + s.n + '];')
  for (const g of [...ordered(s.notes), ...readings(s)]) {
    let op = g.op.toLowerCase()
    if (g.op === 'CP') op = 'cu1'
    if (rotary(g.op)) op += '(' + angle(g.deg) + ')'
    if (g.op === 'SX' || g.op === 'SXDG') op = 'rx(' + (g.op === 'SX' ? '' : '-') + 'pi/2)'
    if (g.op === 'SWAP') {
      for (const [a, b] of [
        [g.q, g.to],
        [g.to, g.q],
        [g.q, g.to],
      ])
        lines.push('cx q[' + a + '],q[' + b + '];')
      continue
    }
    lines.push(
      op +
        ' ' +
        controls(g)
          .map((q) => 'q[' + q + ']')
          .join(',') +
        ';',
    )
  }
  if (measured) {
    lines.push('measure q -> c;')
    // Metadata cannot override the executable instructions. It only restores
    // timing and composite gates if regeneration below matches every statement.
    lines.push(
      '// QITS-SCORE 1',
      ...textScore(s)
        .split('\n')
        .map((x) => '// | ' + x),
    )
  }
  return lines.join('\n')
}
function degrees(text: string, radians = false) {
  const s = text.toLowerCase().replace(/\s/g, '').replace('π', 'pi')
  const match =
    /^([+-]?)(?:(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d{1,2}))?)?(\*?pi)?(?:\/(\d+(?:\.\d*)?|\.\d+))?(°|deg|rad)?$/.exec(
      s,
    )
  if (!match || (!match[2] && !match[4]) || (match[4] === '*pi' && !match[2]) || (match[4] && match[6]))
    throw Error('角度可用 90、-45° 或 pi/2。')
  let x =
    (Number(match[2] ?? 1) * (match[1] === '-' ? -1 : 1) * Math.pow(10, Number(match[3] ?? 0))) /
    Number(match[5] ?? 1)
  if (match[4]) x *= 180
  else if (match[6] === 'rad' || (!match[6] && radians)) x *= 180 / Math.PI
  if (!Number.isFinite(x) || Math.abs(x) > 720.0000001) throw Error('角度须在 ±720° 内。')
  return radians || match[4] || match[6] === 'rad' ? Number(x.toFixed(12)) : x
}
function parseText(source: string, base: number, qasmMode: boolean) {
  let n = base,
    declared = 0,
    steps = 0,
    next = 0,
    seenRead = false,
    hasRegister = false,
    measured = false
  const bases = blank(maxWires).axes,
    notes: Note[] = []
  const lines = source
    .replace(/\/\/[^\n]*|#[^\n]*/g, '')
    .replaceAll(';', '\n')
    .split('\n')
  for (const [index, line] of lines.entries()) {
    const raw = line.trim()
    if (!raw) continue
    try {
      const axes = /^READ\s+Q?(\d+)\s+([XYZ])$/i.exec(raw)
      if (!qasmMode && axes) {
        const q = Number(axes[1])
        if (q >= maxWires) throw Error('轨道超出范围。')
        n = Math.max(n, q + 1)
        bases[q] = axes[2].toUpperCase() as Basis
        seenRead = true
        continue
      }
      if (qasmMode) {
        if (/^OPENQASM\s+2\.0$/i.test(raw) || /^include\s+"qelib1\.inc"$/i.test(raw)) continue
        const reg = /^creg\s+c\[(\d+)\]$/i.exec(raw)
        if (reg && +reg[1] === declared && declared && !hasRegister && !measured) {
          hasRegister = true
          continue
        }
        if (/^measure\s+q\s*->\s*c$/i.test(raw) && hasRegister && !measured) {
          measured = true
          seenRead = true
          continue
        }
      }
      if (seenRead) throw Error('读出必须放在制备门之后。')
      const w = (qasmMode ? /^qreg\s+q\[(\d+)\]$/i : /^WIRES\s+(\d+)$/i).exec(raw)
      if (w) {
        if (notes.length || declared || +w[1] < 1 || +w[1] > maxWires)
          throw Error('开头只声明一次轨道数，支持 1 到 6。')
        n = declared = Number(w[1])
        continue
      }
      const length = /^STEPS\s+(\d+)$/i.exec(raw)
      if (!qasmMode && length) {
        if (steps || +length[1] > maxSteps || +length[1] < 1) throw Error('请指定 1 到 64 拍。')
        steps = Number(length[1])
        continue
      }
      let op: string,
        q: number,
        to = -1,
        deg = 0,
        at = next
      if (qasmMode) {
        if (!declared) throw Error('先写 qreg q[n]。')
        const m = /^([A-Za-z0-9]+)(?:\s*\(([^()]+)\))?\s+q\[(\d+)\](?:\s*,\s*q\[(\d+)\])?$/i.exec(raw)
        if (!m) throw Error('仅支持标准门、单个寄存器 q 和末尾整体读出。')
        op = m[1].toUpperCase()
        q = +m[3]
        if (op === 'CU1') op = 'CP'
        if (m[4]) to = +m[4]
        if (rotary(op) !== !!m[2] || linked(op) !== to >= 0) throw Error('请检查参数数量。')
        if (m[2]) deg = degrees(m[2], true)
      } else {
        const m = /^(?:@(\d+)\s+)?([A-Za-z]+)(?:\(([^()]+)\))?\s+Q?(\d+)(.*)$/i.exec(raw)
        if (!m) throw Error('示例为 H Q0、CX Q0 Q1、RZ Q1 90°。')
        if (m[1]) at = Number(m[1]) - 1
        op = m[2].toUpperCase()
        q = Number(m[4])
        if (op === 'CNOT') op = 'CX'
        let tail = m[5].replace(/^\s*(?:,|->|→)?\s*/, '')
        if (linked(op)) {
          const k = /^(?:Q?(\d+)|\?)(?:\s+|$)/i.exec(tail)
          if (k) {
            to = k[1] ? Number(k[1]) : -1
            tail = tail.slice(k[0].length).trim()
          } else if (tail) throw Error('请写目标轨道或 ?。')
        }
        if ((m[3] && tail) || rotary(op) !== !!(m[3] || tail)) throw Error('请检查角度参数。')
        if (rotary(op)) deg = degrees(m[3] || tail)
      }
      if (!symbols.includes(op as SymbolName)) throw Error('没有这个门，请查看支持列表。')
      if (to === q || q >= maxWires || to >= maxWires) throw Error('请使用不同的轨道，编号为 0 到 5。')
      if (at < 0 || at >= maxSteps || notes.length >= maxEvents) throw Error('最多 64 拍，64 个门。')
      n = Math.max(n, q + 1, to + 1)
      const note = beat(op as SymbolName, q, at, to, deg)
      if (notes.some((v) => v.at === at && touches(v, note)))
        throw Error('同一拍的轨道或连线重叠，请换一拍。')
      notes.push(note)
      next = at + 1
    } catch (e) {
      throw Error(
        (qasmMode ? '指令附近' : '第 ' + (index + 1) + ' 行') +
          '「' +
          raw.slice(0, 40) +
          '」' +
          (e as Error).message,
      )
    }
  }
  if (declared && n > declared) throw Error('有门使用了未声明的轨道。请调整轨道数。')
  if (qasmMode && !declared) throw Error('需要声明 qreg q[n]。')
  const result = score(
    n,
    notes,
    bases.slice(0, n),
    steps ? Math.max(steps, 1 + Math.max(-1, ...notes.map((t) => t.at))) : fitSteps(notes),
  )
  if (!validScore(result, true)) throw Error('线路内容无效。')
  return result
}
export function readText(source: string, base = 1) {
  if (typeof source !== 'string' || source.length > 12000 || !source.trim())
    throw Error('文本长度须在 1 到 12000 字内。')
  const qa = /^\s*OPENQASM\b/im.test(source)
  if (qa && source.includes('// QITS-SCORE 1')) {
    const meta = source
      .split(/\r?\n/)
      .filter((line) => line.startsWith('// | '))
      .map((line) => line.slice(5))
      .join('\n')
    const code = (s: string) =>
      s
        .replace(/\r\n?/g, '\n')
        .replace(/\/\/[^\n]*/g, '')
        .trim()
    try {
      const original = parseText(meta, 1, false)
      if (code(qasm(original)) === code(source)) return original
    } catch {
      /* Ordinary QASM still goes through strict input validation. */
    }
  }
  return parseText(source, base, qa)
}
