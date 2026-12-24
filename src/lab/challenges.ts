import {
  bell,
  ket,
  ideal,
  prep,
  fromKey,
  gate,
  design,
  sample,
  confuse,
  integer,
  exact,
  validDesign,
  probs,
  randomSeed,
  generator,
  labels,
  type Cells,
  type Design,
  type Axes,
  type Gate,
  type State,
} from './engine.ts'

export const bases = ['ZZ', 'XX', 'YY', 'ZX', 'XZ', 'XY', 'YX', 'ZY', 'YZ'] as const
export type Basis = (typeof bases)[number]
export const axesFor = (b: Basis): Axes =>
  b.split('').map((x) => (x === 'Z' ? 0 : x === 'X' ? 90 : 'Y')) as Axes
export type Option = { name: string; detail: string; p: (axes: Axes) => Cells }
type Mystery = {
  name: string
  goal: string
  budget: number
  shots: number
  bias: number
  options: Option[]
  debrief: string
}
const mix = (a: Cells, b: Cells): Cells => a.map((x, i) => (x + b[i]) / 2) as unknown as Cells
const phi = (angle: number, psi = false): Option => ({
  name: psi ? (angle ? 'Ψ−' : 'Ψ+') : angle === 0 ? 'Φ+' : angle === 180 ? 'Φ−' : '相位 ' + angle + '°',
  detail: psi ? '01 与 10 等幅，相位差 ' + angle + '°' : '00 与 11 等幅，相位差 ' + angle + '°',
  p: (axes) => {
    const d = bell(angle, axes)
    if (psi) d.gates.push(gate('X2P'), gate('X2P'))
    return ideal(d)
  },
})
const mixed: Option = {
  name: '经典混合',
  detail: '用公平硬币抽取 00 或 11',
  p: (a) => mix(ideal(prep('00', a)), ideal(prep('11', a))),
}
export const mysteries: Mystery[] = [
  {
    name: '辨别四种 Bell 态',
    goal: '同一个黑箱会重复制备某一种 Bell 态。找出它，同时解释为什么只换计数顺序没有帮助。',
    budget: 3,
    shots: 6,
    bias: 2,
    options: [phi(0), phi(180), phi(0, true), phi(180, true)],
    debrief: 'ZZ 区分同值和异值家族，XX 可以区分相对符号。只重复测 ZZ 无法看出正负号。',
  },
  {
    name: '藏在计数里的硬币',
    goal: '同值读数背后可能是经典硬币。有限副本下，找出哪些观察能改变候选排序。',
    budget: 4,
    shots: 5,
    bias: 4,
    options: [phi(0), mixed, phi(180)],
    debrief: '经典混合在 XX、YY 的同值率都为一半，Bell 态的两种预言相反。单次偶然的同值不能排除硬币。',
  },
  {
    name: '缺失的四分之一圈',
    goal: '黑箱在两个分量间加入未知相位。把相位的正弦和余弦分开测出来。',
    budget: 4,
    shots: 10,
    bias: 3,
    options: [phi(0), phi(90), phi(180), phi(-90)],
    debrief: 'XX 的关联量随相位的余弦变化，XY 或 YX 反映其正弦。只看余弦时，正负四分之一圈会重叠。',
  },
  {
    name: '关联消失之后',
    goal: '你收到一个简化的故障模型。比较整张计数表，别只盯着同值率。',
    budget: 3,
    shots: 9,
    bias: 5,
    options: [
      {
        name: '省略 CZ',
        detail: 'Q1 为零，Q0 为正叠加',
        p: (a) => ideal({ ...fromKey('omit.ZZ'), axes: a }),
      },
      {
        name: '重置 Q1',
        detail: 'Q1 回零，Q0 为最大混合',
        p: (a) => mix(ideal(prep('00', a)), ideal(prep('01', a))),
      },
      { name: '翻转相位后省略 CZ', detail: 'Q1 为零，Q0 为负叠加', p: (a) => ideal(prep('0-', a)) },
      phi(180),
    ],
    debrief:
      'ZX 表示左侧 Q1 测 Z，右侧 Q0 测 X。看右位的边缘分布可以区分叠加和混合。这里只区分给定假设，不能倒推真实芯片的故障。',
  },
]
export type Game = { level: number; seed: number; path: Basis[]; pick: number | null }
export const newGame = (level = 0, seed = randomSeed()): Game => ({ level, seed, path: [], pick: null })
export function validGame(x: unknown): x is Game {
  if (
    !exact(x, ['level', 'seed', 'path', 'pick']) ||
    !integer(x.level, 0, mysteries.length - 1) ||
    !integer(x.seed, 0, 4294967295) ||
    !Array.isArray(x.path)
  )
    return false
  const m = mysteries[x.level]
  return (
    x.path.length <= m.budget &&
    x.path.every((a) => bases.includes(a)) &&
    (x.pick === null || (x.path.length > 0 && integer(x.pick, 0, m.options.length - 1)))
  )
}
export const distributionFor = (m: Mystery, o: Option, b: Basis) =>
  confuse(o.p(axesFor(b)), [m.bias, m.bias])
