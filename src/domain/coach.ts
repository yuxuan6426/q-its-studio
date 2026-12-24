import { guidance, type Reason } from './lesson.ts'

// Closed grammar. Only a complete, reviewed question assembled from two
// compatible clauses for this specific reason can leave the server.
const families: Record<Reason, [string[], string[]]> = {
  match: [
    ['如果让两路记录共用一次抽签的结果', '如果每次都让两个人照同一张卡片读数'],
    ['哪些格子会一直空着', '会有哪些读数组合'],
  ],
  entangled: [
    ['如果两人事先约好照同一枚硬币记数', '若两路结果都来自同一个随机开关'],
    ['能怎样复现读数之间的关系', '还需要哪些线索才能判断制备方式'],
  ],
  shape: [
    ['如果两根柱子的高度只相差一点', '假如两批数据看起来几乎重合'],
    ['你会怎样检验这种相似性', '还需要了解哪些实验条件'],
  ],
  difference: [
    ['若两批样本都来自同一枚硬币', '假设用同一套设置再做两轮实验'],
    ['哪种差别可能只是偶然波动', '你会怎样检查计数的变化'],
  ],
  peak: [
    ['如果重复原来的实验', '假如交换两批采样的先后顺序'],
    ['最高的柱子一定出现在原处吗', '能否提前确定哪根柱子更高'],
  ],
  backend: [
    ['如果把同一条理想线路交给两台仿真器', '如果只替换仿真工具而保留线路'],
    ['哪些设置应该保持一致', '你会怎样核对两边的预期'],
  ],
  ambiguous: [
    ['若要给出另一种制备方案', '如果只用一枚硬币决定两路读数'],
    ['你会怎样安排每次的准备步骤', '你会如何检验它给出的分布'],
  ],
  volume: [
    ['若两种解释给出的概率恰好相同', '假设两种制备对每格的预言都一样'],
    ['重复相同的测量能带来什么新信息', '怎样让它们做出不同的预言'],
  ],
  vague: [
    ['把每一轮的两个标签写成一行', '把每一次出现的结果填进表格'],
    ['怎样从中读出柱子的高度', '你会先比较哪两格的数字'],
  ],
}
export const validReason = (k: unknown): k is Reason =>
  typeof k === 'string' && Object.hasOwn(guidance, k)
export function available(reason: Reason) {
  const [start, end] = families[reason]
  return start.flatMap((a) => end.map((b) => a + '，' + b + '？'))
}
export function acceptQuestion(reason: Reason, value: unknown): value is string {
  return typeof value === 'string' && available(reason).includes(value)
}
export function prompt(reason: Reason) {
  const [start, end] = families[reason]
  return `给量子实验初学者生成一句启发式追问。教学目标是“${guidance[reason]}”
从下面两组中各挑一个最合适的片段，逐字组合成一个中文问句。只允许输出“首句，尾句？”这一行，使用中文逗号和问号，不要引号、编号和解释。
首句组：${start.join('／')}
尾句组：${end.join('／')}`
}
