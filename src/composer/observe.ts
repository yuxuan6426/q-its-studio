import { axisName, validScore, word, type Basis, type Score } from './score.ts'
import { probabilities, state } from './wave.ts'

export type Probe = {
  kind: 'distribution' | 'event' | 'pauli'
  axes: Basis[]
  title: string
  detail: string
  // Each logical readout contributes 0/1 for a probability or ±1 for an
  // expectation. A distribution query has no scalar event.
  values: number[]
}
export type Observation = Probe & { p: number[]; value: number | null; summary: string }
const axesName = (a: Basis[]) => [...a].reverse().join('')
const pc = (v: number) => Number((100 * v).toFixed(6)) + '%'
const sign = (n: number) => (n > 1e-10 ? '+' : '')
const exact = (n: number) => sign(n) + Number(n.toFixed(8))
const clean = (x: number) =>
  Math.abs(x) < 1e-13 ? 0 : Math.abs(1 - x) < 1e-13 ? 1 : Math.abs(-1 - x) < 1e-13 ? -1 : x
const basis = (x: string): x is Basis => x === 'X' || x === 'Y' || x === 'Z'
const codes = (s: string) => s.split('').reverse()
const full = (s: Score, b: string) => {
  const names = b.length === 1 ? Array(s.n).fill(b) : codes(b)
  return names.length === s.n && names.every(basis) ? (names as Basis[]) : null
}

export function projection(
  s: Score,
  axes: Basis[],
  title: string,
  event?: (x: number) => number,
  detail = '',
  mean = false,
): Observation {
  if (!validScore(s) || axes.length !== s.n || ![...axes].every(basis))
    throw Error('先补全门序并确认测量方向。')
  const p = probabilities(state({ ...s, axes }))
  const values = event ? p.map((_, i) => event(i)) : []
  if (!values.every((v) => (mean ? v === 1 || v === -1 : v === 0 || v === 1)))
    throw Error('请检查测量权重。')
  const value = event ? clean(values.reduce((a, x, i) => a + p[i] * x, 0)) : null
  const items = p
    .map((v, i) => ({ v, i }))
    .filter((x) => x.v > 1e-10)
    .sort((a, b) => (Math.abs(a.v - b.v) < 1e-12 ? a.i - b.i : b.v - a.v))
  const uniform = items.every((t) => Math.abs(t.v - items[0].v) < 1e-10)
  const preview = items
    .slice(0, 4)
    .map((t) => word(t.i, s.n) + (uniform ? '' : ' ' + pc(t.v)))
    .join('、')
  const sum =
    preview +
    (items.length > 4 ? ' 等 ' + items.length + ' 项' : '') +
    (uniform ? '，每项 ' + pc(items[0].v) : '')
  return {
    kind: mean ? 'pauli' : event ? 'event' : 'distribution',
    axes,
    title,
    detail,
    values,
    p,
    value,
    summary: value === null ? sum : mean ? String(exact(value)) : pc(value),
  }
}
export function estimate(obs: Observation, counts: number[]) {
  const total = counts.reduce((a, b) => a + b, 0)
  if (
    counts.length !== obs.p.length ||
    !counts.every((x) => Number.isSafeInteger(x) && x >= 0) ||
    !Number.isSafeInteger(total) ||
    total < 1
  )
    throw Error('采样与谱面不符。')
  if (obs.kind === 'distribution') return null
  const tally = counts.reduce((a, x, i) => a + x * obs.values[i], 0)
  return {
    tally,
    total,
    value: tally / total,
    positive: obs.kind === 'pauli' ? (total + tally) / 2 : tally,
    text: obs.kind === 'pauli' ? String(exact(tally / total)) : pc(tally / total),
  }
}

