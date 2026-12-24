import { instruction, parseIdea, questionFor } from './arrangement.ts'
import { plan, type Ask, type Idea } from '../composer/copilot.ts'
import { validScore, counts, type Score } from '../composer/score.ts'
import { readText, textScore } from '../composer/text.ts'
import { probabilityEntries, state } from '../composer/wave.ts'
import { compileDirect, verify, rankPrograms } from '../composer/compiler.ts'
import { prepare } from '../composer/targets.ts'
import type { PromptBody } from './provider.ts'

type Input = ReturnType<typeof questionFor>
type Prompt = Omit<PromptBody, 'model' | 'stream'>
export const labels = {
  format: '回复格式不合规',
  mode: '操作类型不符',
  syntax: '门序或连线无效',
  target: '目标态或读出不符',
  limits: '未满足线路约束',
  compile: '编译复核失败',
  repeat: '重复错误，停止重试',
  passed: '复核通过',
  unavailable: '服务不可用',
  budget: '额度不足',
  local: '同一目标下，本地合成的编译代价更低',
}
export type ReviewStep = keyof typeof labels
type Feedback = {
  code: ReviewStep
  correction: string
  prior?: string
  actual?: ReturnType<typeof summary>
}
function summary(s: Score) {
  const peaks = probabilityEntries(state(s, false))
    .filter((x) => x.p > 1e-10)
    .sort((a, b) => b.p - a.p)
  return {
    counts: counts(s),
    readout: [...s.axes].reverse().join(''),
    peaks: peaks.slice(0, 8).map((x) => ({
      bits: x.name,
      p: +x.p.toFixed(10),
      phaseDeg: +(x.phase - peaks[0].phase).toFixed(6),
    })),
    omitted: Math.max(0, peaks.length - 8),
  }
}
// Only reconstruct typed operations. Never send provider prose, comments, errors or raw replies back.
function diagnose(a: Idea, input: Input, reason: string): Feedback {
  let syntax = '请补全断开的双轨门，禁止使用 ?。'
  let s: Score | undefined
  try {
    if (a.type === 'circuit') s = readText(a.sheet)
    if (a.type === 'target' && a.target) s = prepare(a.target)
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const row = /^第 (\d{1,4}) 行/.exec(message)
    const hint = [
      '角度可用 90、-45° 或 pi/2。',
      '角度须在 ±720° 内。',
      '请检查角度参数。',
      '请写目标轨道或 ?。',
      '同一拍的轨道或连线重叠，请换一拍。',
      '读出必须放在制备门之后。',
      '有门使用了未声明的轨道。请调整轨道数。',
      '请使用不同的轨道，编号为 0 到 5。',
      '没有这个门，请查看支持列表。',
    ].find((x) => message.endsWith(x))
    syntax =
      (row ? '第 ' + row[1] + ' 行，' : '') +
      (hint === '请写目标轨道或 ?。' ? '需要单个目标轨道，例如 CX Q0 Q1。' : hint || '门或参数格式错误。')
  }
  if (a.type === 'circuit' && (!s || !validScore(s)))
    return {
      code: 'syntax',
      correction:
        syntax +
        ' 只写纯门序，每行一条，使用真实换行，省略拍号和注释。格式示例 WIRES 3、RY Q0 42.123456789012、CX Q0 Q1、READ Q0 Z。角度用十进制度数，不写表达式。',
    }
  const limited = /上限|超过|超出|门数|深度|禁止|不允许|限制|锁定/.test(reason)
  const f: Feedback = {
    code: limited ? 'limits' : 'target',
    correction: limited
      ? '按 limits、allowedGates 和 freezeOriginal 约束减少或替换操作。无法满足时请明确说明。'
      : '核对测量前的概率与相对相位。Q0 是最右位。若已有 resolvedGoal 且无指定门序，请直接返回 target。明确局部修改必须保持其余门和读出。',
  }
  if (s && validScore(s)) {
    f.prior = textScore(s)
    f.actual = summary(s)
    const t = input.resolvedGoal
    if (!limited && t?.kind === 'duo') {
      f.correction +=
        ' 指定两项依次为 ' +
        t.bits.join('、') +
        '，第一项概率 ' +
        t.weight +
        '，第二项相对第一项 ' +
        t.phase +
        ' 度。单次 RY 制备时参考角度为 ' +
        ((2 * Math.acos(Math.sqrt(t.weight)) * 180) / Math.PI).toFixed(12) +
        ' 度，须另行核对位序与相位。'
    }
  }
  return f
}

export function assess(q: Ask, input: Input, raw: unknown): Idea | Feedback {
  const a = parseIdea(raw)
  if (!a)
    return {
      code: 'format',
      correction: '仅返回约定的五字段 JSON。检查中文说明、门名、参数和限制，角度仅写在门参数内。',
    }
  if ((q.mode === 'tune' && a.type !== 'keep') || (q.mode === 'hint' && a.type !== 'answer'))
    return {
      code: 'mode',
      correction: q.mode === 'tune' ? '只解释已选改动，返回 keep。' : '仅给提示，返回 answer。',
    }
  const r = plan(q, a)
  if (q.mode !== 'draft') return a
  if (a.type === 'answer' && !input.resolvedGoal && !input.verifiedEdit && !input.resolvedBranches)
    return a
  if (r.source !== 'model' || !r.score || r.reason) return diagnose(a, input, r.reason)
  try {
    verify(r.score, compileDirect(r.score))
  } catch {
    return { code: 'compile', correction: '请简化线路，原生门或矩阵等价检查未通过。' }
  }
  return a
}

