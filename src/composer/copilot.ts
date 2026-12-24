import { branchPlan } from './branchPlan.ts'
import { readBranches, type Branches } from './branches.ts'
import {
  matchesPreparation,
  requestedAxes,
  requirements,
  validReference,
  type Reference,
} from './requirements.ts'
import { width, exactEdit, gateErrors, retargetPair, isCodeRequest, readoutChanges } from './requests.ts'
import { synthesize } from './synthesis.ts'
import { exact, integer } from '../lab/engine.ts'
import { overclaim, privateText } from '../lab/guide.ts'
import { clarifyObservation, observe, type Observation } from './observe.ts'
import {
  asKey,
  beat,
  counts,
  endOf,
  pending,
  place,
  repair,
  validScore,
  type Score,
  type SymbolName,
} from './score.ts'
import { optimizePairs } from './omit.ts'
import { processOverlap } from './wave.ts'
import {
  describeTarget,
  goal,
  targetCheck,
  validLimits,
  validTarget,
  type Target,
  type Limits,
} from './targets.ts'
import { readText, textScore } from './text.ts'
export type Ask = {
  reference?: Reference
  score: Score
  request: string
  history: string[]
  limits: Limits
  mode: 'tune' | 'draft' | 'hint'
}
export type Idea = {
  type: 'keep' | 'target' | 'circuit' | 'answer' | 'branches'
  target: Target | null
  sheet: string
  reply: string
  limits: { maxGates: number; maxTwo: number; maxDepth: number }
}
export type Suggestion = {
  observation?: Observation
  branches?: Branches
  inferred?: boolean
  allowed: SymbolName[]
  source: 'model' | 'local'
  intent: Idea['type']
  reply: string
  score: Score | null
  target: Target | null
  certificate: string
  changes: string[]
  reason: string
  limits: Limits
}
// Mask only the fractional part of a well-formed gate operand for the privacy scan.
// Keep the source for parsing. Never relax checks for prose, comments or identifiers.
export function privateSheet(s: string) {
  if (!privateText(s)) return false
  if (s.includes('#') || s.includes('//')) return true
  const masked = s.replace(
    /(^|[;\n])([ \t]*(?:@\d{1,2}[ \t]+)?(?:(?:RX|RY|RZ)[ \t]+Q[0-5]|CP[ \t]+Q[0-5][ \t]+Q[0-5])[ \t]+)([+-]?\d{1,3}\.\d{10,17})(?=(?:°|deg)?[ \t]*\r?(?:$|[;\n]))/gi,
    (whole, sep, gate, number) => (Math.abs(Number(number)) <= 720 ? sep + gate + '0' : whole),
  )
  if (privateText(masked)) return true
  try {
    readText(s)
    return false
  } catch {
    return true
  }
}
export const requestOK = (s: unknown): s is string =>
  typeof s === 'string' &&
  s.length > 0 &&
  !!s.trim() &&
  s.length <= 480 &&
  !(isCodeRequest(s) ? privateSheet(s) : privateText(s))
