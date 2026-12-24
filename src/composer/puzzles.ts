import { exact, integer } from '../lab/engine.ts'
import { asKey, axisName, beat, counts, ordered, score, validScore, type Score } from './score.ts'
import { validSettings, type Settings } from './project.ts'
import { goal, prepare, targetState, type Target } from './targets.ts'
import { distance, fidelity, probabilities, state } from './wave.ts'

type Puzzle = {
  title: string
  brief: string
  clue: [string, string]
  target: Target
  start: Score
  gates: number
  depth?: number
  adjacent?: boolean
  rule?: 'echo' | 'readout'
  solution?: Score
}
const b = beat
const bell = score(2, [b('H', 0, 0), b('CX', 0, 3, 1)])
const negative = score(2, [...bell.notes, b('Z', 1, 5)])
const w = prepare(goal('one', 3))
const cluster = prepare(goal('cluster', 4))
const trio = score(3, [b('H', 0, 0), b('CX', 0, 2, 1)])
const ends = goal('duo', 3, ['001', '110'], 0.7, 90)
const duo = prepare(ends)
const spread = score(6, [
  b('H', 2, 0),
  b('CX', 2, 1, 3),
  b('CX', 2, 2, 1),
  b('CX', 3, 2, 4),
  b('CX', 1, 3, 0),
  b('CX', 4, 3, 5),
])
export const puzzles: Puzzle[] = [
  {
    title: '点亮左灯',
    brief: '让 11 独占整张图。右边的 1 已经亮了。',
    target: goal('ones', 2),
    start: score(2, [b('X', 0, 1)]),
    gates: 2,
    clue: ['读数的左边是下面那条轨道。', '选 X，点 Q1 上任意一个空格。'],
  },
  {
    title: '一拍相连',
    brief: '只让 00 和 11 各占一半，保持同相位。',
    target: goal('cat', 2),
    start: score(2, [b('H', 0, 0), b('CX', 0, 3)]),
    gates: 2,
    clue: [
      '第 4 拍有个带问号的门。点击它试试。',
      '把 CX 的终点设为 Q1。当 Q0 为 1 的时候，Q1 也会翻转。',
    ],
  },
  {
    title: '两墙之间',
    brief: '保留首尾两个 H，在中间插一块，让读数变为 1。',
    target: goal('ones', 1),
    start: score(1, [b('H', 0, 0), b('H', 0, 6)]),
    gates: 3,
    rule: 'echo',
    solution: score(1, [b('H', 0, 0), b('Z', 0, 3), b('H', 0, 6)]),
    clue: [
      '两次 H 原本会回到 0。试试让两个分量在中间反相。',
      '在第 4 拍加一个 Z。先停在这里看相位，再前进到第二个 H。',
    ],
  },
  {
    title: '第三轨进场',
    brief: '把已有的两轨合奏扩到三轨，000 和 111 同相等分。',
    target: goal('cat', 3),
    start: trio,
    gates: 3,
    clue: ['现在只有 000 与 011。哪一位还没跟上？', '选 CX，先点第 5 拍的 Q1，再点同拍的 Q2。'],
  },
  {
    title: '看不见的半圈',
    brief: '让 11 相对 00 反相，概率柱不能变。',
    target: goal('minus', 2),
    start: bell,
    gates: 3,
    clue: ['切到「相位」。两个指针原本指向同一边。', '最后再加一个 Z，只要一条轨道转半圈就够了。'],
  },
  {
    title: '改变听法',
    brief: '不动任何门，只改两条轨道的读出，找出 01 和 10 各半。',
    target: goal('minus', 2),
    start: negative,
    gates: 3,
    rule: 'readout',
    solution: { ...negative, axes: ['X', 'X'] },
    clue: [
      '按轨道右边的 Z 可以换测量方向。',
      '两个读出都切到 X。再把相位转回去，看看相同的读出有什么不同。',
    ],
  },
  {
    title: '调出四分之三',
    brief: '只用一块，让 1 占 75%，0 占 25%，两个分量同相。',
    target: goal('duo', 1, ['0', '1'], 0.25),
    start: score(1, [b('RY', 0, 2)]),
    gates: 1,
    clue: [
      '点 RY 调整角度，观察 1 的概率怎样随角度增大。',
      'RY 的角度设为 120°。这时 sin²(60°) 正好是 3/4。',
    ],
  },
  {
    title: '隔轨和声',
    brief: '三轨只留下 001 和 100，两项同相等分。中间的灯始终熄灭也行。',
    target: goal('duo', 3, ['001', '100']),
    start: score(3, [b('H', 0, 0), b('X', 0, 6)]),
    gates: 3,
    clue: [
      '让最上和最下两轨先同步，再把其中一条翻转。',
      '在 X 之前放 CX，起点 Q0，终点 Q2。编译时留意设备绕行。',
    ],
  },
  {
    title: '相邻连锁',
    brief: '四轨等幅。每出现一对相邻的 11，就多半圈相位。',
    target: goal('cluster', 4),
    start: score(
      4,
      cluster.notes.filter((t) => t.q !== 1 || t.op !== 'CZ'),
    ),
    gates: 7,
    adjacent: true,
    depth: 3,
    clue: ['数一数四条轨道间的三条边，哪一条少了联动反相？', '在第 3 拍的 Q1 与 Q2 之间放一个 CZ。'],
  },
  {
    title: '不等重的二重奏',
    brief: '001 占 70%，110 占 30%，后者相位多 90°。',
    target: ends,
    start: { ...duo, notes: duo.notes.filter((g) => g.op !== 'RZ') },
    gates: 5,
    clue: [
      '先确定 110 中哪些位置为 1，找一条只改变它的轨道。',
      '在最后一拍给 Q2 加 RZ 90°，也可以用 S。',
    ],
  },
  {
    title: '只亮一盏',
    brief: '只留下 001、010、100，三者同相等分。',
    target: goal('one', 3),
    start: { ...w, notes: w.notes.slice(0, -1) },
    gates: 11,
    adjacent: true,
    clue: ['看 110 这一项。Q2 亮时，要关掉哪一盏灯？', '在末尾补 CX，从 Q2 指向 Q1。'],
  },
  {
    title: '六轨终曲',
    brief: '只让 000000 和 111111 同相等分。限邻轨合奏，深度不超过 4。',
    target: goal('cat', 6),
    start: score(6, [b('H', 2, 0)]),
    gates: 6,
    depth: 4,
    adjacent: true,
    solution: spread,
    clue: [
      '从中间向外传。两侧的操作可以在同一拍完成。',
      '先做 2→3。然后并行做 2→1、3→4，最后并行做 1→0、4→5，全部用 CX。',
    ],
  },
]
export const answerFor = (level: Puzzle) => level.solution ?? prepare(level.target)
export const aim = (level: Puzzle) =>
  level.rule === 'readout' ? [0, 0.5, 0.5, 0] : probabilities(targetState(level.target))