// Use the conventional left-to-right Pauli string Q(n-1)...Q0. "I"
// means that the wire is marginalized, so its original axis can stay.
export function product(s: Score, pauli: string) {
  if (pauli.length !== s.n || !/^[IXYZ]+$/.test(pauli)) throw Error('请按从高位到 Q0 给出一条泡利串。')
  const requested = codes(pauli),
    axes = s.axes.map((a, i) => (requested[i] === 'I' ? a : (requested[i] as Basis)))
  const active = axes.flatMap((x, i) => (requested[i] === 'I' ? [] : [{ x, i }]))
  const rule = active.map((a) => 'Q' + a.i + ' 测 ' + a.x).join('，') || '全部轨道取恒等'
  const signAt = (k: number) => active.reduce((a, { i }) => a * ((k >> i) & 1 ? -1 : 1), 1)
  return projection(
    s,
    axes,
    '⟨' + pauli + '⟩',
    signAt,
    rule + '。0 记 +1，1 记 −1。每次把选中轨的符号相乘后取平均。',
    true,
  )
}

function namedProducts(request: string, s: Score, wires: number[]) {
  const n = s.n,
    axes = Array<string>(n).fill('I')
  const local = /Q(\d+)(?:上|的)?(?:测量|读出|测|用|取|按|为|:|=){0,5}([XYZ])(?:基|轴)?/g
  const perWire = [...request.matchAll(local)]
  if (perWire.length === wires.length && wires.length) {
    if (/[IXYZ]/.test(request.replace(local, '').replace(/PAULI/g, ''))) return null
    perWire.forEach((m) => (axes[+m[1]] = m[2]))
    return product(s, axes.reverse().join(''))
  }
  const labels = [...request.replace(/PAULI/g, '').matchAll(/(?:^|[^A-Z])([XYZI]{1,6})(?![A-Z])/g)]
  if (labels.length !== 1) return null
  const mark = labels[0][1]
  if (!wires.length) return mark.length === n ? product(s, mark) : null
  if (mark.length !== wires.length && mark.length !== 1) return null
  wires.forEach((q, j) => (axes[q] = mark[mark.length === 1 ? 0 : j]))
  return product(s, axes.reverse().join(''))
}

function basisOf(request: string, s: Score, wires: number[]): Basis[] | null {
  const raw = [...request.matchAll(/(?:^|[^A-Z])([XYZ]{1,6})(?![A-Z])/g)]
  if (!raw.length) return [...s.axes]
  if (raw.length !== 1) return null
  const mark = raw[0][1]
  if (wires.length && !/(?:全部|所有|全体|全)(?:测量|测|用|按|读出|取|改测)+[XYZ]/.test(request)) {
    if (mark.length !== 1) return null
    return s.axes.map((b, q) => (wires.includes(q) ? (mark as Basis) : b))
  }
  return full(s, mark)
}

// Match a closed vocabulary before attaching a numerical card. A question
// about a changed circuit, earlier beat, noisy experiment or postselection
// must not accidentally be evaluated against the current pure state.
const vocabulary = [
  '大概 大约 约 只 问 一下 均 跟 串 哪几个 可能 输出 这些 仅 三者 这三者 两者 二者 这两者 更多 给我 看看 不改 求 算下 算出 告诉我 吧 有多高 能帮我 可以帮我 可以 能 帮忙 帮我 请问 问一下 能否 能不能 求一下 给出 求出 请 算一下 算算 计算 算 求 想知道 告诉我 能告诉我 看一下 查看 查询',
  '现在 目前 当前 这个 这一 这条 这份 这张 现有 最终 最后 此时 理想 理想值 理想上 理论 理论值 理论上 情况下 情况',
  '作品 电路 线路 谱面 系统 量子态 状态 读出方向 方向 测量基 读出基 基底 量子比特 位串 比特串 比特 轨道',
  '所有 全部 全体 每一 全 都 每条 两位 两个 各 统一 同时 分别 如果 假如 使用 采用 改测 测量 读数 读到 读出 读为 读',
  '测到 测出 测得 测 抽到 概率分布 概率 几率 机会 可能性 占比 分布 同值率 异值率 相同 相反 不同 同值 异值',
  '平均值 期望值 期望 关联值 关联 相关性 相关函数 泡利串 泡利 奇校验 偶校验 偶数 奇数 结果 得到 出现 看到 亮起 会亮 亮 输出',
  '多少 怎样 怎么 什么 多大 哪些 哪几 几种 如何 和 与 及 用 按 轴 基 下 在 上 位 轨 的 是 有 为 为几 会 等于 到 时 若 个 那么 呢 吗 含 看 我 想 后',
]
  .join(' ')
  .split(' ')