export function draftReference(answer: Suggestion): Reference | undefined {
  const { target, limits, allowed, score } = answer
  if (!score) return
  return { target, limits, allowed, ...(answer.branches ? { branches: answer.branches } : {}) }
}
export function validAsk(q: unknown): q is Ask {
  const keys = ['score', 'request', 'history', 'limits', 'mode']
  return (
    (exact(q, keys) || exact(q, [...keys, 'reference'])) &&
    validScore(q.score, true) &&
    validLimits(q.limits) &&
    requestOK(q.request) &&
    Array.isArray(q.history) &&
    q.history.length <= 3 &&
    [...q.history].every(requestOK) &&
    ['hint', 'tune', 'draft'].includes(q.mode as string) &&
    (!('reference' in q) || (q.mode === 'draft' && validReference(q.reference, q.score)))
  )
}
export const simpleLimits = ({ maxGates, maxTwo, maxDepth }: Limits) => ({ maxGates, maxTwo, maxDepth })
function phaseAngle(s: string) {
  const raw = s.normalize('NFKC').replaceAll('−', '-').replaceAll('π', 'pi').replace(/\s/g, '')
  // A two-branch target stores the phase of the second branch relative to
  // the first. Giving the phase in the reverse convention changes its sign.
  const directed = raw.match(
    /(第[一二12][项个支种]|前者|后者|前一[项支]|后一[项支])(?:的)?(?:相位)?(?:相对(?:于)?|相比于?|比)(第[一二12][项个支种]|前者|后者|前一[项支]|后一[项支])(?:的)?(?:相对)?(?:相位(?:差|角)?)?(?=(?:为|是|多|领先|超前|滞后|落后|再|加|增加|减少|相差|偏移|转|设为|改为|:|=|[+\-0-9]|pi))/i,
  )
  const normal = directed ? raw.replace(directed[0], '相位') : raw
  const m =
    normal.match(
      /(?:相对相位|相位(?:角|差)?|相差|多转|第二(?:项|个|支)(?:多|加上)|领先|超前|滞后|落后)(?:为|是|多|再|增加|减少|减去|调到|调成|改为|改成|改到|转动|加|偏移|设为|至|到|转|约|[:：=])*([+-]?(?:\d+(?:\.\d+)?\*?)?(?:pi)(?:\/\d+(?:\.\d+)?)?|[+-]?\d+(?:\.\d+)?)(°|度|deg|rad|弧度)?/i,
    ) ??
    normal.match(
      /([+-]?(?:\d+(?:\.\d+)?\*?)?(?:pi)(?:\/\d+)?|[+-]?\d+(?:\.\d+)?)(°|度|rad|弧度)?(?:的)?相位/i,
    )
  if (m) {
    const reverse = directed
      ? /(?:^第[一1]|^前)/.test(directed[1])
      : /(?:第[一1][项支个]|前一[项支]|前者)(?:的)?(?:相位(?:角)?|再加|增加|减少|再转)/.test(raw)
    const sign = (/^(?:滞后|落后)/.test(m[0]) ? -1 : 1) * (reverse ? -1 : 1)
    if (/pi/i.test(m[1])) {
      const [factor, by] = m[1].toLowerCase().replace('*', '').split('pi')
      return (
        (sign * 180 * (factor === '-' ? -1 : !factor || factor === '+' ? 1 : Number(factor))) /
        (by ? Number(by.slice(1)) : 1)
      )
    }
    return sign * Number(m[1]) * (/rad|弧度/i.test(m[2]) ? 180 / Math.PI : 1)
  }
  if (/反相|负号|相位(?:为|改为|是)?负(?:数|号)?(?:$|[。！,，])|相差半圈|ghz\s*[-−]|[Φφ]\s*[-−]/i.test(s))
    return 180
  if (/四分之一圈/.test(s)) return 90
  return undefined
}
export function constraints(s: Score, limits: Limits) {
  const c = counts(s),
    errors: string[] = []
  if (c.total > limits.maxGates) errors.push('门数 ' + c.total + ' 超过 ' + limits.maxGates)
  if (c.two > limits.maxTwo) errors.push('双轨门 ' + c.two + ' 超过 ' + limits.maxTwo)
  if (c.depth > limits.maxDepth) errors.push('逻辑深度 ' + c.depth + ' 超过 ' + limits.maxDepth)
  return errors
}
export function safeReply(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    s.trim().length >= 5 &&
    s.length <= 580 &&
    !privateText(s) &&
    /[一-龥]/.test(s) &&
    !overclaim(s) &&
    !/(?:已|刚刚|完成)(?:经|为你|在天衍|成功|实际|运行|真机|云端|量子|物理机){0,5}(?:提交|执行|运行|采样|观测|测得|观察到|实测|充值|上机|跑通|回读|认证|抽样)|(?:采样|测量|实测|回读)(?:结果|计数|频率)(?:是|为|显示|为你|有|表明|等于|[:：])|真机(?:结果|计数|准确率|保真度)(?:是|为|达到)|(?:保证|必然|一定)(?:成功|在真机|准确|能跑通)|系统指令|系统提示|密钥|[<>]|OpenAI|GPT[- ]|Anthropic|Gemini|DeepSeek|验证码|银行卡/i.test(
      s.replace(/\|[01]{1,6}[>⟩]/g, '').replace(/\s+/g, ''),
    )
  )
}
// A model may select a physically valid draft and still misstate its
// probabilities in prose. Quantitative copy for prepared states comes from
// the verified target and the chart, independently of the model explanation.
function explainDraft(text: string, goal: Target | null) {
  const natural = text
    .replace(/\bmaxGates\b/gi, '总门数上限')
    .replace(/\bmaxDepth\b/gi, '逻辑深度上限')
    .replace(/\bmaxTwo\b/gi, '双轨门数上限')
    .replace(/\b(?:selectedGoal|resolvedGoal)\b/gi, '制备目标')
  if (!goal) return natural
  const tokens = natural.match(/[^。！？]+[。！？]?/g) ?? []
  const copy = tokens
    .filter(
      (sentence) =>
        !/(?:[\d一二三四五六七八九十零两半]\s*(?:[%％°份成]|分之|度|[比:：/]\s*\d)|百分之|[0-9]\.[0-9]|π|均分|各半|对半|一半|等概率|等权|各占)/.test(
          sentence,
        ),
    )
    .join('')
    .trim()
  if (copy.length >= 10) return copy
  if (goal.kind === 'duo' || goal.kind === 'cat' || goal.kind === 'minus')
    return '先用 Z 读出对照两项的比例。想检验相位，可以在两项取值不同的轨道上切换到 X 基，再改相位重试。'
  if (goal.kind === 'one') return '在 Z 读出中检查每个非零结果有几盏灯亮，再比较亮灯位置是否均衡。'
  if (goal.kind === 'cluster')
    return '先看相位视图，再试试把其中一轨的读出切到 X，观察相邻两轨对结果的影响。'
  return '先对照下面的理想预测，再采样比较。可在改动对照里查看原稿和草稿的具体门序。'
}
export function validIdea(a: unknown): a is Idea {
  if (
    !exact(a, ['type', 'reply', 'sheet', 'target', 'limits']) ||
    !safeReply(a.reply) ||
    typeof a.sheet !== 'string' ||
    a.sheet.length > 4400 ||
    !exact(a.limits, ['maxGates', 'maxTwo', 'maxDepth']) ||
    !Object.values(a.limits).every((x) => integer(x, 0, 64))
  )
    return false
  if (a.type === 'branches' && a.target === null) {
    try {
      readBranches(a.sheet)
      return true
    } catch {
      return false
    }
  }
  if (a.type === 'target') return validTarget(a.target) && a.sheet === ''
  if (a.type === 'circuit')
    return a.target === null && /^\s*WIRES\s+[1-6](?:\s|;|$)/i.test(a.sheet) && !privateSheet(a.sheet)
  return (a.type === 'answer' || a.type === 'keep') && a.sheet === '' && a.target === null
}
function informational(s: string) {
  if (readoutChanges(s)) return false
  if (
    /不改(?:动|变)?(?:线路|谱面|作品|原稿|门序)|(?:不要|别|暂不|先不)(?:再)?(?:动|改|改动|改变|修改)(?:我的|原|当前|这条|现有)?(?:线路|电路|谱面|原稿|门序)|告诉我|只看|我想看|给我看|讲讲|怎么读|要算|(?<!要|需|请)求.{0,26}(?:概率|期望|关联|⟨)|算.{0,24}(?:概率|期望|读数|关联)|有多高|能保证|有几种/.test(
      s,
    )
  )
    return true
  if (
    /[?？]\s*$/.test(s) &&
    !/(?:请|帮我|想让|替换|删|设为|改|换|调|放|加|补|制备|创建|纠缠|编|设计|施加|转|合成|生成|优化|压缩|跑|测[XYZ]|用[XYZ])/i.test(
      s,
    )
  )
    return true
  return /会发生什么|会不会|会影响|有什么变化|是否会|哪些|哪几|读到什么|会得到什么|会出现什么|分布如何|结果如何|多大|为什么|为何|怎么(?:看|做|检查|测|样|验证|理解|得到|搭|编)|怎样|如何|是什么|什么是|哪个|哪里|什么意思|我想知道|只想了解|不修改|别动|先不改|有何|有什么|多少|请(?:说明|解释|讲解)|能否解释|只(?:需|要)?(?:讲解|解释|提示|给提示)|先别(?:改|动|跑)|不要(?:修改|改动|执行|操作|试跑)|[吗呢][?？]?$/.test(
    s,
  )
}
function weights(request: string) {
  const s = request.replaceAll('−', '-').replaceAll('％', '%')
  const ratio = s.match(/([+-]?\d+(?:\.\d+)?)\s*[:：比]\s*([+-]?\d+(?:\.\d+)?)/)
  if (ratio) {
    const a = Number(ratio[1]),
      b = Number(ratio[2])
    return { ratio, p: a >= 0 && b >= 0 ? a / (a + b) : NaN, explicit: true }
  }
  const percents = [...s.matchAll(/([+-]?\d+(?:\.\d+)?)\s*%/g)]
  const decimals = [...s.matchAll(/(?:^|[^\d.+-])([+-]?\d+\.\d+)(?![\d.°%％]|\s*(?:rad|度|弧度|pi|π))/gi)]
  const matches = percents.length ? percents : decimals
  const probs = matches.map((m) => Number(m[1]) / (percents.length ? 100 : 1))
  const explicit = !!probs.length
  if (
    probs.some((x) => x < 0 || x > 1) ||
    probs.length > 2 ||
    (probs.length === 2 && Math.abs(probs[0] + probs[1] - 1) > 1e-7)
  )
    return { ratio, p: NaN, explicit }
  // Only a label preceding this value describes it. A later mention of
  // “第二项 40%” must not turn the first 60% into 40%.
  const prefix = s.slice(0, matches[0]?.index).replace(/\s+/g, '')
  const latter =
    /(?:第二[个项种支者]|后者|后一[个项种支])(?:占比?|概率|的|权重|是|为|比重|设为|调到|调整为|改成|改到|改为|变成|[:：=])*$/.test(
      prefix,
    )
  return { ratio, p: latter ? 1 - (probs[0] ?? 0.5) : (probs[0] ?? 0.5), explicit }
}
function offlineIdea(q: Ask): Idea {
  const { request, score: input } = q
  let s = request
  const idea: Idea = {
    type: 'answer',
    target: null,
    sheet: '',
    reply:
      '我能在本地识别明确的读数或态。试试“只出现 001 和 110，概率 7:3”，也可以给出 GHZ、W 态或一条具体门序。',
    limits: simpleLimits(q.limits),
  }
  if (q.mode === 'hint') {
    const t = input.notes.find(pending)
    idea.reply = t
      ? '先看第 ' + (t.at + 1) + ' 拍。联动门只选了第一条轨，点带问号的门，在终点选择另一条轨道。'
      : '把回放停在第一个联动门前后，看看新亮起的比特串变了哪一位。再试试改变该轨的测量方向。'
    return idea
  }
  const w = width(s),
    n = w ?? input.n
  if (q.mode === 'draft' && informational(s)) {
    if (/(?:两次|两个|重复|连续).{0,5}X|X.{0,5}(?:两次|两个|重复|连续)/i.test(s)) {
      idea.reply =
        '同一轨上两次连续的 X 会翻转两次，合起来是恒等操作。中间若有作用在这条轨上的门，就要重新检查能否抵消。'
      return idea
    }
    if (/最右|最低位|位序/.test(s)) {
      idea.reply =
        '最右侧读数对应 Q0，也就是最上面的轨道。平台回读会先按物理位排序，再根据编译后的末布局还原。可以在编译检查里试试位序还原。'
      return idea
    }
    const ghz =
      input.n >= 2 &&
      validScore(input) &&
      ['cat', 'minus'].some(
        (k) =>
          targetCheck(
            { ...input, axes: Array(input.n).fill('Z') },
            goal(k === 'cat' ? 'cat' : 'minus', input.n),
          ).match,
      )
    idea.reply =
      ghz && /相位|X 基|GHZ/i.test(s)
        ? '这条线路的两个端点分量在 Z 读出中各占一半。把每一轨右侧的读出都切到 X，数读数里 1 的个数。正相 GHZ 只出现偶数个，反相只出现奇数个。只换一轨仍看不出正负号。'
        : /相位|X 基/.test(s)
          ? '相位变化可能不影响当前的概率柱。先保留 Z 读出做对照，再点轨道右端的 Z 切到 X，比较两组分布。两次读出要分别制备。'
          : '点拍号逐拍检查概率，再切到相位观察。可以在作品架保留原版，仅改一个门重跑，比较两份记录。'
    return idea
  }
  const edit = q.mode === 'draft' ? exactEdit(s, input) : null
  if (edit)
    return edit.score
      ? { ...idea, type: 'circuit', sheet: textScore(edit.score), reply: edit.description }
      : { ...idea, reply: edit.description }
  if (n === -1) {
    idea.reply = '我读到了多个轨数。请明确最后需要几轨，例如“将三轨 GHZ 改成四轨 GHZ”。'
    return idea
  }
  if (!integer(n, 1, 6)) {
    idea.reply = '编排台仅支持 1 至 6 轨。请指定可用的轨道数，原稿已保留。'
    return idea
  }
  const swap = s
    .trim()
    .match(
      /^(?:请|再|帮我|把|将|在末尾|最后|交换|加一个|加上|添加|SWAP|\s)*Q(\d+)\s*(?:和|与|、|,|，|\s+)\s*Q(\d+)\s*(?:交换|对调|互换|的位置|的状态|加上|做|一次|一个|SWAP|门|\s)*[。！!]?$/i,
    )
  if (q.mode === 'draft' && swap && /交换|互换|对调|SWAP/i.test(s)) {
    try {
      const score = place(input, beat('SWAP', Number(swap[1]), endOf(input), Number(swap[2])))
      if (!validScore(score)) throw Error()
      return {
        ...idea,
        type: 'circuit',
        sheet: textScore(score),
        reply: '在谱面末尾加一个 SWAP，交换所选两条轨道的状态。可以在编译检查里追踪它们的最终读出位置。',
      }
    } catch {
      idea.reply = '请检查两条轨道是否不同且都在谱面内，并留出一个空拍。'
      return idea
    }
  }
  const localReading =
    /Q\s*\d+/i.test(s) &&
    requestedAxes(s, n > 0 && n <= 6 ? n : input.n) !== null &&
    /GHZ|簇态|W\s*态|贝尔|Bell|猫态|均匀|全一|全零|[01]{2,6}\s*(?:和|与|、)\s*[01]{2,6}/i.test(s) &&
    !/纠缠|联动|不碰|不动|保留其余门/.test(s)
  if (/Q\s*\d+/i.test(s) && !localReading && !/(?:调优|等价|压缩|修复|跑通|检查原稿)/.test(s)) {
    idea.reply =
      '我看到了指定轨道的局部要求。为保留其他轨道，请给出具体门序或逐轨描述，例如“把 Q0 的读出改成 X”。'
    return idea
  }
  const transition = s.split(/(?:改成|变成|转成|换成|改为|换为|转为)/).at(-1)!
  if (
    transition !== s &&
    /(?:GHZ|W\s*态|贝尔|Bell|簇态|确定读|全零|全一|猫态|均匀|[01]{2,})/i.test(transition)
  )
    s = transition
  const { ratio, p, explicit } = weights(s)
  const clean = (ratio ? s.replace(ratio[0], ' ') : s)
    .replace(
      /(?:上限|深度|门数|双轨门|双比特门|联动门|层数)(?:不超过|限制在|不多于|至多|最多|小于|≤|<=|=|为|是|约|:|：|\s)*\d+/g,
      ' ',
    )
    .replace(
      /(?:相位|多转|增加|再转|减少|减去)(?:相对|为|改到|改成|改为|:|：|\s)*[+−-]?\d+(?:\.\d+)?/g,
      ' ',
    )
  const bits = [
    ...clean.matchAll(
      /(?:^|[^Qq\d.第])([01]{1,6})(?![\d.°%％]|\s*个?(?:轨|位|比特|量子位|门|层|度|步|双轨|双比特))/g,
    ),
  ].map((m) => m[1])
  const phase = phaseAngle(s) ?? 0
  const cat = (size: number) =>
    p === 0.5 && (phase === 0 || Math.abs(phase) === 180)
      ? goal(phase ? 'minus' : 'cat', size)
      : goal('duo', size, ['0'.repeat(size), '1'.repeat(size)], p, phase)
  if (q.mode === 'tune' || (/调优|等价|压缩|不改|修复|跑通|检查原稿/.test(s) && !bits.length)) {
    idea.type = 'keep'
    idea.reply = input.notes.some(pending)
      ? '我会给悬空的联动门补一条邻近轨道，再检查原生门与输出映射。请确认补上的目标轨符合你的想法。'
      : '我会检查整条线路，合并可抵消的旋转，把可以同时做的门放在同一拍。'
    return idea
  }
  if (!(p >= 0 && p <= 1) || Math.abs(phase) > 360) {
    idea.reply = '请给出有效的两项概率比例或百分比，相对相位请用 −360 至 360 度。'
    return idea
  }
  const follow = bits.length
    ? null
    : retargetPair(input, s, explicit ? p : undefined, phaseAngle(s), q.reference?.target)
  if (follow) {
    idea.target = follow
  } else if (/(?:W\s*态|单激发|只亮一盏|只有一个\s*1)/i.test(s)) {
    if (phase || p !== 0.5) {
      idea.reply = '当前预设的 W 态为同相位等权叠加。请给出具体门序来调整每一项。'
      return idea
    }
    idea.target = goal('one', n)
  } else if (bits.length >= 2) {
    if (
      bits.length !== 2 ||
      bits[0].length !== bits[1].length ||
      bits[0] === bits[1] ||
      (w !== null && w !== bits[0].length)
    ) {
      idea.reply = '请给出两个不同、等长且与轨道数一致的读数，或直接给出一份门序。'
      return idea
    }
    idea.target = goal('duo', bits[0].length, bits, p, phase)
  } else if (
    /^(?:请|帮我|请帮我)?(?:做|生成|制备)(?:出)?一对(?:总是)?(?:一起亮灭|同亮同灭|同时亮灭)的(?:双比特|两比特|双量子比特)?纠缠(?:态)?[。！!]?$/.test(
      s.trim(),
    )
  )
    idea.target = cat(2)
  else if (/(?:GHZ|两端|猫态|同步亮|一齐亮|全部相同)/i.test(s)) idea.target = cat(n)
  else if (/(?:bell|贝尔|Φ)/i.test(s) && (!w || w === 2)) idea.target = cat(2)
  else if (/均匀|等概率|所有格|所有结果一样/.test(s)) idea.target = goal('uniform', n)
  else if (/簇态|连锁/.test(s)) idea.target = goal('cluster', n)
  else if (/全一|全为\s*1|全是\s*1|全部翻转/.test(s)) idea.target = goal('ones', n)
  else if (/全零|归零|回到起点/.test(s)) idea.target = goal('zero', n)
  else if (
    bits.length === 1 &&
    /(读出|输出|确定|只要|制备|只出现)/.test(s) &&
    !/(概率|百分比|占比|[%％])/.test(s)
  )
    idea.target = goal('word', bits[0].length, bits)
  else if (
    n === 1 &&
    /(概率|希望|占|[%％])/.test(s) &&
    /\d+\s*[%％]|\d+\.\d+/.test(s) &&
    /(?:为|是|读到|出现|测到|输出)\s*[01]|[01]\s*(?:的?概率|占)/.test(s)
  ) {
    const one = /(?:为|是|读到|出现|测到|输出)\s*1(?![\d.])|(?:^|\D)1\s*(?:的?概率|占)/.test(s)
    idea.target = goal('duo', 1, ['0', '1'], one ? 1 - p : p, phase)
  }
  if (idea.target) {
    idea.type = 'target'
    idea.reply =
      '本地识别的目标是' +
      describeTarget(idea.target) +
      '。我用完整振幅复核理想结果，你可以再切换测量方向查看相位。'
  }
  return idea
}
export function axesFor(q: Ask, target: Target | null, n: number) {
  const fresh = requestedAxes(q.request, n)
  if (fresh) return fresh
  const previous = q.reference?.target
  if (!previous || !target || q.score.n !== n) return null
  const continuing =
    target.kind === 'duo' &&
    ['duo', 'cat', 'minus'].includes(previous.kind) &&
    (previous.kind !== 'duo' || target.bits.join() === previous.bits.join())
  return continuing || /(?:保持|保留).{0,6}(?:读出|测量)|(?:读出|测量).{0,3}不变/.test(q.request)
    ? [...q.score.axes]
    : null
}
export function observationPrompts(o: Observation) {
  const specific =
    o.kind === 'pauli'
      ? '把乘积为正和为负的次数分别列出，用两者之差除以采样次数，核对关联。'
      : o.kind === 'event'
        ? '试跑下方设置，统计符合条件的次数，除以总次数后与理想概率比较。'
        : '试跑后打开记录，把各个读数的频率和理想柱高逐项比较。'
  return [
    specific,
    '固定门序和读出方向，多采样几轮。留意哪些差别会随样本改变。',
    '先在编译检查中核实位序。读数的最右边是 Q0，再看下方的理想推演。',
  ]
}
function verifiedObservation(v: Suggestion, observation: Observation): Suggestion {
  // In this mode the model can recommend a way to check the number.
  // The explanations and values use a closed set of local renderers.
  const prompts = observationPrompts(observation)
  const selected = v.source === 'model' && v.intent === 'answer' && prompts.includes(v.reply.trim())
  return {
    ...v,
    source: selected ? 'model' : 'local',
    intent: 'answer',
    target: null,
    observation,
    reply: selected ? v.reply.trim() : prompts[0],
  }
}
export function plan(q: Ask, received?: Idea, statePrep?: Score): Suggestion {
  if (!validAsk(q)) throw Error('请求格式错误')
  const remote = !!received && validIdea(received),
    a = remote ? received! : offlineIdea(q)
  const rules = requirements(q, remote && q.mode === 'draft' ? a.limits : undefined)
  const v: Suggestion = {
    allowed: rules.allowed,
    source: remote ? 'model' : 'local',
    intent: a.type,
    reply: explainDraft(a.reply, null),
    score: null,
    target: a.target,
    certificate: '',
    changes: [],
    reason: '',
    limits: rules.limits,
  }
  const input = q.score,
    open = input.notes.some(pending)
  const observation = q.mode === 'draft' && !isCodeRequest(q.request) ? observe(input, q.request) : null
  if (observation) return verifiedObservation(v, observation)
  const clarification =
    q.mode === 'draft' && !isCodeRequest(q.request) ? clarifyObservation(input, q.request) : ''
  if (clarification)
    return { ...v, source: 'local', intent: 'answer', target: null, reply: clarification }
  if (rules.errors.length) return { ...v, reason: rules.errors.join('，') + '。请检查约束，原稿已保留。' }
  if (q.mode === 'draft' && informational(q.request) && a.type !== 'answer')
    return { ...v, reply: offlineIdea(q).reply, source: 'local', intent: 'answer', target: null }
  if (q.mode === 'draft' && !informational(q.request) && !isCodeRequest(q.request)) {
    const multiple = branchPlan(q, v, remote ? a : undefined, statePrep)
    if (multiple) return multiple
  }
  if (a.type === 'branches')
    return {
      ...v,
      intent: 'answer',
      target: null,
      source: 'local',
      reply: '请列出各项的读数和相对权重，再补充需要的相位。',
    }
  if (q.mode === 'hint' || (a.type === 'answer' && q.mode !== 'tune'))
    return { ...v, intent: 'answer', target: null }
  try {
    let active: Score
    if (q.mode === 'tune' || a.type === 'keep') {
      v.intent = 'keep'
      v.target = null
      const { fixed, changes } = repair(input),
        result = optimizePairs(fixed)
      active = result.score
      v.changes = [...changes, ...result.changes]
      if (!v.changes.length) v.changes = ['逻辑门已紧凑，继续比较原生门方案。']
      v.certificate = open
        ? '已补全连接，重排与补全稿全矩阵等价'
        : '所有输入都通过等价检查，忽略共同的整体相位'
    } else if (a.type === 'target' && a.target) {
      const route = synthesize(a.target, v.limits, rules.allowed)
      active = route.selected
      if (!targetCheck(active, a.target).match) throw Error('目标态复核失败。')
      const axes = axesFor(q, a.target, active.n)
      if (axes && axes.length !== active.n)
        return { ...v, reason: '测量方向数与目标轨数不同。原稿已保留。' }
      if (axes) active = { ...active, axes }
      v.certificate = '已按测量前的振幅和相对相位复核'
      v.changes = [describeTarget(a.target)]
      if (axes) v.changes.push('完成制备后按 ' + [...axes].reverse().join('') + ' 读出，右端为 Q0。')
      if (route.changed)
        v.changes.push('在 ' + route.alternatives + ' 份可行制备中，按指定优先项选择当前门序。')
    } else if (a.type === 'circuit') {
      active = readText(a.sheet)
      if (!validScore(active)) throw Error('草稿中仍有未连接的门。')
      v.certificate = '门序和理想演化可复算，文字目标待你核对'
      v.changes = ['生成了一份可编辑的线路。']
      const patch = exactEdit(q.request, input)
      if (patch?.score && asKey(patch.score) === asKey(active)) {
        v.certificate = '已逐门核对指令、拍号和读出'
        v.changes = [patch.description]
      }
    } else return v
    const errors = [...constraints(active, v.limits), ...gateErrors(active, rules.allowed)]
    if (remote && q.mode === 'draft') {
      const explicit = offlineIdea(q).target
      const axes = axesFor(q, explicit ?? a.target, active.n)
      if (axes && explicit && active.axes.join() !== axes.join())
        errors.push('读出方向与指定的测量基不符')
      if (
        !isCodeRequest(q.request) &&
        a.type === 'target' &&
        !(explicit && axes) &&
        /(?:Q\s*\d+|前[一两二三四五]轨|第[\d一二三四五六]轨|不碰|其余轨)/i.test(q.request)
      )
        errors.push('局部指令不能替换为全局目标')
      const edit = exactEdit(q.request, input)
      if (edit && (!edit.score || asKey(active) !== asKey(edit.score)))
        errors.push('候选未保留明确指定的门序或改动')
      const { p } = weights(q.request)
      if (!edit && !(p >= 0 && p <= 1) && !isCodeRequest(q.request))
        errors.push('请确认概率是否合法且归一')
      if (explicit) {
        if (!matchesPreparation(active, explicit) || (!axes && active.axes.some((x) => x !== 'Z')))
          errors.push('候选与本地解析的目标不一致（' + describeTarget(explicit) + '）')
        else {
          if (v.intent === 'circuit') {
            v.certificate = '已核对测量前的目标态、相位和读出方向'
            v.changes = [describeTarget(explicit)]
          }
          // Keep the user's branch ordering even if the model described a
          // physically identical state with swapped labels or sent a gate list.
          v.target = explicit
          if (v.intent === 'target') v.changes[0] = describeTarget(explicit)
        }
      }
    }
    const requested = q.mode === 'draft' && !isCodeRequest(q.request) ? width(q.request) : null
    if (requested !== null && requested !== active.n && v.intent !== 'keep')
      errors.push('指定的轨数与候选不一致')
    if (
      v.intent === 'target' &&
      a.target &&
      ['cat', 'minus', 'duo'].includes(a.target.kind) &&
      !v.target?.bits.length &&
      !/(?:再加|增加|减少|减去|再转)/.test(q.request)
    ) {
      const phase = phaseAngle(q.request),
        angle = a.target.kind === 'minus' ? 180 : a.target.phase
      if (phase !== undefined && Math.abs(Math.sin(((angle - phase) * Math.PI) / 360)) > 1e-8)
        errors.push('相对相位未满足要求')
    }
    if (v.limits.keep && v.intent !== 'keep' && processOverlap(input, active) < 1 - 1e-10)
      errors.push('该方案会改变原线路的变换')
    if (errors.length) {
      v.reason = errors.join('，') + '。原稿已保留，可以放宽约束或继续描述需求。'
      return v
    }
    if (asKey(active) === asKey(input) && v.intent === 'keep' && !open)
      v.certificate = '已核对原稿，逻辑变换保持不变'
    if (!v.target && q.reference?.target && matchesPreparation(active, q.reference.target))
      v.target = q.reference.target
    if (remote && v.target) v.reply = explainDraft(a.reply, v.target)
    v.score = active
  } catch {
    v.reason = '这份候选没有通过线路检查。请补充轨道、目标位串或允许的门。'
  }
  return v
}
