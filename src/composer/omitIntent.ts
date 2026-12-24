import { numeral } from './requests.ts'
import { ordered, validScore, type Score } from './score.ts'

// Questions compare two copies. Imperatives such as "删除第 2 拍的 X"
// still go to the edit assistant and keep its constraints.
export function omitIntent(s: Score, question: string): { off: number[] } | { issue: string } | null {
  const q = question
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[?。!]+$/, '')
    .replace(/^(?:请问|帮我看看|我想知道|我想试试|我想看|试一下|试试|请)/, '')
  if (
    /^(?:拆门试听|找出?能(?:消去|抵消|一起省掉)的门|哪些门(?:可以|能)(?:成对|一起|互相)?(?:取消|删掉|去掉|消去|抵消|省掉)|有没有可以抵消的门)$/.test(
      q,
    )
  ) {
    if (!validScore(s) || !s.notes.length) return { issue: '请先放门并补完所有连线。' }
    return { off: [] }
  }
  const phrase = q.replace(/^(?:假如|如果|假设|把|要是)/, '').replace(/^把/, '')
  const mode =
    phrase.match(
      /^(?:拿掉|去掉|删去|删掉|移除|关掉|关闭|停用|跳过|不加)(.+?)[,、]?(?:会怎样|会怎么样|会有什么变化|会发生什么|会如何|会变吗|有什么影响|行吗|可以吗|有区别吗|结果会变吗|有什么区别)$/,
    ) ??
    phrase.match(
      /^(.+?)(?:能不能|能|可以|能否)(?:同时|一起|互相)?(?:拿掉|去掉|删去|删掉|移除|关掉|删除|删|省掉|省略|跳过|抵消)(?:吗|呢)?$/,
    ) ??
    phrase.match(
      /^(.+?)(?:拿掉|去掉|删去|删掉|移除|关掉|关闭|停用|跳过)(?:以后|后|之后)?[,]?(?:会怎样|会怎么样|会有什么变化|会发生什么|会如何|会变吗|有什么影响|行吗|可以吗|有区别吗|结果会变吗|有什么区别)$/,
    )
  if (!mode) return null
  const item = mode[1]
    .replace(
      /^(?:这两个|两个|这两枚|两枚|所有的?|全部的?|这组|这对|这个|这枚|这块|那一块|那枚|那个|这一块)/,
      '',
    )
    .replace(/CNOT/g, 'CX')
  if (!validScore(s) || !s.notes.length) return { issue: '请先放门并补完所有连线。' }
  const requested = [...item.matchAll(/第?(\d{1,2}|[一二两三四五六七八九十]{1,3})拍/g)].map((m) =>
    numeral(m[1]),
  )
  const rest = item
    .replace(/第?(?:\d{1,2}|[一二两三四五六七八九十]{1,3})拍/g, '')
    .replace(/^(?:和|、|,|与)/, '')
  const target = rest.match(/^的?(?:Q(\d{1,2}))?的?([A-Z]{1,5})?门?$/)
  if (!target || (!requested.length && !target[2] && !target[1])) return null
  const [, wire, op] = target
  const notes = ordered(s.notes)
  const matched = notes.flatMap((g, i) =>
    (!requested.length || requested.includes(g.at + 1)) &&
    (!op || g.op === op) &&
    (wire === undefined || g.q === +wire)
      ? [i]
      : [],
  )
  if (!matched.length || requested.some((k) => !matched.some((i) => notes[i].at + 1 === k)))
    return { issue: '没有找到对应的门，请核对拍号、门名和轨道。联动门按起点定位。' }
  const pair = /^(?:这?两个|这?两枚|这对)/.test(mode[1]),
    all = /^(?:所有|全部|这组)/.test(mode[1])
  if (!all && (pair ? matched.length !== 2 : matched.length > Math.max(1, requested.length)))
    return { issue: '条件对应 ' + matched.length + ' 个门。请指定拍号和轨道，或说「拆门试听」自己选。' }
  return { off: matched }
}