const terms = new Map<string, string[]>()
for (const token of vocabulary) terms.set(token[0], [...(terms.get(token[0]) ?? []), token])

function directQuestion(q: string) {
  if (
    !/[?？]$|多少|怎样|怎么|什么|几种|多大|哪些|哪几|结果如何|分布如何|能否算|求一下|给出|帮我算|计算|^求|看一下|我想看|告诉我|算下|算出|算算|有多高|[吗呢]$/.test(
      q,
    )
  )
    return false
  const left = q.replace(/Q\d+|[IXYZ]{1,6}|[01]{1,6}|PAULI|[.,，。;:!?、()〈〉<>⟨⟩|=]/g, '')
  // Accept a complete segmentation, e.g. “测 X 出现” should not be
  // consumed greedily as “测出” followed by a stray “现”.
  const at = new Uint8Array(left.length + 1)
  at[0] = 1
  for (let i = 0; i < left.length; i++)
    if (at[i]) {
      for (const token of terms.get(left[i]) ?? [])
        if (left.startsWith(token, i)) at[i + token.length] = 1
    }
  return !!at[left.length]
}

// Only resolve explicit questions about a single ideal circuit. No attempt
// is made to infer counts, hardware quality or a new preparation from them.
export function observe(s: Score, question: string): Observation | null {
  if (!validScore(s) || typeof question !== 'string' || question.length > 480) return null
  const q = question
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s/g, '')
    .replace(/⊗/g, '')
    .replace(/P\(([01]{1,6})\)/g, '读到$1的概率')
    .replace(/均值/g, '期望值')
    .replace(/一样/g, '相同')
    .replace(
      /^(?:保持原变换,)?(?:只|仅)修改读出为([XYZ]{1,6}),(?=.+(?:概率|分布|期望|关联).*[?]$)/,
      '按$1读出,',
    )
  if (!directQuestion(q) || /测量后再|先测|后测|[奇偶]数(?:个0|位|轨)|0的个数|两次|同一份/.test(q))
    return null
  if (
    /[01](?:时|下|以后|后|的情况下)|(?:若|如果|假如|当)Q\d+(?:为|是|=|读到|测到)|[01],(?:其余|剩下|概率|分布|这|结果|测量)/.test(
      q,
    )
  )
    return null
  const extra = q.replace(/Q\d+/g, '')
  const wires = [...q.matchAll(/Q(\d+)/g)].map((m) => +m[1])
  if (new Set(wires).size !== wires.length || wires.some((w) => w >= s.n)) return null
  const n = s.n
  if (
    /关联|相关性|相关函数|期望|平均值|泡利|PAULI|⟨|<[IXYZ]+>/.test(q) ||
    /^(?:求|求一下|计算)[IXYZ]+[?。]?$/.test(q)
  ) {
    if (/概率|几率|占比|同值率/.test(q) || /\d/.test(extra)) return null
    return namedProducts(q, s, wires)
  }
  if (/I/.test(q) || (/分布/.test(q) && /\d/.test(extra))) return null
  const axes = basisOf(q, s, wires)
  if (!axes) return null
  const tag = axesName(axes) + ' 读出'
  if (/同值|相同|异值|不同|相反/.test(q) && /(?:概率|几率|同值率|异值率|占比)/.test(q)) {
    if (/\d/.test(extra)) return null
    if (!wires.length && n === 2) wires.push(0, 1)
    if (wires.length !== 2 || (/不同|异值|相反/.test(q) && /同值|相同/.test(q))) return null
    const [a, b] = wires,
      negative = /异值|不同|相反/.test(q)
    return projection(
      s,
      axes,
      'Q' + a + ' 与 Q' + b + (negative ? ' 不同' : ' 相同'),
      (i) => +((((i >> a) ^ (i >> b)) & 1) === Number(negative)),
      tag + '，忽略其余轨道的读数。',
    )
  }
  if (/偶数|奇数|偶校验|奇校验/.test(q) && /概率|占比|几率/.test(q) && !wires.length) {
    if (/\d/.test(extra.replace(/个1|1的个数/g, ''))) return null
    const bit = /奇/.test(q) ? 1 : 0
    if (!/(?:[奇偶]数个1|[奇偶]校验|1的个数(?:为|是)?[奇偶]数)/.test(q) || /奇.*偶|偶.*奇/.test(q))
      return null
    return projection(
      s,
      axes,
      '含' + (bit ? '奇数' : '偶数') + '个 1 的概率',
      (i) => +(word(i, n).split('1').length % 2 !== bit),
      tag + '，统计整个位串。',
    )
  }
  const bits = [...q.replace(/Q\d+/g, 'Q').matchAll(/(?:^|[^\d.])([01]{1,6})(?![\d.%])/g)].map(
    (m) => m[1],
  )
  if (bits.length === 1 && /概率|占比|几率|机会|可能性/.test(q)) {
    const b = bits[0]
    if (wires.length === 1 && b.length === 1) {
      const wire = wires[0]
      return projection(
        s,
        axes,
        'Q' + wire + ' 读到 ' + b,
        (i) => +(((i >> wire) & 1) === +b),
        tag + '，合并其余位的全部结果。',
      )
    }
    if (!wires.length && b.length === n)
      return projection(
        s,
        axes,
        '读到 ' + b + ' 的概率',
        (i) => +(i === parseInt(b, 2)),
        tag + '，最右一位是 Q0。',
      )
  }
  if (
    !wires.length &&
    !bits.length &&
    /(?:分布|会读到|读出什么|亮起|测得什么|得到什么|看到什么|哪些读数|哪些位串|出现哪些|出现什么|会亮|哪些结果|输出是什么)/.test(
      q,
    )
  ) {
    return projection(
      s,
      axes,
      tag,
      undefined,
      axesName(axes) === axisName(s) ? '按当前谱面的末端方向计算。' : '更换读出时需要重新制备。',
    )
  }
  return null
}

