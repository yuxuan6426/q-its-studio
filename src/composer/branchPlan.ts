import type { Ask, Idea, Suggestion } from './copilot.ts'
import {
  branchRequest,
  branchScope,
  readBranches,
  sameBranches,
  validBranches,
  type Branches,
} from './branches.ts'
import { circular, originName, sketchOptions, weightsOf } from './distribution.ts'
import { gateErrors, numeral, readoutChanges, width } from './requests.ts'
import { requestedAxes, requirements } from './requirements.ts'
import { counts, type Basis, type Score } from './score.ts'
import { withinLimits } from './synthesis.ts'
import { processOverlap } from './wave.ts'

// An axis string is written left to right in the same order as the
// outcome. Per-wire overrides only affect their specified positions.
function branchAxes(q: Ask, n: number) {
  const axes = q.reference?.branches && q.score.n === n ? [...q.score.axes] : Array<Basis>(n).fill('Z')
  const parts = q.request
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s/g, '')
    .replace(/(?<=[XYZ])[,、](?=[XYZ](?:[,、]|[基轴。]|$))/g, '')
    .replace(/Q(\d+)[=:]([XYZ])/g, 'Q$1改测$2')
    .replace(/(?:并且|并|然后)(?=(?:按|测|用|读出)[XYZ])/g, ',')
    .split(/[,;。、!?]/)
  const seen = new Map<number, Basis>()
  let all: string | undefined, rest: Basis | undefined
  for (const part of parts) {
    const s = part
      .replace(/^(?:然后|而且|再|并且|并|接着|接下来|接下来再)/, '')
      .replace(/^都在/, '都用')
      .replace(/^只改读出/, '读出')
      .replace(/^读出也改成全/, '全测')
      .replace(/^([XYZ]{1,6})(?:方向|基|轴)?(?:读出|测量)$/, '按$1读出')
    const found = readoutChanges(s)
    if (!found) {
      if (/(?:测|读出|基|方向)/.test(s) && /[XYZ]/.test(s)) {
        const inferred = requestedAxes(s, n, axes)
        if (
          !inferred ||
          inferred.length !== n ||
          /[XYZ](?:基|轴|方向)?(?:和|与|或|\/)[XYZ]/.test(s) ||
          all ||
          seen.size
        )
          return []
        const rail = s.match(/Q(\d+)/)
        if (rail) seen.set(+rail[1], inferred[+rail[1]])
        else all = inferred.reverse().join('')
      }
      continue
    }
    for (const { target, basis } of found) {
      if (target === 'all') {
        if (all || rest || (basis.length !== 1 && basis.length !== n)) return []
        all = basis
      } else {
        if (basis.length !== 1) return []
        if (target === 'rest') {
          if (rest || all) return []
          rest = basis as Basis
        } else {
          if (target >= n || seen.has(target)) return []
          seen.set(target, basis as Basis)
        }
      }
    }
  }
  if (!seen.size && rest) return []
  return axes.map(
    (a, i) => seen.get(i) ?? rest ?? (all?.[all.length === 1 ? 0 : n - i - 1] as Basis | undefined) ?? a,
  )
}

