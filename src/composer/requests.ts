import {
  beat,
  endOf,
  label,
  linked,
  ordered,
  place,
  rotary,
  score,
  symbols,
  validScore,
  type Basis,
  type Score,
  type SymbolName,
} from './score.ts'
import { readText } from './text.ts'
import { probabilityEntries, state } from './wave.ts'
import { goal } from './targets.ts'

export type EditProposal = { score: Score | null; description: string }
const clean = (request: string) =>
  request
    .trim()
    .replaceAll('−', '-')
    .replace(/[。！!？?]+$/g, '')
export function numeral(s: string) {
  if (/^\d+$/.test(s)) return Number(s)
  const digit = (x: string) => '零一二三四五六七八九'.indexOf(x === '两' ? '二' : x)
  const [a, b] = s.split('十')
  return b === undefined ? digit(a) : (a ? digit(a) : 1) * 10 + (b ? digit(b) : 0)
}
export function width(s: string) {
  const hits = [
    ...s.matchAll(
      /(?:^|[^Qq\d第])(\d+|[零一二两三四五六七八九十]{1,3})\s*个?\s*(?:轨(?:道)?(?!\s*门)|(?:量子)?比特(?!\s*门)|量子位|位(?=\s*(?:的|数|读数|结果|GHZ|W|全|簇|猫|恒|Bell|量子|$))|qubits?)/gi,
    ),
  ]
  if (!hits.length) return null
  const widths = hits.map((m) => numeral(m[1]))
  if (new Set(widths).size === 1) return widths[0]
  const last = hits.at(-1)!
  if (
    /改(?:成|为|到)|换(?:成|为)|转换成|增(?:至|加到)|变(?:成|为)|(?:拓展|扩展|扩充|缩减|切换|升级|调整)(?:为|至|到|成)|→/.test(
      s.slice(hits[0].index, last.index! + 1),
    )
  )
    return widths.at(-1)!
  return -1
}
const alias = (s: string) => (s.toUpperCase() === 'CNOT' ? 'CX' : (s.toUpperCase() as SymbolName))
export const isCodeRequest = (s: string) =>
  /^\s*(?:WIRES\b|OPENQASM\b|@\d+\s+[a-z]+|[a-z]{1,4}\s+Q\d+(?:\s|;|$))/i.test(s)
