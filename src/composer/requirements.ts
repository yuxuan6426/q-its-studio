import { validBranches, type Branches } from './branches.ts'
import { exact } from '../lab/engine.ts'
import { symbols, validScore, type Basis, type Score, type SymbolName } from './score.ts'
import { targetCheck, validLimits, validTarget, type Target, type Limits } from './targets.ts'
import { gatePolicy, isCodeRequest, numeral, readoutChanges } from './requests.ts'

export type Reference = {
  branches?: Branches
  target: Target | null
  limits: Limits
  allowed: SymbolName[]
}
export function matchesPreparation(s: Score, t: Target) {
  return targetCheck({ ...s, axes: Array(s.n).fill('Z') }, t).match
}
export function validReference(v: unknown, before: Score): v is Reference {
  return (
    validScore(before) &&
    (exact(v, ['target', 'limits', 'allowed']) ||
      (exact(v, ['target', 'limits', 'allowed', 'branches']) &&
        v.target === null &&
        validBranches(v.branches, before))) &&
    validLimits(v.limits) &&
    (v.target === null || (validTarget(v.target) && matchesPreparation(before, v.target))) &&
    Array.isArray(v.allowed) &&
    v.allowed.length <= symbols.length &&
    new Set(v.allowed).size === v.allowed.length &&
    [...v.allowed].every((op) => symbols.includes(op))
  )
}
type Base = { request: string; mode: string; limits: Limits; reference?: Reference }
type Bound = 'maxGates' | 'maxDepth' | 'maxTwo'
function bound(name: string): Bound {
  return /双|二|两|联动/.test(name) ? 'maxTwo' : /层|步|深/.test(name) ? 'maxDepth' : 'maxGates'
}
const measure =
  /(?:最多|至多|限用|限|限定(?:为|在)?|限制(?:为|在)?|上限(?:为|是)?|不要用超过|不允许超过|(?:不|不得|不能|不要)超过|不多于|≤|<=|只用|用)\s*(\d+|[一二两三四五六七八九十零]{1,3})\s*(?:个)?\s*(双比特门|两比特门|双门|双轨门|联动门|二比特门|量子门|门|层|步)/g
const named =
  /(?:最大|最多|总)?(双比特门|两比特门|双轨门|联动门|二比特门|量子门|门数|总门|深度|层数|门深)(?:总数|数量|个数|数|上限)?(?:最多|至多|上限|不得超过|不能超过|不要超过|不得大于|不能大于|不应大于|不要大于|不大于|不多于|不超过|不高于|小于等于|限定在|限制在|控制在|限制为|小于|低于|少于|≤|<=|<|=|为|是|到|设为|改为|放宽到|放宽至|调到|:|：)+(\d+|[一二两三四五六七八九十零]{1,3})/g