// Do not pass an inferred table through when a named quantity or a
// negative condition is in conflict, or when its scope is ambiguous.
function conflicts(text: string, b: Branches) {
  const s = text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s/g, '')
    .replace(/一半/g, '50%')
    .replace(/([一二两三四五六七八九十零\d])成/g, (_, d: string) => String(numeral(d) * 10) + '%')
  const n = b.order.length
  const p = weightsOf(b.shape)
  const probabilities = b.order.map((k) => p[parseInt(k, 2)])
  const phases = b.order.map((k) => b.shape.phases[parseInt(k, 2)])
  const equal = (v: number, w: number) => Math.abs(v - w) < 1e-8
  if (
    /(?:不要|不含|排除|没有|禁止|不许|不要有|不能|除去|仅限|振幅|幅度|避开|去掉|删掉|移除|删除|相位差|相对|不允许)/.test(
      s,
    )
  )
    return true
  if (
    /(?:均分|平分|均匀|等概率|等高|等权|概率相同|一样亮|几率相同)/.test(s) &&
    !probabilities.every((x) => equal(x, 1 / n))
  )
    return true
  for (const m of s.matchAll(
    /(?<!最后|前面|第)(第?)([一二两三四五六七八九十零\d]{1,3})个?(?:读数|结果|位串|分支|项|峰|种|路|支)/g,
  )) {
    const x = numeral(m[2])
    if (m[1] ? x < 1 || x > n : x !== n) return true
  }
  for (const m of s.matchAll(
    /(?:第([一二两三四五六七八九十零\d]+)(?:项|支|路|个))?(?:必须|一定|要求)?(?:出现|包括|包含|读到|输出|为|是|有)([01]{2,6})(?![\d.%°]|个?门)/g,
  )) {
    if (m[1] ? b.order[numeral(m[1]) - 1] !== m[2] : !b.order.includes(m[2])) return true
  }
  if (
    /权重(?:为|是|=|:)?\d/.test(s) ||
    /[成半]|百分之|分之/.test(s.replaceAll('生成', '').replaceAll('做成', ''))
  )
    return true
  if (
    /W态/.test(s) &&
    (!probabilities.every((v) => equal(v, 1 / n)) ||
      phases.some((d) => !equal(circular(d - phases[0]), 0)))
  )
    return true
  const excitation = /(?:W态|单激发|单个亮|只有一盏|只亮一盏|每次亮一盏|单个1)/.test(s)
  if (excitation && (b.shape.n !== n || !b.order.every((k) => /^0*10*$/.test(k)))) return true
  if (excitation && /(?:从左往右|左到右|最左|左边)/.test(s) && !b.order.every((k, i) => k[i] === '1'))
    return true
  if (/同相/.test(s) && phases.some((d) => !equal(circular(d - phases[0]), 0))) return true
  if (/(?:反相|取负号|翻转相位)/.test(s)) {
    if (
      !/最后(?:一)?(?:项|支|个|路)(?:的)?(?:相位)?(?:反相|取负号|翻转)/.test(s) ||
      !phases.every((d, i) => equal(circular(d - phases[0] - (i === n - 1 ? 180 : 0)), 0))
    )
      return true
  }
  // Leave phase offsets and signed numeric lists to the explicit parser.
  if (/[°Ππ]|相位.{0,5}[\d一二三四五六七八九十]|[+-]\d|(?:\d[比:、]){2}\d/.test(s)) return true
  const requested = [...s.matchAll(/((?:\d+(?:\.\d+)?|\.\d+)%|0?\.\d+)/g)]
  for (const [i, m] of requested.entries()) {
    const v = parseFloat(m[0]) / (m[0].endsWith('%') ? 100 : 1)
    const prefix = s.slice(i === 0 ? 0 : requested[i - 1].index! + requested[i - 1][0].length, m.index)
    const ord = prefix.match(/第([一二两三四五六七八九十零\d]+)(?:项|路|支|个)/)
    if (ord) {
      if (!equal(probabilities[numeral(ord[1]) - 1], v)) return true
    } else if (excitation && /中间和右边各|其余各|其他各|剩下各|另外两.{0,4}各/.test(prefix)) {
      if (!probabilities.slice(1).every((x) => equal(x, v))) return true
    } else if (excitation && /最左|左边|第一/.test(prefix)) {
      if (!equal(probabilities[0], v)) return true
    } else if (requested.length !== n || !equal(probabilities[i], v)) return true
  }
  return false
}