function entropy(p: number[]) {
  return -p.reduce((s, x) => s + (x > 0 ? x * Math.log2(x) : 0), 0)
}
export function information(m: Mystery, w: number[], b: Basis) {
  const table = m.options.map((o) => distributionFor(m, o, b))
  const avg = labels.map((_, j) => w.reduce((s, x, i) => s + x * table[i][j], 0))
  return Math.max(0, entropy(avg) - w.reduce((s, x, i) => s + x * entropy([...table[i]]), 0))
}
export function play(g: Game) {
  if (!validGame(g)) throw Error('无法读取挑战')
  const m = mysteries[g.level],
    prng = generator(g.seed),
    target = Math.floor(prng() * m.options.length)
  let log = m.options.map(() => 0),
    weights = m.options.map(() => 1 / m.options.length)
  const history = g.path.map((b) => {
    const data = sample(
      distributionFor(m, m.options[target], b),
      m.shots,
      Math.floor(prng() * 4294967296),
    )
    log = log.map((old, i) => {
      const p = distributionFor(m, m.options[i], b)
      return old + data.reduce((s, n, j) => s + n * Math.log(p[j]), 0)
    })
    const raw = log.map((v) => Math.exp(v - Math.max(...log))),
      sum = raw.reduce((a, x) => a + x, 0)
    const next = raw.map((x) => x / sum),
      change = entropy(weights) - entropy(next)
    weights = next
    return { basis: b, counts: data, weights, change }
  })
  const done = g.pick !== null
  return {
    m,
    history,
    weights,
    target: done ? target : null,
    correct: g.pick === target,
    solved: g.pick === target && weights[target] >= 0.9,
    done,
    remaining: m.budget - g.path.length,
  }
}
export function observe(g: Game, b: Basis): Game {
  if (g.pick !== null || g.path.length >= mysteries[g.level].budget || !bases.includes(b)) return g
  return { ...g, path: [...g.path, b] }
}
export function decide(g: Game, pick: number) {
  if (g.pick !== null || !g.path.length || !integer(pick, 0, mysteries[g.level].options.length - 1))
    return g
  return { ...g, pick }
}
const swap = [0, 2, 1, 3],
  cx = [0, 3, 2, 1],
  rev = [0, 1, 3, 2]