// Always apply the live settings. A continuation can relax a text constraint
// on the chosen branch but cannot weaken the controls in the settings panel.
export function requirements(q: Base, model?: Pick<Limits, Bound>) {
  const out = { ...q.limits },
    previous = q.reference?.limits
  const s = q.request.normalize('NFKC').replace(/\s+/g, '')
  const policy = gatePolicy(q.request, q.reference?.allowed)
  const errors = [...policy.errors]
  const reset =
    /(?:取消|清除|解除|放开|去掉)(?:之前|上次|原来|先前|此前)?的?(?:所有|全部)?(?:限制|约束)/.test(s)
  const inherited = (key: Bound) => {
    if (reset) return false
    const text =
      key === 'maxGates'
        ? '(?:总门数|门数|总门|门的数量)'
        : key === 'maxDepth'
          ? '(?:深度|层数|门深)'
          : '(?:联动门|双轨门|双比特门|两比特门)'
    return !new RegExp(
      '(?:取消|解除|去掉|清除|放开|放宽)(?:之前|上次|原来|先前|此前)?的?' +
        text +
        '|' +
        text +
        '(?:限制|上限)?(?:取消|不限|放宽)',
    ).test(s)
  }
  for (const key of ['maxGates', 'maxTwo', 'maxDepth'] as const) {
    if (previous && inherited(key)) out[key] = Math.min(out[key], previous[key])
    if (model) out[key] = Math.min(out[key], model[key])
  }
  if (previous && !reset) {
    if (previous.keep && !/(?:取消|解除|去掉).{0,4}(?:变换|锁定)/.test(s)) out.keep = true
    if (out.priority === 'cz') out.priority = previous.priority
  }
  if (q.mode === 'tune') out.keep = true
  if (!isCodeRequest(q.request)) {
    function cap(key: Bound, str: string, strict = false) {
      const n = numeral(str) - (strict ? 1 : 0)
      if (!Number.isSafeInteger(n) || n < 0) errors.push('请检查门数和深度上限')
      else out[key] = Math.min(out[key], n)
    }
    if (
      /(?:阈值|最多|至多|限定|上限|不超过|≤|<=|门数|深度)(?:为|在|是)?[−-]\d|(?:最多|至多|上限|不超过|≤|<=)\d+\.\d+个?(?:双轨门|双比特门|门|层|步)/.test(
        s,
      )
    )
      errors.push('门数和深度上限必须是非负整数')
    for (const m of s.matchAll(
      /(?:最大|最高|最多|至多)(双比特门|两比特门|双轨门|联动门|二比特门|量子门|门数|总门|深度|层数|门深)(\d+|[一二两三四五六七八九十零]{1,3})/g,
    ))
      cap(bound(m[1]), m[2])
    for (const m of s.matchAll(
      /(双比特门|两比特门|双轨门|联动门|二比特门|量子门|门数|总门|深度|层数|门深)(\d+|[一二两三四五六七八九十零]{1,3})(?:层|个|步)?(?:以内|以下|之内)/g,
    ))
      cap(bound(m[1]), m[2])
    for (const m of s.matchAll(measure)) cap(bound(m[2]), m[1])
    for (const m of s.matchAll(named))
      cap(bound(m[1]), m[2], /(?:小于(?!等于)|少于|低于|<(?![=]))/.test(m[0]))
    if (
      /(?:不用|禁止|严禁|禁用|不(?:要)?用|不(?:要)?使用|不能用|不允许|不准|不使用)(?:用|使用)?(?:任何)?(?:双比特|双轨|两比特|联动|纠缠门)|(?:只|仅)(?:有|用|使用|允许|准)(?:使用|用)?(?:单比特|单轨)/.test(
        s,
      )
    )
      out.maxTwo = 0
    if (
      /保持(?:原(?!来?的?(?:概率|权重|比例|相位|读出))|整体|线路|变换|酉|逻辑)|不(?:要)?改(?:变|动)?(?:原|逻辑|酉)/.test(
        s,
      ) &&
      !readoutChanges(q.request)
    )
      out.keep = true
    if (/(?:深度|层数)(?:最少|优先|最浅)|尽量浅/.test(s)) out.priority = 'depth'
    if (/(?:原生)?门数(?:最少|优先)|尽量少的门/.test(s)) out.priority = 'gates'
    if (/CZ(?:数)?(?:最少|优先)|少用CZ/i.test(s)) out.priority = 'cz'
  }
  return { limits: out, allowed: policy.allowed, errors }
}
// Return a measurement override for a freshly prepared target. Width and
// wire ordering are checked separately from the preparation amplitudes.
export function requestedAxes(request: string, n: number, initial?: Basis[]) {
  if (isCodeRequest(request)) return null
  const s = request.toUpperCase().replace(/\s+/g, '')
  const perWire = [
    ...s.matchAll(
      /Q(\d+)(?:上|的)?(?:改为|改成|改用|改测|在|最后|读出|测量|测|用|按|设为|方向|为|是|换成|切换到)+([XYZ])(?:基|轴|测量|读出|[,，。;；]|$)/g,
    ),
  ]
  if (perWire.length) {
    const other = s.match(
      /(?:其他|其它|其余|剩余)(?:的|轨|轨道|位|仍然|仍|都|测量|测|用|按|读出|是|为)*([XYZ])(?:基|轴|测量|读出|[,，。;；]|$)/,
    )
    const axes =
      initial && initial.length === n && !other
        ? [...initial]
        : Array<Basis>(n).fill((other?.[1] ?? 'Z') as Basis)
    const assigned = new Set<number>()
    for (const clause of perWire) {
      const q = +clause[1]
      if (q >= n || (assigned.has(q) && axes[q] !== clause[2])) return [] as Basis[]
      assigned.add(q)
      axes[q] = clause[2] as Basis
    }
    return axes
  }
  const read = s.match(
    /(?:全部|全|所有(?:轨道|轨)?|每(?:一)?轨|都|全体|最后|统一|末尾|[,，])(?:再|然后|接着|最后|接下来|用|按|切到|改用|全部|测量|测|读出|读|为|都|方向|基|改为|使用|在)+([XYZ]{1,6})(?:基|轴|方向|读出|测量|上|[。！？,，]|$)/,
  )
  if (!read || /Q\d+/.test(s)) return null
  const v = read[1].split('').reverse() as Basis[]
  return v.length === 1 ? Array<Basis>(n).fill(v[0]) : v
}
