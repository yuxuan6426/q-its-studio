import { candidates, distribution, matchRate, percent } from './physics.ts'

export const titles = {
  observe: '观察读数',
  reason: '记录理由',
  probe: '设计测量',
  forecast: '写下预测',
  verify: '换基验证',
  swap: '真机排查',
  diagnose: '设计对照',
  debrief: '核对证据',
  transfer: '独立挑战',
  summary: '实验报告',
}
export type Step = keyof typeof titles
export type Mode = 'quick' | 'full'
export const modes = { quick: '快速导览', full: '完整探究' }
export const paths: Record<Mode, Step[]> = {
  quick: ['observe', 'reason', 'verify', 'swap', 'debrief', 'transfer', 'summary'],
  full: [
    'observe',
    'reason',
    'probe',
    'forecast',
    'verify',
    'swap',
    'diagnose',
    'debrief',
    'transfer',
    'summary',
  ],
}
export const chapters = [
  { title: '观察预测', steps: ['observe', 'reason', 'probe'] },
  { title: '换基验证', steps: ['forecast', 'verify'] },
  { title: '真机排查', steps: ['swap', 'diagnose', 'debrief'] },
  { title: '迁移挑战', steps: ['transfer'] },
  { title: '实验报告', steps: ['summary'] },
]
export const chapterOf = (step: Step) => chapters.findIndex((c) => c.steps.includes(step))
export type PickMap = Record<string, string>
export type Choice = readonly [string, string]
export type Question = { key: string; title: string; options: readonly Choice[] }
export function item(key: string, title: string, options: readonly Choice[]): Question {
  return { key, title, options }
}

