import { exact, isNum } from '../lab/engine.ts'
import {
  circular,
  isSketch,
  preparationCheck,
  readSketch,
  weightsOf,
  type Sketch,
} from './distribution.ts'
import { numeral, readoutChanges } from './requests.ts'
import type { Score } from './score.ts'

// Preserve the user's order for later references such as "second item".
export type Branches = { order: string[]; shape: Sketch }
export type Resolution = { branches: Branches; note: string } | { error: string } | null
const idx = (bits: string) => parseInt(bits, 2)
const number = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)`
const item = String.raw`(第[一二两三四五六七八九十零\d]{1,3}(?:个读数|个结果|项|支|个|路)|[01]{2,6})`
const mark = (x: number) => String(Number(x.toPrecision(12)))
export function validBranches(raw: unknown, before?: Score): raw is Branches {
  if (
    !exact(raw, ['order', 'shape']) ||
    !isSketch(raw.shape) ||
    !Array.isArray(raw.order) ||
    raw.order.length < 3 ||
    raw.order.length > 64
  )
    return false
  const { shape, order } = raw
  if (
    new Set(order).size !== order.length ||
    [...order].some(
      (v) =>
        typeof v !== 'string' ||
        v.length !== shape.n ||
        !/^[01]+$/.test(v) ||
        !(shape.weights[idx(v)] > 0),
    )
  )
    return false
  if (
    shape.weights.filter((w) => w > 0).length !== order.length ||
    shape.phases.some((d, i) => shape.weights[i] === 0 && d !== 0)
  )
    return false
  if (weightsOf(shape).some((v, i) => shape.weights[i] > 0 && v < 1e-10)) return false
  return !before || preparationCheck(before, shape).match
}
export function readBranches(s: string): Branches {
  const shape = readSketch(s)
  const order = s
    .normalize('NFKC')
    .split(/[;\n]+/)
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => v.split(/[\s,:]/)[0])
  const branches = { shape, order }
  if (!validBranches(branches)) throw Error('请使用至少三个等宽、互不重复的位串，并为各项指定正权重。')
  return branches
}
export function branchesText(b: Branches) {
  return b.order
    .map((k) => [k, mark(b.shape.weights[idx(k)]), mark(b.shape.phases[idx(k)])].join(' '))
    .join('\n')
}
export function sameBranches(a: Branches, b: Branches) {
  if (a.order.join('/') !== b.order.join('/')) return false
  const p = weightsOf(a.shape),
    q = weightsOf(b.shape)
  return a.order.every(
    (k) =>
      Math.abs(p[idx(k)] - q[idx(k)]) < 1e-9 &&
      Math.abs(circular(a.shape.phases[idx(k)] - b.shape.phases[idx(k)])) < 1e-8,
  )
}
const normalized = (text: string) =>
  text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/−/g, '-')
    .replace(/\|([01]{2,6})[⟩>]/g, '$1')
const sizeError = '请把位串与各项数值按相同的顺序一一列出。'
const unclear = '请明确每项的权重和相位。例如「100、010、001 按 5 比 3 比 2，第二项相位 90°」。'
function listOf(text: string, n: number, phase: boolean) {
  const fields = text.split(/[,、:比/]/).filter(Boolean)
  if (fields.length !== n) throw Error(sizeError)
  if (phase) {
    if (fields.some((v) => !new RegExp('^' + number + '(?:°|度)?$').test(v)))
      throw Error('相位请统一用度数。')
    return fields.map((v) => circular(Number(v.replace(/[°度]/, ''))))
  }
  const all = fields.every((v) => v.endsWith('%'))
  if (!all && fields.some((v) => v.endsWith('%'))) throw Error('请统一使用相对权重或百分数。')
  if (fields.some((v) => !new RegExp('^' + number + '%?$').test(v))) throw Error(sizeError)
  const values = fields.map((v) => Number(v.replace('%', '')))
  if (values.some((v) => !isNum(v, 0, 1e6) || v <= 0)) throw Error('请给每项指定正权重。')
  if (all && Math.abs(values.reduce((a, b) => a + b, 0) - 100) > 1e-8)
    throw Error('这组百分数的总和应为 100%。也可以指定相对权重。')
  return values
}
function byName(name: string, order: string[]) {
  const i = name.startsWith('第')
    ? numeral(name.slice(1).match(/^[一二两三四五六七八九十零\d]+/)![0]) - 1
    : order.indexOf(name)
  if (!Number.isInteger(i) || i < 0 || i >= order.length) throw Error('请核对需要修改的位串或序号。')
  return i
}
function data(order: string[], weights: number[], angles: number[]) {
  return readBranches(order.map((v, i) => v + ' ' + weights[i] + ' ' + angles[i]).join('\n'))
}
function sequence(phase: boolean) {
  const token = number + (phase ? '(?:°|度)?' : '%?')
  return new RegExp(String.raw`(${token}(?:[,、:比/]${token}){2,})(?![.\d%°度])`)
}
const eq = /(?:等权重?|等概率|均分|平分|均匀|一样多|一样亮|相等|相同概率)/
const combine = String.raw`([01]{2,6})(?:的?(?:概率|权重))?(?:分别)?(?:占比|占|为|是|:|=)(${number}%?)`

function convertUnits(text: string) {
  const positive = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`
  const turn = new RegExp(
    String.raw`([+-]?)((?:${positive})(?:/${positive})?)?\*?(?:Π|PI)(?:/(${positive}))?`,
    'g',
  )
  const radians = new RegExp('(' + number + ')(?:RAD(?:IANS?)?|弧度)', 'g')
  const degrees = (v: number) => {
    if (!isNum(v, -720, 720)) throw Error('请检查角度单位与范围。')
    return Number(v.toFixed(12)) + '°'
  }
  const result = text
    .replace(turn, (_, sign: string, num: string, den: string) => {
      const [a, b = 1] = (num || '1').split('/').map(Number)
      return degrees(((sign === '-' ? -1 : 1) * 180 * a) / b / (den ? Number(den) : 1))
    })
    .replace(radians, (_, v: string) => degrees((Number(v) * 180) / Math.PI))
  if (/(?:[Ππ]|PI|RAD|弧度|°[/×*]|°°)/.test(result))
    throw Error('请把相位写为角度，或使用 π/2 这样的形式。')
  return result
}
const phaseEdit = new RegExp(
  String.raw`(?:给|把|将|让)?${item}(?:的)?(?:相位|相角)?(再加|再减|加上|增加|减去|减少|加|减|改为|设为|设成|调成|调为|改成|改到|变成|为|是|=|:)?(${number})(°|度)?(?:的)?(相位|相角)?`,
  'g',
)
const weightEdit = new RegExp(
  String.raw`(?:把|让|将)?${item}(?:的)?(概率|权重|占比)?(?:调为|调成|改成|改到|改为|调整到|设为|设成|变为|占|为|=)(${number})(%)?`,
  'g',
)
function revise(
  text: string,
  order: string[],
  weights: number[],
  phases: number[],
  assigned: boolean,
): Resolution {
  let note = '',
    changed = assigned,
    wholePhase = false
  text = convertUnits(text).replace(/相位归零/g, '相位改为0°')
  const originalPhase = phases
  phases = [...phases]
  const locked = new Set<number>()
  const keepPhase = /(?:保持|不改变)(?:原来|之前)?的?(?:所有|全部)?相位|(?:所有|全部)相位(?:保持)?不变/
  const keepWeight =
    /(?:保持|不改变|保留)(?:原来|之前)?的?(?:所有|全部)?(?:权重|概率|比例)|(?<!其余|其他|其它)(?:权重|概率|比例)(?:保持)?不变/
  const axisEdit = readoutChanges(text)
  if (axisEdit && !assigned)
    return { branches: data(order, weights, phases), note: '保留原来的制备门，只改读出方向。' }
  if (/\d(?:\/\d|[Ee][+-]?\d)/.test(text))
    throw Error('权重请用普通小数或百分数。相位可用角度或 π 的倍数。')
  if (
    /(?:不要|排除|不含|去掉|移除|不能|不能有|不能出现|不允许|禁止有|除去|删掉|禁止|没有)(?:出现|输出|包含|制备|保留|有)?[01]{2,6}/.test(
      text,
    )
  )
    throw Error('请只列希望保留的位串和相应的权重，避免同时提出排除条件。')
  const zero =
    /(?:同相(?:位)?|(?:各项|所有|全部)?相位(?:全都|全部|都|均|统一)(?:改为|设为|为|改成)?(?:0(?![.0-9])|零)(?:°|度)?)/
  if (zero.test(text)) {
    phases = order.map(() => 0)
    wholePhase = true
    changed = true
    text = text.replace(zero, '')
  }
  text = text.replace(new RegExp(item + '(?:的)?相位(?:保持)?(?:不变|照旧)', 'g'), (_, name: string) => {
    locked.add(byName(name, order))
    return ''
  })
  if (/相对(?:于)?第|相对[01]{2,6}|相位差/.test(text)) throw Error('请用同一个参考点给出每项的相位角。')
  const phaseList = text.match(/(?:各项|各支)?(?:相位|相角)(?:分别|依次|改成|改为|设为|为|是|按|:|=)*/)
  if (phaseList) {
    const raw = text.slice(phaseList.index! + phaseList[0].length)
    const seq = raw.match(sequence(true))
    if (seq?.index === 0) {
      if (wholePhase) throw Error('相位要求有冲突，请确认。')
      phases = listOf(seq[0], order.length, true)
      text = text.replace(phaseList[0] + seq[0], '')
      changed = true
      wholePhase = true
    }
  }
  const edited = new Set<number>()
  text = text.replace(
    phaseEdit,
    (full, name: string, op: string, value: string, unit: string, suffix: string) => {
      if (!unit && !suffix && !/相位|相角/.test(full)) return full
      const i = byName(name, order)
      if (wholePhase || edited.has(i)) throw Error('同一项的相位出现多次，请只保留一个要求。')
      if (!isNum(Number(value), -720, 720)) throw Error('每项相位改动请用 −720° 到 720°。')
      const move = op && /加|减/.test(op),
        sign = op && op.includes('减') ? -1 : 1
      phases[i] = circular((move ? phases[i] : 0) + sign * Number(value))
      edited.add(i)
      changed = true
      return ''
    },
  )
  text = text.replace(
    new RegExp(item + '(?:的)?(?:相位)?(?:翻转|反相|取负号)', 'g'),
    (_, name: string) => {
      const i = byName(name, order)
      if (wholePhase || edited.has(i)) throw Error('请为每项保留一个相位要求。')
      changed = true
      edited.add(i)
      phases[i] = circular(phases[i] + 180)
      return ''
    },
  )
  text = text.replace(weightEdit, (_, name: string, measure: string, raw: string, unit: string) => {
    if (assigned) throw Error('请一次给出整组权重，或只改其中一项。')
    const j = byName(name, order),
      v = Number(raw)
    if (measure === '权重' && !unit) weights[j] = v
    else {
      const p = unit ? v / 100 : v
      if (!(p > 0 && p < 1)) throw Error('单项概率要在 0 和 1 之间，也可用百分数。')
      const other = weights.reduce((sum, t, i) => (i === j ? sum : sum + t), 0)
      weights = weights.map((w, i) => (i === j ? p : ((1 - p) * w) / other))
      note = '其余各项按原来的比例分配剩余概率。'
    }
    changed = true
    assigned = true
    return ''
  })
  if (
    /(?:加|施加|追加|放|补|插入|删除|移除|替换|做)(?:一个|个|上|入)?(?:[A-Z]{1,5}门?|第.+门)|Q\d+(?:上)?(?:做|插入|加|施加|连|控制|放|用.+门)/.test(
      text,
    )
  )
    return { error: '请先确认各项权重与相位。需要增删门时，采用草稿后再给出单独的编辑指令。' }
  if (assigned && keepWeight.test(text) && !/(?:顺序|重排|排列|排序)/.test(text))
    throw Error('你同时要求调整和保留权重，请确认要改哪些项。')
  if (
    phases.some(
      (a, i) =>
        (locked.has(i) || keepPhase.test(text)) && Math.abs(circular(a - originalPhase[i])) > 1e-8,
    )
  )
    throw Error('有一项同时要求改变和保留相位，请确认。')
  const remainder = text.replace(
    /(?:相位|相角|比例|概率|权重|读出)(?:保持)?(?:不变|照旧)|(?:保持|保留|沿用|不改变|不改)(?:原来|原|之前)?的?(?:相位|相角|比例|概率|权重)|(?:同相|相位都为零)/g,
    '',
  )
  if (
    /(?:相位|相角|反相|相差|度数|[°π%]|弧度|第[一二两三四五六七八九十零\d]+(?:项|支|个结果)|[01]{2,6}的?(?:概率|权重|占比|也要|也亮|必须|要亮)|(?:还有|包括|包含|增加|加上)[01]{2,6}|\d+[比:]\d+|[+-]?\d+\.\d+)/.test(
      remainder,
    )
  )
    return { error: unclear }
  if (!changed && !/(?:Q\d+[=:][XYZ]|测|读出|基|上限|最多|至多|门数|深度|只用|仅用|禁用)/.test(remainder))
    return null
  return { branches: data(order, weights, phases), note }
}

