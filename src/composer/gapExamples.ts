import { answerFor, puzzles } from './puzzles.ts'
import { beat, score } from './score.ts'
import { createDeck } from './gaps.ts'

export const rounds = [
  {
    name: '合奏',
    brief: '让 000 和 111 平分读数，两个分量的相位相同。',
    s: score(3, [beat('H', 0, 0), beat('CX', 0, 2, 1), beat('CX', 1, 4, 2)]),
    hide: [0, 2],
  },
  {
    name: '半圈',
    brief: '概率已经对齐了？看看两项的相位，再换个读出试试。',
    s: score(2, [beat('H', 0, 0), beat('CX', 0, 2, 1), beat('Z', 1, 4)]),
    hide: [2],
  },
  {
    name: '回声',
    brief: '两次 H 之间少了一块，最后要让 1 的概率达到 100%。',
    s: answerFor(puzzles[2]),
    hide: [1],
  },
  {
    name: '倾斜',
    brief: '还原 7 比 3 的两项叠加。留意哪一项领先四分之一圈。',
    s: answerFor(puzzles[9]),
    hide: [0, 1, 3],
  },
  {
    name: '和声',
    brief: '每个读数等重，按照相邻的 11 对数改变符号。',
    s: answerFor(puzzles[8]),
    hide: [0, 3, 4, 6],
  },
  {
    name: '接力',
    brief: '从最初亮起的一条轨道开始，让六条轨道一起翻转。',
    s: answerFor(puzzles[11]),
    hide: [1, 2, 3, 5],
  },
]

export function exampleDeck(i: number) {
  const r = rounds[i]
  if (!r) throw Error('未知的缺拍示例。')
  return createDeck(r.s, r.hide, 10541 + i * 713)
}