export function solve(level: Puzzle, s: Score) {
  const c = counts(s),
    valid = validScore(s),
    size = s.n === level.target.n
  const shape = ordered(s.notes)
  const prob = valid && size ? probabilities(state(s)) : null
  const tv = prob ? distance(prob, aim(level)) : 1
  const overlap = valid && size ? fidelity(state(s, false), targetState(level.target)) : 0
  const axes = axisName(answerFor(level)),
    correctAxes = axisName(s) === axes
  const blockers: string[] = []
  if (!size) blockers.push('本关需要 ' + level.target.n + ' 轨。')
  if (!valid) blockers.push('还有未接完的门。点问号选择终点。')
  if (c.total > level.gates) blockers.push('多了 ' + (c.total - level.gates) + ' 个门。试着合并或抵消。')
  if (level.depth && c.depth > level.depth) blockers.push('门的依赖太长。试着让两条支路并行。')
  if (level.adjacent && shape.some((g) => g.to >= 0 && Math.abs(g.q - g.to) !== 1))
    blockers.push('只允许相邻轨道联动。')
  if (level.rule === 'echo' && (shape[0]?.op !== 'H' || shape.at(-1)?.op !== 'H' || shape.length < 2))
    blockers.push('第一块和最后一块都需要是 H。')
  if (level.rule === 'readout' && asKey({ ...s, axes: level.start.axes }) !== asKey(level.start))
    blockers.push('本关只改读出。可以从头再试。')
  if (!correctAxes && size)
    blockers.push(
      level.rule === 'readout' ? '试试换两条轨道的读出方向。' : '读出方向要恢复为 ' + axes + '。',
    )
  if (valid && size && tv >= 1e-7) blockers.push('比较蓝色概率柱和目标虚线。')
  else if (valid && size && overlap < 1 - 1e-9)
    blockers.push('概率已经对齐。点「相位」检查指针的相对方向。')
  return { passed: !blockers.length, tv, overlap, c, blockers }
}