function checked(next: Score, description: string): EditProposal {
  if (!validScore(next)) throw Error('检查轨号和联动门另一端，保留 1 至 6 轨、最多 64 拍。')
  return { score: next, description }
}
// The explicit readout override is narrower than a general instruction
// to preserve a preparation. A locked UI control still covers both.
export function readoutChanges(request: string) {
  const fields = request
    .normalize('NFKC')
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[。!]+$/, '')
    .split(/[,;。、]/)
    .filter(Boolean)
  const changes: { target: number | 'rest' | 'all'; basis: string }[] = []
  for (const clause of fields) {
    if (
      /^(?:保持|保留|不(?:要)?改(?:动|变)?)(?:原来|原有|当前|原)?(?:的)?(?:酉变换|变换|制备|逻辑变换|逻辑|制备门|门序|全部门|其他操作|其他门|其余门)(?:不变)?$/.test(
        clause,
      ) ||
      /^(?:其他|其余|其它|门序|操作|制备|变换|逻辑门|制备门)(?:门|操作|轨道|部分)?(?:都)?(?:保持)?(?:不变|不改|照旧|原样)$/.test(
        clause,
      )
    )
      continue
    let body = clause.replace(/^(?:请|只|仅|帮我|将|把|让|最后|在|先|给|对)*/, '')
    const wire = body.match(/^Q(\d+)(?:上|的)?/),
      rest = body.match(/^(?:其余|剩余|其他|其它)(?:的)?(?:轨道|轨|比特|位)?/)
    if (wire || rest) body = body.slice((wire ?? rest)![0].length)
    else
      body = body.replace(
        /^(?:所有的|所有|全部|全体|整条|每条|每一|每个|每|全)(?:轨道|轨|比特|量子位|位)?的?/,
        '',
      )
    const basis = body.match(
      /^(?:测量基|测量|读出|测|读|用|按|方向|改用|改测|换成|切换到|切到|改为|改成|改回|换回|设为|为|都|统一|仍然|仍){1,10}([XYZ]{1,6})(?:基|轴|方向|读出|测量)*$/,
    )
    if (!basis) return null
    changes.push({ target: wire ? +wire[1] : rest ? 'rest' : 'all', basis: basis[1] })
  }
  return changes.length ? changes : null
}
function applyReadouts(s: string, input: Score): EditProposal | null {
  const updates = readoutChanges(s)
  if (!updates) return null
  try {
    const axes = [...input.axes],
      set = new Set<number>()
    const rest = updates.filter((t) => t.target === 'rest')
    if (
      rest.length > 1 ||
      rest.length === updates.length ||
      (updates.length > 1 && updates.some((t) => t.target === 'all'))
    )
      throw Error('请明确各轨的测量方向。')
    for (const { target, basis } of updates) {
      if (target === 'all') {
        if (basis.length !== 1 && basis.length !== input.n)
          throw Error('方向串需要和轨数一致，最右是 Q0。')
        for (let i = 0; i < input.n; i++)
          axes[i] = basis[basis.length === 1 ? 0 : input.n - 1 - i] as Basis
      } else {
        if (basis.length !== 1) throw Error('每条轨只能指定一个读出方向。')
        if (target === 'rest') continue
        if (target >= input.n || set.has(target)) throw Error('请检查读出轨道编号与重复设置。')
        axes[target] = basis as Basis
        set.add(target)
      }
    }
    if (rest.length) for (let i = 0; i < input.n; i++) if (!set.has(i)) axes[i] = rest[0].basis as Basis
    return checked(
      { ...input, axes },
      '保留全部制备门和拍号，只把读出改为 ' + [...axes].reverse().join('') + '，最右一位是 Q0。',
    )
  } catch (e) {
    return { score: null, description: (e as Error).message }
  }
}
export function exactEdit(request: string, input: Score): EditProposal | null {
  const s = clean(request).replace(/\|\s*0\s*[>⟩〉]/g, '零态')
  if (isCodeRequest(s)) {
    try {
      const program = readText(s)
      return checked(program, '已按你给出的指令解析新谱面，保留原始门序。可以先对照逻辑门与读出方向。')
    } catch (e) {
      return { score: null, description: (e as Error).message }
    }
  }
  const readouts = applyReadouts(s, input)
  if (readouts) return readouts
  if (/不(?:要|能|用|再)|别改|不改|无需|只(?:是|问|想了解)|为什么|如何|怎样|解释/.test(s)) return null
  const compact = s
    .replace(/\s+/g, '')
    .replace(/^(请)?(?:只|仅)(?=把|让|将|在)/, '$1')
    .replace(
      /[，,]?(?:(?:其他|其余|其它)(?:轨|门|部分|读出|操作)?(?:保持)?(?:不变|原样)|保留(?:其他|其余|其它)(?:门|操作|步骤)|(?:原来|原有)?(?:所有|全部)?门都?不变)$/,
      '',
    )
  const sequence = compact.match(
    /^(?:请|帮我|先|首先)*(?:在|给|对)Q(\d+)(?:上)?(?:加|加个|加一个|做|施加)H(?:门)?[，,;；](?:接着|然后|再)?(?:用|让)?Q(\d+)控制Q(\d+)(?:翻转|做X|执行X)(?:[，,;；](?:不碰|不动|保留)Q(\d+))?$/i,
  )
  const rename = compact.match(
    /^(?:请|帮我|能否|可以|把|将|当前|这个|这条|原来|线路|谱面|GHZ|态|的)*第(\d+|[一二两三四五六七八九十]{1,3})个?(?:量子)?门(?:的角度|的参数)?(?:改成|替换为|换为|换成|调到|设为|改为|改到)([a-z]+)?(?:门)?([+-]?(?:\d+(?:\.\d+)?°?|π(?:\/\d+)?))?(?:门)?$/i,
  )
  const remove = compact.match(
    /^(?:请|帮我|能否|可以)*(?:删掉|删除|移除|去掉)(?:当前|这条|线路|原稿|谱面|的)*第(\d+|[一二两三四五六七八九十]{1,3})个?(?:量子)?门$/,
  )
  const read = compact.match(
    /^(?:请|帮我|能否|可以|把|将|在|只在|让|给|当前|这条|所有|全部|每一|每条|轨道|轨|的|线路|末尾|最后|读出方向)*(?:Q(\d+)(?:上|的)?)?(?:改用|换成|改成|改为|读出|用|按|改测|测量|测|使用|换到|全部|都|为|基|方向)+([XYZ]{1,6})(?:基|轴|读出|测量|方向)*$/i,
  )
  const addition = s.match(
    /^(?:请|帮我|再|在最后|在末尾|最后|末尾|\s)*(?:加入|添加|加上|追加|补上|再加|加)(?:一(?:个|次))?\s*([A-Z]{1,4})\s*(?:门)?\s+Q(\d+)(?:\s+Q(\d+))?(?:\s+([+π\d.-]+(?:\/\d+)?°?))?\s*$/i,
  )
  const onWire = compact.match(
    /^(?:请|帮我|再|最后|末尾|在|给)*Q(\d+)(?:上)?(?:加|做|做一次|用|加上|加个|加一个|追加|添加|施加|添加一个)([a-z]+)(?:门)?([+-]?(?:\d+(?:\.\d+)?°?|π(?:\/\d+)?))?$/i,
  )
  const clauses = compact.split(/[，,。；;]/).filter(Boolean)
  const leading = clauses[0] ?? ''
  const link = leading.match(
    /^(?:请|把|让|将|帮我|给|制备)*Q(\d+)(?:和|与|、|及|连接到)Q(\d+)(?:之间)?(?:实现|建立|形成|生成|制备|进行)?(?:纠缠|贝尔态|Bell态|纠缠态|联动)$/i,
  )
  try {
    if (sequence) {
      const [, h, c, t, u] = sequence
      if (u !== undefined && (+u >= input.n || [+h, +c, +t].includes(+u)))
        throw Error('要保留的轨道与指定门冲突。')
      if (input.notes.some((g) => g.to === -1 && linked(g.op))) throw Error('请先补全未连接的门。')
      const first = place(input, beat('H', +h, endOf(input)))
      const next = place(first, beat('CX', +c, endOf(first), +t))
      return checked(next, '保留已有门序，先在 Q' + h + ' 加 H，再让 Q' + c + ' 控制 Q' + t + ' 翻转。')
    }
    if (rename || remove) {
      const k = numeral((rename ?? remove)![1]) - 1,
        notes = ordered(input.notes)
      const old = notes[k]
      if (!old) throw Error('当前谱面只有 ' + notes.length + ' 个门，按从左到右、同拍从上到下编号。')
      if (remove)
        return checked(
          { ...input, notes: notes.filter((_, i) => i !== k) },
          '移除第 ' + (k + 1) + ' 个门 ' + label(old) + '，其余门和拍号保持不变。',
        )
      const op = rename![2] ? alias(rename![2]) : old.op
      if (!symbols.includes(op) || (!rename![2] && !rename![3])) throw Error('请写明门名或旋转角度。')
      if (linked(op) && old.to === -1) throw Error('联动门还需要终点。可以给出完整指令，例如 CX Q0 Q1。')
      if (rename![3] && !rotary(op)) throw Error('这个门不接受角度。请改用 RX、RY、RZ 或 CP。')
      if (!rename![3] && rotary(op) && !rotary(old.op)) throw Error('请补充旋转角，例如 RY 45°。')
      const angle = rename![3] ? readText('RY Q0 ' + rename![3]).notes[0].deg : old.deg
      const next = beat(op, old.q, old.at, old.to, angle)
      notes[k] = next
      return checked(
        { ...input, notes },
        '把第 ' + (k + 1) + ' 个门 ' + label(old) + ' 改成 ' + label(next) + '，保留其余门、拍号和读出。',
      )
    }
    if (read) {
      const q = read[1] === undefined ? null : +read[1],
        basis = read[2].toUpperCase().split('').reverse() as Basis[]
      if (
        (q !== null && (q >= input.n || basis.length !== 1)) ||
        (q === null && basis.length !== 1 && basis.length !== input.n)
      )
        throw Error('方向串需要和轨数一致，最右是 Q0。也可以指定一条轨，例如 Q0 测 X。')
      const axes = input.axes.map((v, i) =>
        q === null ? (basis.length === 1 ? basis[0] : basis[i]) : q === i ? basis[0] : v,
      )
      return checked(
        { ...input, axes },
        '保留全部制备门，只把读出改为 ' + [...axes].reverse().join('') + '，最右一位是 Q0。',
      )
    }
    if (link) {
      const a = +link[1],
        b = +link[2]
      if (a >= input.n || b >= input.n || a === b) throw Error('请指定当前谱面上两条不同的轨道。')
      const next = score(input.n, [beat('H', a, 0), beat('CX', a, 1, b)])
      const readWires = new Set<number>(),
        zero = new Set<number>(),
        untouched = new Set<number>()
      for (const clause of clauses.slice(1)) {
        const measure = clause.match(
          /^(?:然后|最后|再|接着)?(?:在|对|只在)?Q(\d+)(?:上|的)?(?:改测|测量|测|读出|用)+([XYZ])(?:基|轴|测量|读出)*$/i,
        )
        const keepZero = clause.match(
          /^(?:让|使)?Q(\d+)(?:保持|维持|还是|为|设为)(?:全零|0|零|零态|初态)$/i,
        )
        const keepWire = clause.match(/^(?:让|使)?Q(\d+)(?:不动|不变|保持不变|保持原样)$/i)
        if (/^(?:其余|其他|其它)(?:轨道|轨|比特)?(?:保持|为)(?:全零|0|零|零态|初态)$/.test(clause))
          continue
        if (measure) {
          const q = +measure[1]
          if (q >= input.n || readWires.has(q)) throw Error('请逐轨指定一个有效的测量方向。')
          next.axes[q] = measure[2].toUpperCase() as Basis
          readWires.add(q)
        } else if (keepZero) zero.add(+keepZero[1])
        else if (keepWire) untouched.add(+keepWire[1])
        else return null
      }
      if ([...zero].some((q) => q >= input.n || q === a || q === b))
        throw Error('保持零态的轨道需在当前谱面内，且不能同时充当纠缠对。')
      if (untouched.size) {
        if (
          [...untouched].some(
            (q) => q === a || q === b || q >= input.n || zero.has(q) || readWires.has(q),
          )
        )
          throw Error('请核对要保持不变的轨道。')
        const kept = input.notes.filter((g) => untouched.has(g.q) || untouched.has(g.to))
        if (kept.some((g) => !untouched.has(g.q) || (g.to >= 0 && !untouched.has(g.to))))
          throw Error('原稿中有跨轨联动，无法单独保留指定轨道上的门。')
        for (const q of untouched) next.axes[q] = input.axes[q]
        const combined = score(
          input.n,
          [...next.notes, ...kept],
          next.axes,
          Math.max(next.steps, input.steps),
        )
        return checked(
          combined,
          '制备 Q' + a + ' 和 Q' + b + ' 的 Φ⁺，保留点名不动的轨道及其读出，其余轨道从零开始。',
        )
      }
      return checked(
        next,
        '从全零重新制备，让 Q' +
          a +
          ' 和 Q' +
          b +
          ' 组成 Φ⁺，其余轨保持零态。读出设为 ' +
          [...next.axes].reverse().join('') +
          '，最右是 Q0。',
      )
    }
    if (addition || onWire) {
      const op = alias((addition?.[1] ?? onWire?.[2])!),
        q = +(addition?.[2] ?? onWire?.[1])!
      const arg = addition?.[4] ?? onWire?.[3]
      const next = readText(
        op + ' Q' + q + (addition?.[3] ? ' Q' + addition[3] : '') + (arg ? ' ' + arg : ''),
      ).notes[0]
      const out = place(input, { ...next, at: endOf(input) })
      return checked(out, '末尾添加 ' + label(next) + '。已有门序和读出保持不变。')
    }
  } catch (e) {
    return { score: null, description: (e as Error).message }
  }
  return null
}
// A follow-up uses the author's bit order. The preparation's complex
// amplitudes are the fallback only if no verified pair accompanies the turn.
export function retargetPair(
  input: Score,
  request: string,
  weight: number | undefined,
  shift: number | undefined,
  previous?: ReturnType<typeof goal> | null,
) {
  const balanced =
    /(?:改回|恢复|改为|改成|重新|两项|它们|各占)(?:到|成)?(?:等概率|一半|各半|对半|五五开)/.test(request)
  const ratioOnly = /^\s*\d+(?:\.\d+)?\s*[:：比]\s*\d+(?:\.\d+)?\s*[。！!]?\s*$/.test(request)
  if (
    !validScore(input) ||
    (!previous && input.axes.some((x) => x !== 'Z')) ||
    (weight === undefined && shift === undefined && !balanced) ||
    (!balanced &&
      !ratioOnly &&
      !/(?:改为|改成|调成|调到|换成|调整|这一|这两|两项|前者|后者|第[一二](?:项|个|种)|保持|改到|概率比|比例|相位)/.test(
        request,
      )) ||
    /GHZ|W\s*态|贝尔|[Φφ]|全零|全一|簇态|均匀|(?:R[XYZ]|Q\d+|门序|单轨门)/i.test(request)
  )
    return null
  const items = probabilityEntries(state(input, false)).filter((t) => t.p > 1e-12)
  const pair = previous?.kind === 'duo' ? previous : null
  if (!pair && items.length !== 2) return null
  const current = pair?.phase ?? ((items[1].phase - items[0].phase + 540) % 360) - 180
  const amount = shift ?? 0
  const increase = /增加|再加|再转|再多转|再涨|递增/.test(request)
  const decrease = /减少|减去|再减|递减/.test(request)
  const angle =
    shift === undefined ? current : increase ? current + amount : decrease ? current - amount : amount
  const bits = pair?.bits ?? items.map((t) => t.name)
  const next = balanced ? 0.5 : (weight ?? pair?.weight ?? items[0].p)
  return goal('duo', input.n, bits, next, angle > 360 || angle < -360 ? angle % 360 : angle)
}