export function tableInput(s: string) {
  const raw = normalized(s).trim()
  return (
    /^(?:读数表|目标表|分支表)/.test(raw) ||
    (/^[01]{2,6}[\s:,]+\d/.test(raw) && raw.split(/[;\n]/).filter((v) => v.trim()).length >= 3)
  )
}
// A cardinal is a condition on the support of the prepared state, not
// an instruction to make all 2^n probabilities equal. Ordinals refer to
// an existing table. They must never be read as cardinals.
export function branchScope(request: string) {
  const s = normalized(request).replace(/\s/g, '')
  const counts = [
    ...s.matchAll(
      /(?<!第|最后|其余|其他|剩下|另外的|另|[一二两三四五六七八九十零\d])([一二两三四五六七八九十零]{1,3}|\d+)个?(?:不同的?|等概率的?|不重复的?|等权重?的?|非零的?|非零概率的?)?(?:读数|结果|位串|分支|项|峰|种(?:读数|结果|位串|分支|状态|等概率|不同)|路(?:叠加)?)/g,
    ),
  ]
    .map((m) => numeral(m[1]))
    .filter((k) => k >= 3)
  const many = counts.length > 0 || /多项叠加|多分支|多个读数|权重表/.test(s)
  const singled = /(?:W态|单激发|单个亮|只亮一盏|只有一个1)/.test(s)
  const detailed =
    /[°Π%]|占|权重|反相|相位|成半|一半|[零一二两三四五六七八九十\d]成|[\d.]+[比:][\d.]+|第[一二两三四五六七八九十\d]+(?:项|支)|(?<!\d)[01]{2,6}(?!\d)/.test(
      s,
    )
  const relative =
    /(?:重排|顺序改|顺序换|原来|这[一二两三四五六七八九十\d]+项|改为等|改成等|均分|改[为成]同相|[一二两三四五六七八九十\d]+项同相)/.test(
      s,
    )
  const fresh =
    singled ||
    (many &&
      !relative &&
      /(?:给我|做|制备|需要|想要|只要|另外|叠加|生成|准备|要求|只有|分成|改成|换成)/.test(s))
  return { counts, many, singled, detailed, fresh }
}
export function branchRequest(question: string, previous?: Branches): Resolution {
  if (!question || question.length > 480) return null
  const raw = normalized(question).trim()
  let text = raw
    .replace(/(?<![01])([01]{2,6}(?:\s+[01]{2,6}){2,})(?![01])/g, (s) => s.replace(/\s+/g, '、'))
    .replace(/\s+/g, '')
  try {
    if (tableInput(raw))
      return { branches: readBranches(raw.replace(/^(?:读数表|目标表|分支表)\s*:?\s*/, '')), note: '' }
    const labels = text.match(/(?<![\dQ.])([01]{2,6}(?:[,、和与及/+][01]{2,6}){2,})(?![\d.%°度])/)
    const pairs = [...text.matchAll(new RegExp(combine, 'g'))]
    if ((labels || pairs.length >= 3 || previous) && /(?:振幅|幅度)/.test(text))
      return { error: '这里的权重表示概率。请先给出各项概率之比，另列相位角。' }
    if (!labels && pairs.length >= 3) {
      const order = pairs.map((m) => m[1])
      const values = listOf(pairs.map((m) => m[2]).join('、'), order.length, false)
      const rest = text.replace(new RegExp(combine, 'g'), '')
      return revise(
        rest,
        order,
        values,
        order.map(() => 0),
        true,
      )
    }
    if (!labels && (!previous || branchScope(raw).fresh)) return null
    if (
      !labels &&
      previous &&
      /(?:GHZ|贝尔|BELL|W态|簇态|猫态|均匀叠加|全零|全一|[01]{2,6}(?:和|与|、|,)[01]{2,6})/.test(text)
    )
      return null
    const order = labels ? labels[1].split(/[,、和与及/+]/) : previous!.order
    if (new Set(order).size !== order.length || order.some((k) => k.length !== order[0].length))
      return { error: '请按相同轨数列出互不重复的位串。' }
    const reorders =
      !!labels && !!previous && /(?:顺序|排序|排列|原来|相位保持|原相位|保持相位|相位不变)/.test(text)
    if (
      reorders &&
      previous &&
      (order.length !== previous.order.length || !order.every((k) => previous.order.includes(k)))
    )
      return { error: '重排时请保留原有位串。更换位串请重新给出目标表。' }
    const angles =
      labels && !reorders ? order.map(() => 0) : order.map((k) => previous!.shape.phases[idx(k)])
    if (labels) text = text.replace(labels[0], '')
    const values = text.match(sequence(false))
    if (values && !/(?:相位|相角)(?:分别|依次|按|改为|为|:|=)*$/.test(text.slice(0, values.index))) {
      const weights = listOf(values[0], order.length, false)
      const prefix = text.slice(0, values.index)
      if (eq.test(text) && weights.some((v) => v !== weights[0]))
        throw Error('等概率和给出的权重比例不一致。')
      if (
        /(?:概率|占比)(?:是|为|分别为|分别|依次为|依次|=)?$/.test(prefix) &&
        values[0].includes('.') &&
        !/[比:%]/.test(values[0]) &&
        Math.abs(weights.reduce((sum, x) => sum + x, 0) - 1) > 1e-8
      )
        throw Error('小数概率的和应为 1。要给相对权重，请使用「权重」或比值。')
      return revise(text.replace(values[0], ''), order, weights, angles, true)
    }
    if (eq.test(text))
      return revise(
        text.replace(eq, ''),
        order,
        order.map(() => 1),
        angles,
        true,
      )
    if (reorders && previous)
      return revise(
        text.replace(/(?:权重和相位|权重与相位)(?:保持)?不变/g, ''),
        order,
        order.map((k) => previous.shape.weights[idx(k)]),
        angles,
        true,
      )
    if (labels) return { error: unclear }
    if (
      !readoutChanges(text) &&
      !/(?:[XYZ]基|Q\d+[=:][XYZ]|位串|第[一二两三四五六七八九十零\d]+(?:项|支|个)|相位|同相|权重|比例|概率|测[XYZ]|读出|门数|深度|上限|放宽|禁用|只用)|[01]{2,6}(?:改|占|反相|加上)/.test(
        text,
      )
    )
      return null
    return revise(
      text,
      order,
      order.map((k) => previous!.shape.weights[idx(k)]),
      angles,
      false,
    )
  } catch (e) {
    return { error: e instanceof Error ? e.message : unclear }
  }
}