// Interpret only a preparation, never a local gate edit or a measurement
// question. A model can propose a table. State vectors, readouts, limits
// and preparations are all computed again in the local numerical engine.
export function branchPlan(q: Ask, v: Suggestion, idea?: Idea, prepared?: Score): Suggestion | null {
  const parsed = branchRequest(q.request, q.reference?.branches)
  const proposed = idea?.type === 'branches' ? readBranches(idea.sheet) : undefined
  const scope = branchScope(q.request)
  const explain = (reply: string): Suggestion => ({
    ...v,
    intent: 'answer',
    target: null,
    source: 'local',
    reply,
  })
  if (!parsed && !proposed) {
    if (
      scope.singled &&
      !scope.detailed &&
      scope.counts.every((k) => k === (width(q.request) ?? q.score.n)) &&
      (!idea || (idea.type === 'target' && idea.target?.kind === 'one'))
    )
      return null
    if (scope.many || (scope.singled && scope.detailed))
      return explain('请把想保留的位串与权重按顺序列出。例如「100、010、001 按 5:3:2，第二项相位 90°」。')
    if (!q.reference && /第[三四五六七八九十3-9]\s*(?:项|支)/.test(q.request))
      return explain('这轮还没有选中多项草稿。请先列出各项，或点已有草稿的「追问这版」。')
    return null
  }
  if (parsed && 'error' in parsed) return explain(parsed.error)
  if (!parsed && !scope.many && !scope.singled)
    return explain('请列出至少三个读数和权重，或直接说明需要的门序。')
  const branches = parsed?.branches ?? proposed!
  if (scope.counts.some((count) => count !== branches.order.length))
    return explain('位串个数与要求的项数不同，请核对目标表。')
  if (!parsed && conflicts(q.request, branches))
    return explain('我无法确认这张表符合你的全部条件。请按想要的顺序列出位串、权重和相位。')
  const { shape } = branches
  const matched = !!proposed && sameBranches(proposed, branches)
  const w = width(q.request)
  if (w !== null && w !== shape.n) return explain('位串长度和指定的轨数不同，请核对后重试。')
  const axes = branchAxes(q, shape.n)
  if (axes.length !== shape.n) return explain('请确认读出方向与轨数一致，每条轨只指定一个方向。')
  const rules = requirements(q, matched ? idea?.limits : undefined)
  const limits = rules.limits
  // For a readout-only follow-up a different synthesis could place
  // different gates. Always use the user's exact original gate sequence.
  if (
    q.reference?.branches &&
    sameBranches(q.reference.branches, branches) &&
    readoutChanges(q.request)
  ) {
    const score = { ...q.score, axes }
    const ok =
      withinLimits(score, limits) &&
      !gateErrors(score, rules.allowed).length &&
      (!limits.keep || processOverlap(q.score, score) > 1 - 1e-10)
    return {
      ...v,
      intent: 'branches',
      source: matched ? 'model' : 'local',
      limits,
      branches,
      target: null,
      inferred: false,
      score: ok ? score : null,
      changes: ['按 ' + [...axes].reverse().join('') + ' 读出，最右端为 Q0。'],
      certificate: ok ? '已核对原门序、制备态和读出方向' : '',
      reply: '保留原来的制备门与拍号，只改读出方向。',
      reason: ok ? '' : '当前约束与新的读出方案有冲突。原稿已保留。',
    }
  }
  const options = sketchOptions(shape, prepared).map((t) => ({ ...t, score: { ...t.score, axes } }))
  const cost = (t: (typeof options)[number]) =>
    limits.priority === 'depth' ? t.metrics.depth : limits.priority === 'gates' ? t.size : t.cz
  const legal = options.filter(
    (t) => withinLimits(t.score, limits) && !gateErrors(t.score, rules.allowed).length,
  )
  const allowed = legal.filter((t) => !limits.keep || processOverlap(q.score, t.score) > 1 - 1e-10)
  const choice = allowed.sort(
    (a, b) => cost(a) - cost(b) || a.metrics.total - b.metrics.total || a.size - b.size,
  )[0]
  const notes = parsed?.note || ''
  const basis = axes.slice().reverse().join('')
  const answer: Suggestion = {
    ...v,
    branches,
    limits,
    target: null,
    intent: 'branches',
    inferred: !parsed,
    source: matched ? 'model' : 'local',
    reply: !parsed
      ? '我把要求整理成下面这份目标表。请先核对各项权重、顺序与相位。'
      : notes || '按你列出的顺序处理各项权重与相位。相位会影响换基后的读数。',
    changes: ['制备结束后按 ' + basis + ' 读出，最右端为 Q0。'],
  }
  if (!choice) {
    answer.reason = !options.length
      ? '现有方案没能在 64 门内复现这组目标。'
      : legal.length && limits.keep
        ? '原线路的变换或读出已锁定。'
        : '当前候选无法同时满足门集、门数和深度要求。'
    answer.reason += '原稿已保留。'
    return answer
  }
  if (!validBranches(branches, choice.score)) return explain('目标态复算没有通过，原稿已保留。')
  const metrics = counts(choice.score)
  answer.certificate = '已复算各项的概率和相对相位' + (!parsed ? '，文字要求待核对' : '')
  answer.changes.push(
    originName[choice.origin] + ' · ' + metrics.two + ' 个双轨门 · 深度 ' + metrics.depth,
  )
  answer.score = choice.score
  return answer
}
