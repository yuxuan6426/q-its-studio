import { axisName, ordered, rotary, validScore, type Score, type SymbolName } from './score.ts'
import { pauli, single, validSweep, type Aim, type Meter, type Sweep } from './sweep.ts'
import type { Limits } from './targets.ts'
import { requestOK } from './copilot.ts'

export type SweepStart = {
  source: Score
  index?: number
  goal?: Aim
  meter?: Meter
  question?: string
  draft?: boolean
  prior?: Limits
  allowed?: SymbolName[]
}
type Result = { open: SweepStart } | { issue: string } | null
const clarify =
  '请指定一个角度和一个读数，例如「只改第 2 拍的 RY，让 Q0 读到 1 的概率达到 75%」或「扫描 RZ，看 XX 关联」。'

// Only intercept an explicit single-angle request. Other requests stay
// in the normal assistant thread. Do not silently drop extra conditions.
export function sweepIntent(source: Score, question: string): Result {
  if (!requestOK(question)) return null
  const text = question
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/[−﹣]/g, '-')
    .replace(/[？?。!！]+$/, '')
    .replace(/^(?:能否|能不能|可以)?(?:请)?(?:帮我|给我|帮忙)?/, '')
  const scan = /^(?:扫一下|扫描|扫一圈|扫角度|调参实验|单门调参|扫参|扫(?=第|Q|R[XYZ]|CP))/.test(text)
  if (
    !scan &&
    !/^(?:(?:只|仅)(?:改动|调整|修改|改|调|动)|调整|调节|调)(?:一下)?(?:第\d+拍的?)?(?:Q\d+的?)?(?:RX|RY|RZ|CP)/.test(
      text,
    )
  )
    return null
  if (!scan && !/概率|几率|关联|期望|P\(|⟨/.test(text)) return null
  if (!validScore(source)) return { issue: '还有联动门待连接。请先补全，再调参。' }
  if (/^(?:调参实验|单门调参|扫参)$/.test(text)) return { open: { source } }
  const header = text.match(
    /^(?:扫一下|扫描|扫一圈|扫角度|扫参|单门调参|扫|(?:只|仅)(?:改动|调整|修改|改|调|动)|调整|调节|调)(?:一下)?(?:第(\d+)拍的?)?(?:Q(\d+)的?)?(RX|RY|RZ|CP)(?:门)?(?:的)?(?:旋转角度|旋转角|角度|参数)?(?:一圈|一下)?[,、:]?/,
  )
  if (!header) return { issue: clarify }
  const [, at, wire, op] = header
  const matches = ordered(source.notes).flatMap((g, i) =>
    rotary(g.op) && g.op === op && (!at || g.at === +at - 1) && (!wire || g.q === +wire) ? [i] : [],
  )
  if (!matches.length)
    return { issue: '这版谱面里找不到指定的 ' + op + ' 门。请核对拍号和起点，或从输出区打开调参实验。' }
  if (matches.length !== 1)
    return {
      issue:
        '这版谱面里有多个 ' +
        op +
        ' 门。请指明第几拍和起点，例如「扫描第 ' +
        (ordered(source.notes)[matches[0]].at + 1) +
        ' 拍 Q' +
        ordered(source.notes)[matches[0]].q +
        ' 的 ' +
        op +
        '」。',
    }
  const index = matches[0]
  const tail = text
    .slice(header[0].length)
    .replace(/^(?:能否|能不能)?(?:看看|看一下|观察|看|使得|使|让|把|将|令|要)?/, '')
    .replace(/P\(([01*]{1,6})\)/g, '$1的概率')
  if (!tail && scan) return { open: { source, index, question } }
  const singleBit = tail.match(
    /^Q(\d+)(?:按|测|用)?([XYZ])?(?:基)?(?:读到|读出|测到|测出|得到|出现|等于|为|是|=)([01])的?(?:概率|几率)/,
  )
  const event = tail.match(
    /^(?:按([XYZ]{1,6})基?)?(?:读到|读出|测到|测出|出现|得到)?([01*]{1,6})的?(?:概率|几率)/,
  )
  const mean = tail.match(
    /^(?:测|测量|观察)?(?:⟨([XYZI]{1,6})⟩|([XYZI]{1,6})的?(?:期望值|期望|关联|平均值))/,
  )
  const match = singleBit || event || mean
  if (!match) return { issue: clarify }
  let meter: Meter
  if (singleBit) {
    if (+match[1] >= source.n) return { issue: '读出轨道超过当前线路。' }
    meter = single(source, +match[1], +match[3])
    if (match[2])
      meter.basis = [...meter.basis]
        .map((v, i) => (i === source.n - 1 - Number(match[1]) ? match[2] : v))
        .join('')
  } else if (mean) meter = pauli(source, match[1] || match[2])
  else
    meter = {
      kind: 'prob',
      basis: match[1] ? (match[1].length === 1 ? match[1].repeat(source.n) : match[1]) : axisName(source),
      read: match[2],
    }
  const target = tail
    .slice(match[0].length)
    .replace(/^(?:变|达到|调到|调整到|调成|设为|改为|等于|为|是|到|取到|取|=)/, '')
  let goal: Aim
  if (/^(?:最大|最高)(?:值|化)?$/.test(target) || (scan && /^(?:|如何变化|变化|曲线)$/.test(target)))
    goal = 'max'
  else if (/^(?:最小|最低)(?:值|化)?$/.test(target)) goal = 'min'
  else if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(target))
    goal = target.endsWith('%') ? Number(target.slice(0, -1)) / 100 : Number(target)
  else return { issue: clarify }
  const spec: Sweep = { source, index, meter, goal }
  if (!validSweep(spec))
    return {
      issue:
        '请按高位到 Q0 给出 ' +
        source.n +
        ' 位的读数或泡利串。概率范围为 0 到 100%，关联范围为 −1 到 1。',
    }
  return { open: { ...spec, question } }
}