// Only compare interchangeable state preparations with identical user constraints.
function preferLocal(q: Ask, input: Input, idea: Idea) {
  if (
    q.mode !== 'draft' ||
    idea.type !== 'circuit' ||
    !input.resolvedGoal ||
    input.verifiedEdit ||
    input.freezeOriginal
  )
    return false
  const local = plan(q),
    remote = plan(q, idea)
  if (
    !local.score ||
    !remote.score ||
    local.intent !== 'target' ||
    !remote.target ||
    local.score.axes.join() !== remote.score.axes.join() ||
    JSON.stringify(local.target) !== JSON.stringify(remote.target) ||
    JSON.stringify(local.limits) !== JSON.stringify(remote.limits) ||
    local.allowed.join() !== remote.allowed.join()
  )
    return false
  try {
    const a = verify(local.score, compileDirect(local.score)),
      b = verify(remote.score, compileDirect(remote.score))
    return rankPrograms([b, a], local.limits.priority)[0] === a
  } catch {
    return false
  }
}

function describe(input: Input, result: Feedback) {
  const p = result.actual
  switch (result.code) {
    case 'format':
      return '回复缺少可验证的结构，已拦截这份草稿。'
    case 'syntax':
      return result.correction.split(' 只写')[0]
    case 'target': {
      const t = input.resolvedGoal
      const axes = input.requestedReadout
      const mismatch =
        p && axes && axes !== p.readout ? '读出应为 ' + axes + '，本轮为 ' + p.readout + '。' : ''
      if (t?.kind === 'duo' && p) {
        const [a, b] = t.bits
        const fmt = (n: number) => +(n * 100).toFixed(5) + '%'
        const actual = (key: string) => {
          const v = p.peaks.find((x) => x.bits === key)
          return v ? fmt(v.p) : p.omitted ? '未列入前八项' : '0%'
        }
        const left = p.peaks.find((x) => x.bits === a),
          right = p.peaks.find((x) => x.bits === b)
        const phase =
          left && right ? '，实际 ' + +((right.phaseDeg - left.phaseDeg) % 360).toFixed(4) + '°' : ''
        return (
          mismatch +
          a +
          ' 应为 ' +
          fmt(t.weight) +
          '，实际 ' +
          actual(a) +
          '。' +
          b +
          ' 应为 ' +
          fmt(1 - t.weight) +
          '，实际 ' +
          actual(b) +
          '。相对相位要求 ' +
          t.phase +
          '°' +
          phase +
          '。'
        )
      }
      return mismatch || '制备结果或指定操作与要求不符。请展开门序和测量前的分布核对。'
    }
    case 'limits':
      return p
        ? '本轮使用 ' +
            p.counts.total +
            ' 个门，其中双轨门 ' +
            p.counts.two +
            ' 个，深度 ' +
            p.counts.depth +
            '。请核对上限、允许的门和原稿锁定条件。'
        : '本轮未满足指定的门、深度或锁定条件。'
    case 'compile':
      return '原生门编译或等价复核未通过，已阻止采用。'
    default:
      return '回复类型不符合本轮要求。'
  }
}
export type Round = {
  step: ReviewStep
  kind: 'circuit' | 'branches' | 'target' | 'answer' | 'unknown'
  score?: Score
  hint?: string
}
export function validRound(r: unknown): r is Round {
  if (!r || typeof r !== 'object') return false
  const v = r as Round
  return (
    Object.keys(v).every((k) => ['step', 'kind', 'score', 'hint'].includes(k)) &&
    typeof v.step === 'string' &&
    Object.hasOwn(labels, v.step) &&
    ['circuit', 'branches', 'target', 'answer', 'unknown'].includes(v.kind) &&
    (v.score === undefined || validScore(v.score)) &&
    (v.hint === undefined || (typeof v.hint === 'string' && v.hint.length <= 400))
  )
}
export async function review(
  q: Ask,
  send: (body: Prompt) => Promise<unknown>,
  signal: AbortSignal,
  attempts: number,
  trace: ReviewStep[],
  reserve: () => boolean = () => true,
  report?: (round: Round) => void,
) {
  const input = questionFor(q)
  const seen = new Set<string>()
  let validation: Feedback | '' = ''
  for (let i = 0; i < Math.min(3, attempts); i++) {
    signal.throwIfAborted()
    if (i && !reserve()) {
      trace.push('budget')
      break
    }
    const raw = await send({
      temperature: 0.18,
      max_tokens: 1900,
      messages: [
        { role: 'system', content: instruction },
        { role: 'user', content: JSON.stringify({ ...input, validation }) },
      ],
    })
    signal.throwIfAborted()
    const result = assess(q, input, raw)
    function emit(step: ReviewStep) {
      trace.push(step)
      if (!report || q.mode !== 'draft') return
      const idea = parseIdea(raw)
      const kind = idea && idea.type !== 'keep' ? idea.type : 'unknown'
      const hint = 'code' in result ? describe(input, result) : undefined
      let score: Score | undefined
      if ('code' in result) {
        if (result.prior) score = readText(result.prior)
      } else if (kind !== 'answer') score = plan(q, result).score ?? undefined
      report({ step, kind, score: validScore(score) ? score : undefined, hint })
    }
    if (!('code' in result)) {
      if (preferLocal(q, input, result)) {
        emit('local')
        return null
      }
      emit('passed')
      return result
    }
    const key = JSON.stringify(result)
    if (seen.has(key)) {
      emit('repeat')
      break
    }
    seen.add(key)
    emit(result.code)
    validation = result
  }
  return null
}
