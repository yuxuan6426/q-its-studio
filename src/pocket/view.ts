import { ordered, label, type Score, type Basis } from '../composer/score.ts'
import { omissionReport } from '../composer/omit.ts'

export function omitView(source: Score, skip: number[], axes: Basis[]) {
  const input = { ...source, axes },
    notes = ordered(source.notes)
  if (!skip.length)
    return {
      score: input,
      result: null,
      heading: notes.length ? '试着改变一个条件' : '从全零开始',
      description: notes.length
        ? '试着关掉第 ' +
          (notes[0].at + 1) +
          ' 拍的 ' +
          label(notes[0]) +
          '。读数相同时，看看相位或完整变换有没有不同。'
        : '点读出字母，在 Z、X、Y 之间轮换。',
    }
  const result = omissionReport(input, skip)
  const text: Record<string, [string, string]> = {
    equivalent: ['完整变换相同', '允许一个共同的整体相位，已核对所有输入列。中间拍的状态仍可能不同。'],
    state: ['读数没变，制备态变了', '试试下方建议的读出方向。某一组测量的概率相同，不足以确定两态相同。'],
    process: [
      '只看全零输入会漏掉差别',
      '当前制备态看不出差异，但完整变换有差别。可以到编排台换一组初始输入。',
    ],
    readout: ['末拍概率发生了变化', '保持同一组读出方向，让原稿和新稿都从全零出发，结果就能分辨。'],
    small: ['存在细微差别', '残差超过 10⁻¹¹，尚未达到 10⁻⁸ 的演示分辨率。'],
  }
  const [heading, description] = text[result.verdict]
  return { score: result.modified, result, heading, description }
}