export const claims: Choice[] = [
  ['same', '是，两组一定是同一个量子态'],
  ['different', '否，两组一定是不同的量子态'],
  ['open', '仅凭这些读数还无法判断'],
]
export const reasonOptions: Record<string, Choice[]> = {
  same: [
    ['match', '两组都只出现了 00 和 11'],
    ['entangled', '两组的读数总相同，说明纠缠方式一样'],
    ['shape', '两张图的柱高很接近'],
  ],
  different: [
    ['difference', '00 的计数相差了 9 次'],
    ['peak', 'A 的 11 更多，B 的 00 更多'],
    ['backend', '两组来自不同的仿真器'],
  ],
  open: [
    ['ambiguous', '不同的制备过程可能给出相同的分布'],
    ['volume', '每组只有 128 次，多测几次就能确定'],
    ['vague', '我还分不清计数和量子态的关系'],
  ],
}
export const guidance = {
  match: '只让两位读数保持相同，有多少种办法能做到？',
  entangled: '两个人照着同一枚硬币记数，也总会相同。这条规则需要纠缠吗？',
  shape: '如果两组的柱高恰好相等，你还想检查制备过程的哪个细节？',
  difference: '把同一枚硬币分两批各抛 128 次，正面次数一定相等吗？',
  peak: '如果再取一批样本，最高的那根柱子一定还在原来的位置吗？',
  backend: '让两种仿真器执行同一份理想线路，换工具本身会改变目标态吗？',
  ambiguous: '试着构造一种只需要硬币和两个记号的制备。它能复现哪些读数？',
  volume: '假如两种制备对四种读数的概率完全一样，多测几次还能区分它们吗？',
  vague: '一次测量给出一对标签。把许多对标签放在一起，你能直接数出什么？',
} as const
export type Reason = keyof typeof guidance
export const probes: Choice[] = [
  ['more', '仍测 Z 基，把每组次数扩大十倍'],
  ['permute', '交换读数的左右位置，再比较一次'],
  ['fresh', '重新制备，两位都换到 X 基测量'],
  ['reuse', '在刚才已测完的样本上继续测 X 基'],
]
export const probeNotes: Record<string, string> = {
  more: '更多样本能减小频率波动，但若候选给出同样的概率，仍分不出它们。',
  permute: '互换左右只会调换 01 和 10 两格。两组这两格都为零。',
  fresh: '你保留了制备方法，只改变测量方式。这能检验候选在另一组基下的预言。',
  reuse: 'Z 测量已经改变了样本。应重新制备一批，再按新方式读取。',
}
export const rates: Choice[] = [
  ['all', '总相同'],
  ['none', '总不同'],
  ['half', '各占一半'],
  ['unsure', '不确定'],
]
export const verdicts: Choice[] = [
  ['proven', '两组的 Z 基读数足以确认同一个态'],
  ['distinct', '只看 Z 基无法判断，换到 X 基可区分这三个理想候选'],
  ['certain', '只要测过 Z 和 X，就能还原任意量子态'],
]
export const evidenceChoices: Choice[] = [
  ['amount', '两组采样次数相同'],
  ['phase', '相对相位会影响换基后的干涉，经典混合只对概率取平均'],
  ['newdata', '计算出来的曲线等于新增的真机观测'],
]
export const hardwareChoices: Choice[] = [
  ['swap', '只是显示顺序反了，换回来就能恢复预期'],
  ['broken', 'CZ 门一定出了故障'],
  ['limited', '结果偏离目标，单靠位序解释不了，还需对照实验'],
  ['unentangled', '它一定没有纠缠'],
]
export const hardwareNotes: Record<string, string> = {
  swap: '调换的仅是 01 与 10，00 和 11 的计数都保留了。',
  broken: '同一种读数可能由完全不同的过程造成。只凭这一份记录不能定位到某个门。',
  limited: '你把观测和原因分开了。下一步要让不同解释给出不同的预期。',
  unentangled: '有些纠缠态在 Z 基下总给出异值。同值率偏低不足以否定纠缠。',
}
export const checks: Choice[] = [
  ['ZZ_rate', '两位都测 Z，只比较同值率'],
  ['XX_rate', '两位都测 X，只比较同值率'],
  ['ZX_right', 'Q7 测 Z、Q1 测 X，记录 Q1 读到 0 的比例'],
  ['XX_right', '两位都测 X，记录 Q1 读到 0 的比例'],
  ['XZ_left', 'Q7 测 X、Q1 测 Z，记录 Q7 读到 0 的比例'],
]
export const diagnoses: Choice[] = [
  ['one-half', '甲为 100%，乙为 50%'],
  ['half-one', '甲为 50%，乙为 100%'],
  ['half-half', '两者都是 50%'],
  ['one-one', '两者都是 100%'],
]
export const transferItems = [
  item('limit', '只凭这一份 Z 基记录，能确认制备了 Ψ⁺ 吗？', [
    ['yes', '能，读数总是相反'],
    ['no', '不能，其他制备也可能产生这种分布'],
    ['size', '这次不能，继续测 Z 就一定能确认'],
  ]),
  item('example', '哪种不含纠缠的制备也能给出相同的理想分布？', [
    ['both', '两位各自独立抛一枚公平硬币'],
    ['same', '等概率准备 00 或 11'],
    ['anti', '等概率准备 01 或 10'],
  ]),
  item('test', '要区分 Ψ⁺ 与对应的经典混合，你会怎样测？', [
    ['more', '重新制备，增加 Z 基测量次数'],
    ['XX', '重新制备，两位都测 X 基'],
    ['ZX', '重新制备，一位测 Z，另一位测 X'],
  ]),
  item('psi', '按你选择的检查，Ψ⁺ 的同值率是多少？', rates),
  item('mix', '对应的经典混合呢？', rates),
]
export type Answers = Partial<Record<Step, PickMap>>
export function questions(step: Step, answers: Answers, mode: Mode): Question[] {
  switch (step) {
    case 'observe':
      return [item('claim', '两组制备的量子态相同吗？', claims)]
    case 'reason':
      return [
        item('why', '你做出判断的主要依据是什么？', reasonOptions[answers.observe?.claim ?? ''] ?? []),
      ]
    case 'probe':
      return [item('next', '只够再做一种检查，你会选哪种？', probes)]
    case 'forecast':
      return candidates.map((k) => item(k, '制备 ' + k + ' 在 X 基下的同异关系', rates))
    case 'verify':
      return [
        item('revision', '现在，你会怎样判断？', verdicts),
        ...(mode === 'full' ? [item('evidence', '最能支持你结论的理由是？', evidenceChoices)] : []),
      ]
    case 'swap':
      return [item('cause', '这份真机记录支持哪项结论？', hardwareChoices)]
    case 'diagnose':
      return [
        item('design', '怎样检查，才能区分这两个理想对照？', checks),
        item('expect', '这项统计量会怎样变化？', diagnoses),
      ]
    case 'debrief':
      return []
    case 'transfer':
      return transferItems
    case 'summary':
      return []
  }
}
export function describe(q: Question, code?: string) {
  return q.options.find(([key]) => key === code)?.[1] ?? '尚未选择'
}
export function revisionNote(a: Answers) {
  const early = a.observe?.claim === 'open',
    late = a.verify?.revision === 'distinct'
  const evidence = a.verify?.evidence
  if (late) {
    const action = early ? '你保留了最初的判断。' : '你修订了最初的判断。'
    if (evidence === 'amount')
      return (
        action +
        '结论和预期相符，但相同的采样次数只说明实验规模一致。换基后对比不同相位才给出了区分依据。'
      )
    if (evidence === 'newdata')
      return action + '结论可以成立，证据来源还需更正。旋转曲线是理想计算，归档中没有 X 基实测。'
    return action + '改变测量基后，原来相同的预言分开了。'
  }
  if (a.verify?.revision === 'certain')
    return '这三种候选的差异在 X 基中可见。任意未知态还可能有未被测到的其他分量。'
  return 'A 和 B 的相对相位不同，Z 基分布却相同。这构成了一个直接反例。'
}
export function forecastNotes(a: Answers) {
  return candidates.map((k) => ({
    key: k,
    expected: percent(matchRate(distribution(k, 90))),
    prediction: describe(item(k, k, rates), a.forecast?.[k]),
    supported: a.forecast?.[k] === { A: 'none', B: 'all', C: 'half' }[k],
  }))
}
export function diagnosticNote(a: Answers) {
  const x = a.diagnose
  if (!x) return ''
  const canDistinguish = x.design === 'ZX_right' || x.design === 'XX_right'
  if (!canDistinguish)
    return '你选择的指标在甲和乙中都是 50%。改看 Q1 在 X 基下的边缘分布，就能让预期分开。'
  return (
    (x.expect === 'one-half'
      ? '你的两项预期都与计算一致。'
      : '你选到了有区分力的指标，再对照两项预期。') +
    '只要测 Q1 的 X 分量并单独计数，Q7 的基就不影响这里的区分。'
  )
}
export function assess(a: Answers) {
  const t = a.transfer
  if (!t) return []
  return [
    {
      dimension: '判断证据边界',
      supported: t.limit === 'no',
      explanation: '仅看 Z 基的 01 和 10，无法确认 Ψ⁺。只要两个候选的概率相同，增加 Z 基样本也无法区分。',
    },
    {
      dimension: '构造经典反例',
      supported: t.example === 'anti',
      explanation:
        '抛一次公平硬币，正面准备 01，反面准备 10。它给出相同的 Z 基分布，全程只需共享一个经典随机数。',
    },
    {
      dimension: '设计检查并预测',
      supported: t.test === 'XX' && t.psi === 'all' && t.mix === 'half',
      explanation:
        (t.test === 'ZX'
          ? '一侧换基时，两种候选的四种结果都等可能。'
          : t.test === 'more'
            ? '原测量下两者的同值率都是 0。'
            : '') +
        '在新副本上两位都测 X，Ψ⁺ 的结果总相同，经典混合有一半相同。测量方法和两项预期需要一起成立。',
    },
  ]
}