export const goals = [
  {
    name: '等幅起步',
    budget: 1,
    details: '从 00 出发，让 Q1 保持 0，Q0 进入正叠加。检验相位和概率。',
    hint: '把北极绕 Y 轴向正方向转四分之一圈。',
    target: 'plus',
  },
  {
    name: '制备反相 Bell 态',
    budget: 4,
    details: '从 00 制备 (|00⟩ − |11⟩) / √2，试着只用一个双比特门。',
    hint: '先让两个比特都正叠加，CZ 写入符号，再撤销 Q1 的 Y 旋转。',
    target: 'minus',
  },
  {
    name: '把相位藏进叠加',
    budget: 5,
    details: '制备 (|00⟩ + i |11⟩) / √2。四个计数格不够确定虚部。',
    hint: '从反相 Bell 态开始，考虑怎样把 π 变为 π/2。',
    target: 'imaginary',
  },
  {
    name: '用 CZ 构造 CNOT',
    budget: 3,
    details: 'Q0 是控制位，Q1 是目标位。对任意输入工作，不能给控制分支多加负号。',
    hint: '把 Z 变成 X 需要在 Q1 上做两次方向相反的 Y 旋转。改变顺序会影响相位。',
    target: 'cx',
  },
  {
    name: '交换未知输入',
    budget: 9,
    details: '实现 SWAP，对任意输入交换 Q0 与 Q1。验证整个操作，包含各分量相位。',
    hint: '连续做三次受控非，中间那次交换控制位和目标位。',
    target: 'swap',
  },
  {
    name: '拆开 Bell 基',
    budget: 4,
    details: '先受控非（Q0 控制 Q1），再在 Q0 做 Y2M。找一条作用完全相同的四门线路。',
    hint: '相同的计算基输出概率也可能属于不同的操作。先把 CNOT 做对，再接逆向旋转。',
    target: 'decode',
  },
] as const
const H = Math.SQRT1_2
function targetState(target: string, i: number): State {
  if (target === 'plus')
    return [
      [H, 0],
      [H, 0],
      [0, 0],
      [0, 0],
    ]
  if (target === 'minus')
    return [
      [H, 0],
      [0, 0],
      [0, 0],
      [-H, 0],
    ]
  if (target === 'imaginary')
    return [
      [H, 0],
      [0, 0],
      [0, 0],
      [0, H],
    ]
  if (target === 'decode') return ket([gate('Y2M')], cx[i])
  return ket([], target === 'cx' ? cx[i] : swap[i])
}
export const cnot = (control: 0 | 1): Gate[] => [
  gate('Y2M', control === 0 ? 1 : 0),
  gate('CZ'),
  gate('Y2P', control === 0 ? 1 : 0),
]
export const permutation = (control: 0 | 1) => (control ? rev : cx)
export function grade(task: number, d: Design) {
  if (!integer(task, 0, goals.length - 1) || !validDesign(d)) throw Error('任务数据无效')
  const g = goals[task],
    channels = task >= 3 ? 4 : 1
  let x = 0,
    y = 0
  const tests = labels.slice(0, channels).map((word, i) => {
    const target = targetState(g.target, i),
      out = ket(d.gates, i)
    let real = 0,
      imag = 0
    target.forEach(([a, b], j) => {
      const [u, v] = out[j]
      real += a * u + b * v
      imag += a * v - b * u
    })
    x += real
    y += imag
    const p = probs(out),
      wanted = probs(target)
    return {
      word,
      p,
      wanted,
      probabilities: p.every((v, j) => Math.abs(v - wanted[j]) < 1e-9),
      overlap: Math.min(1, real * real + imag * imag),
      phase: (Math.atan2(imag, real) * 180) / Math.PI,
    }
  })
  const fidelity = Math.min(1, (x * x + y * y) / channels ** 2),
    within = d.gates.length <= g.budget
  const correct = fidelity > 1 - 1e-10 && within
  const issue = correct
    ? '通过。线路满足门数、振幅与相对相位的要求。'
    : !within
      ? '操作超过门数预算。寻找能抵消或合并的旋转。'
      : tests.every((x) => x.probabilities)
        ? '读出概率正确，但相对相位没有通过。只看真值表会放过这个错误。'
        : '输出分布与目标不同。找出首个偏离的输入，再逐门回放。'
  return { tests, fidelity, within, correct, issue }
}
export const starter = () => design([])
// Expected entropy drop for all possible four-cell count vectors in one round.
export function batchInformation(m: Mystery, w: number[], b: Basis) {
  const table = m.options.map((o) => distributionFor(m, o, b))
  const n = m.shots,
    f = [1]
  for (let i = 1; i <= n; i++) f.push(f[i - 1] * i)
  let result = 0
  for (let a = 0; a <= n; a++)
    for (let c = 0; c <= n - a; c++)
      for (let d = 0; d <= n - a - c; d++) {
        const e = n - a - c - d
        const coeff = f[n] / (f[a] * f[c] * f[d] * f[e])
        const values = table.map((p) => coeff * p[0] ** a * p[1] ** c * p[2] ** d * p[3] ** e)
        const avg = values.reduce((s, l, i) => s + l * w[i], 0)
        if (avg > 0)
          values.forEach((v, j) => {
            if (v > 0) result += w[j] * v * Math.log2(v / avg)
          })
      }
  return Math.max(0, result)
}