export type Badge = { score: Score; help: number }
export type Rest = { level: number; score: Score; settings: Settings; help: number; hints: number }
export type Trail = {
  paused?: Rest[]
  homeSettings?: Settings
  level: number | null
  home: Score | null
  help: number
  hints: number
  wins: (Badge | null)[]
}
export const blankTrail = (): Trail => ({
  level: null,
  home: null,
  help: 0,
  hints: 0,
  wins: puzzles.map(() => null),
})
export function validTrail(v: unknown): v is Trail {
  const keys = ['level', 'home', 'help', 'hints', 'wins']
  if (v && typeof v === 'object' && 'paused' in v) {
    keys.push('paused')
    const list = v.paused
    if (
      !Array.isArray(list) ||
      list.length > puzzles.length ||
      ![...list].every(
        (x) =>
          exact(x, ['level', 'score', 'settings', 'help', 'hints']) &&
          integer(x.level, 0, puzzles.length - 1) &&
          validScore(x.score, true) &&
          validSettings(x.settings) &&
          integer(x.help, 0, 2) &&
          integer(x.hints, 0, 2) &&
          (x.hints === 0 || x.help > 0),
      ) ||
      new Set(list.map((x) => x.level)).size !== list.length ||
      list.some((x) => 'level' in v && x.level === v.level)
    )
      return false
  }
  return (
    (exact(v, keys) ||
      (exact(v, [...keys, 'homeSettings']) && v.level !== null && validSettings(v.homeSettings))) &&
    ((v.level === null && v.home === null) ||
      (integer(v.level, 0, puzzles.length - 1) && validScore(v.home, true))) &&
    integer(v.help, 0, 2) &&
    integer(v.hints, 0, 2) &&
    (v.hints === 0 || v.help > 0) &&
    (v.level !== null || (v.help === 0 && v.hints === 0)) &&
    Array.isArray(v.wins) &&
    v.wins.length === puzzles.length &&
    v.wins.every(
      (x, i) =>
        x === null ||
        (exact(x, ['score', 'help']) &&
          integer(x.help, 0, 2) &&
          validScore(x.score) &&
          solve(puzzles[i], x.score).passed),
    )
  )
}
// Move just the active puzzle in or out. Keep the creator's free score,
// audio and objective independent of experiments opened on other pages.
export function changeLevel(
  task: Trail,
  before: Score,
  settings: Settings,
  level: number | null,
  cleared = false,
) {
  if (level !== null && !puzzles[level]) throw Error('没有这道关卡。')
  const home = task.home ?? before,
    homeSettings = task.homeSettings ?? settings
  const restored = task.paused?.find((x) => x.level === level)
  const paused = (task.paused ?? []).filter((x) => x.level !== level)
  if (task.level !== null && task.level !== level && !cleared) {
    paused.unshift({ level: task.level, score: before, settings, help: task.help, hints: task.hints })
  }
  const trail: Trail = {
    level,
    home: level === null ? null : home,
    help: restored?.help ?? 0,
    hints: restored?.hints ?? 0,
    wins: task.wins,
  }
  if (level !== null) trail.homeSettings = homeSettings
  if (paused.length) trail.paused = paused
  const current = level === null ? home : (restored?.score ?? puzzles[level].start)
  const playback =
    level === null ? homeSettings : (restored?.settings ?? { ...homeSettings, objective: null })
  return { trail, score: current, ...playback }
}
export function badge(t: Trail, s: Score) {
  if (t.level === null || !solve(puzzles[t.level], s).passed) return t
  const wins = t.wins.slice(),
    prev = wins[t.level]
  if (!prev || t.help < prev.help || (t.help === prev.help && s.notes.length < prev.score.notes.length))
    wins[t.level] = { score: s, help: t.help }
  return { ...t, wins }
}