// A missing wire must not silently become an identity operation. Offer an
// example they can ask, without changing the score or fabricating a number.
export function clarifyObservation(s: Score, question: string) {
  if (!validScore(s) || typeof question !== 'string' || question.length > 480) return ''
  const q = question
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s/g, '')
    .replace(/⊗/g, '')
    .replace(/均值/g, '期望值')
  if (!directQuestion(q) || !/(期望|平均值|关联|相关性|概率|分布|泡利|同值率|异值率)/.test(q)) return ''
  const wires = [...q.matchAll(/Q(\d+)/g)].map((m) => +m[1])
  const outside = wires.find((w) => w >= s.n)
  if (outside !== undefined)
    return (
      '这版有 ' +
      s.n +
      ' 轨，' +
      (s.n === 1 ? '只能选 Q0' : '可选 Q0 到 Q' + (s.n - 1)) +
      '。Q' +
      outside +
      ' 超出范围。请先指明要测哪一轨。'
    )
  if (new Set(wires).size !== wires.length)
    return '提问里有重复的轨号。要看两轨关联，请分别写出两条不同的轨道。'
  const symbols = [...q.replace(/PAULI/g, '').matchAll(/(?:^|[^A-Z])([IXYZ]+)(?![A-Z])/g)]
  if (symbols.length !== 1 || !/期望|平均值|关联|相关性|泡利/.test(q)) return ''
  const mark = symbols[0][1]
  if (wires.length) {
    if (mark.length !== 1 && mark.length !== wires.length)
      return (
        '你点名了 ' +
        wires.length +
        ' 轨，却写了 ' +
        mark.length +
        ' 个方向。请为每轨各写一个方向，或只写一个共用方向。'
      )
    return ''
  }
  if (mark.length !== s.n) {
    const example = s.n === 1 ? 'Z' : 'Z' + 'I'.repeat(s.n - 2) + 'Z'
    return (
      '这版有 ' +
      s.n +
      ' 轨。请按从 Q' +
      (s.n - 1) +
      ' 到 Q0 的顺序写满 ' +
      s.n +
      ' 个符号，忽略的轨道用 I 占位。例如“' +
      example +
      ' 的均值是多少？”'
    )
  }
  return ''
}