export type GateChoice = string | readonly SymbolName[]
const gateList = (m: string) =>
  m
    .split(/\s*(?:、|，|,|和|及|与|\/|或|\+|以及|\s+)\s*/)
    .map((x) => x.trim().replace(/门$/, '').trim())
    .filter(Boolean)
function resetGates(s: string) {
  return /(?:取消|清除|放开|解除|去掉|放宽|替换)(?:之前|原来|先前|此前|上次|所有|全部)?的?(?:门集|门类|门种|门型|可用门|门的类型|全部限制|约束|限制)/.test(
    s,
  )
}
// Persist only typed gate names. Retaining entire prompts as constraints
// can turn an unrelated edit from another branch into a silent override.
export function gatePolicy(s: string, prior: readonly SymbolName[] = symbols) {
  const text = s.toUpperCase().replace(/CNOT/g, 'CX')
  let allowed = [...(resetGates(text) ? symbols : prior)]
  const errors: string[] = []
  if (isCodeRequest(s)) return { allowed, errors }
  if (/(?:只|仅)(?:能|许|准|允许)?(?:用|使用)?(?:双比特门|两比特门|双轨门|两轨门|联动门)/.test(text))
    allowed = allowed.filter(linked)
  if (/(?:只|仅)(?:能|许|准|允许)?(?:用|使用)?(?:单比特门|单轨门)/.test(text))
    allowed = allowed.filter((op) => !linked(op))
  const filter = (clause: string, ban: boolean) => {
    const list = gateList(clause)
    const end = list.findIndex((token, i) => i > 0 && /^(?:GHZ|BELL|W|Q)$/.test(token))
    const set = end === -1 ? list : list.slice(0, end)
    const unknown = set.filter((k) => !symbols.includes(k as SymbolName))
    if (unknown.length) errors.push('不支持指定的门 ' + unknown.join('、'))
    allowed = allowed.filter((op) => (ban ? !set.includes(op) : set.includes(op)))
  }
  // Capture a separator only when another gate follows it. This leaves
  // trailing punctuation and following Chinese text outside of the set.
  const specification = text.replace(/[，,]\s*([XYZ]{1,6})\s*基/g, '。$1基')
  for (const clause of specification.matchAll(
    /(?:只(?:能|许|准)?|仅(?:限)?|限)(?:允许|使用|用|包含|采用)(?:使用|用)?\s*([A-Z]+(?:\s*门?\s*(?:、|，|,|和|及|与|\/|或|\+|以及|\s)\s*[A-Z]+)*)/g,
  ))
    filter(clause[1], false)
  for (const ban of specification.matchAll(
    /(?:(?:禁止|严禁)(?:使用|用)?|不用|不要用|不使用|不能用|不要使用|禁用|不允许(?:使用|用)?)\s*([A-Z]+(?:\s*门?\s*(?:、|，|,|和|及|与|\/|或|\+|以及|\s)\s*[A-Z]+)*)/g,
  ))
    filter(ban[1], true)
  return { allowed, errors }
}
export function gateErrors(input: Score, request: GateChoice) {
  const { allowed, errors } =
    typeof request === 'string' ? gatePolicy(request) : { allowed: request, errors: [] as string[] }
  const extra = new Set(input.notes.filter((t) => !allowed.includes(t.op)).map((t) => t.op))
  if (extra.size) errors.push('超出指定门集的操作有 ' + [...extra].join('、'))
  return errors
}
