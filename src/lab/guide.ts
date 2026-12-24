import {
  profile,
  axesName,
  compile,
  corr,
  design,
  equal,
  exact,
  gate,
  ideal,
  isCounts,
  normalize,
  pct,
  prep,
  tv,
  validDesign,
  bell,
  ramsey,
  xx,
  zz,
  type Cells,
  type Design,
} from './engine.ts'
import { libraryRows } from './stability.ts'
import { countId, fromSource, type Source } from './evidence.ts'
import { platforms, validSpec, type Spec } from './runs.ts'
export type Context = { spec: Spec; counts: Cells | null; archiveId?: string }
export function archiveContext(s: Source): Context {
  const b = s.batch
  return {
    archiveId: countId(s),
    spec: {
      d: fromSource(s),
      pair: b.pair,
      backend: b.backend,
      noise: b.readout?.[0] ?? [0, 0],
      shots: b.shots,
    },
    counts: s.row.counts,
  }
}
export function resolveQuery(x: unknown): Query | null {
  if (validQuery(x)) return x
  if (
    !exact(x, ['archiveId', 'history', 'question']) ||
    typeof x.archiveId !== 'string' ||
    !validQuestion(x.question) ||
    !Array.isArray(x.history) ||
    x.history.length > 3 ||
    !x.history.every(validQuestion)
  )
    return null
  const row = libraryRows.find((r) => countId(r) === x.archiveId)
  return row ? { ...archiveContext(row), question: x.question, history: x.history } : null
}
export type Query = Context & { question: string; history: string[] }
const hasCZ = (d: Design) => d.gates.some((g) => g[0] === 'CZ')
export function actions(d: Design) {
  const flip = design(d.gates, equal(d.axes, xx) ? zz : xx)
  const right = design(d.gates, [0, 90])
  const alt = design([...d.gates, gate('RZ', 0, 180)], d.axes)
  const noCZ = design(
    d.gates.filter((g) => g[0] !== 'CZ'),
    d.axes,
  )
  return [
    { key: 'switch', title: '改测 ' + axesName(flip.axes), d: flip },
    { key: 'right', title: '只在 Q0 测 X', d: right },
    { key: 'omit', title: '移除 CZ 门', d: noCZ },
    { key: 'flip', title: '给 Q0 加 π 相位', d: alt },
    { key: 'control', title: '制备 01 作为对照', d: prep('01') },
    { key: 'yy', title: '在两位上测 Y', d: design(d.gates, ['Y', 'Y']) },
  ].filter((item) => validDesign(item.d) && !equal(item.d, d))
}
export type Message = { source: 'local' | 'model'; answer: string; question: string; action: string }
export const privateText = (s: string) =>
  /https?:|[{}`]|<\/?(?:script|img|html|iframe|svg|style|link|a\s)\b|bearer\s|(?:api.?key|password|token)\s*[:=]|(?:sk[-_]|gh[pousr]_)[\w-]{7,}|\d{10,}|\S+@\S+\.\S+|[a-zA-Z0-9_-]{30,}|[\u0000-\u0008\u000b-\u001f]/i.test(
    s,
  )
export function validQuestion(q: unknown): q is string {
  return typeof q === 'string' && q.trim().length > 0 && q.length <= 320 && !privateText(q)
}
export function validQuery(x: unknown): x is Query {
  if (
    !exact(x, ['question', 'history', 'spec', 'counts']) ||
    !validQuestion(x.question) ||
    !Array.isArray(x.history) ||
    x.history.length > 3 ||
    !x.history.every(validQuestion)
  )
    return false
  if (!exact(x.spec, ['d', 'noise', 'backend', 'pair', 'shots'])) return false
  const spec = { id: '0'.repeat(32), ...x.spec }
  return validSpec(spec) && (x.counts === null || isCounts(x.counts, spec.shots))
}
export function facts({ spec, counts, archiveId }: Context) {
  const saved = archiveId ? libraryRows.find((r) => countId(r) === archiveId) : undefined
  const p = ideal(spec.d)
  return {
    order: 'Q1 Q0',
    readout: axesName(spec.d.axes),
    qcis: compile(spec.d),
    preparation: spec.d.gates.map(([op, q, v]) =>
      op === 'RZ' ? 'Q' + q + ' RZ ' + v + '°' : op === 'CZ' ? 'CZ Q0 Q1' : op + ' Q' + q,
    ),
    verifiedNote: equal(spec.d.gates, ramsey(90).gates)
      ? 'Q0 依次绕 Y 正转四分之一圈、绕 Z 正转四分之一圈、绕 Y 负转四分之一圈。另一位理想制备为 0。'
      : equal(spec.d.gates, bell(0).gates) || equal(spec.d.gates, bell(180).gates)
        ? '含 CZ 时目标是 Φ' +
          (spec.d.gates.length === 5 ? '正' : '负') +
          '。若删去 CZ，Q1 回到 0，Q0 为 X 本征态，所以两位测 X 时绝不会四种读数均匀。'
        : null,
    target: p.map((v) => +v.toFixed(6)),
    idealCorrelation: +corr(p).toFixed(5),
    readoutFlipPercent:
      spec.backend === 'tianyan176'
        ? null
        : (saved?.batch.readout ??
          (spec.backend === 'tianyan_swn' ? profile(spec.noise, 2) : [spec.noise, spec.noise])),
    readoutNote:
      spec.backend === 'tianyan176'
        ? '未注入仿真噪声。真机在这次执行中的实际读出误差未知。'
        : '两位模拟翻转参数按 Q0、Q1 排列，分别为 P(1|0)、P(0|1)。',
    source: counts ? (saved ? '归档 · ' : '') + platforms[spec.backend] : '仅理论，没有采样',
    measured: counts,
    mapping: spec.pair,
    observedCorrelation: counts ? +corr(counts).toFixed(5) : null,
    alternatives: actions(spec.d).map((t) => ({
      code: t.key,
      change: t.title,
      ideal: ideal(t.d).map((v) => +v.toFixed(4)),
    })),
  }
}
export function fallback(q: Query): Message {
  const {
    spec: { d, backend },
    counts,
    question,
  } = q
  const deals = actions(d)
  let key = 'switch'
  let answer = '先固定同一份制备，只换测量轴。一个基的直方图只报告各结果的概率，不能恢复相对相位。'
  let ask = '换基后，哪些格子的频率会改变？'
  if (/偏|异常|误差|真机|噪声|不一致/.test(question) && counts) {
    key = 'control'
    answer =
      '这次' +
      platforms[backend] +
      '的频率与理想分布相距 ' +
      pct(tv(normalize(counts), ideal(d))) +
      '（总变差距离）。先用已知输入检验位序和读出，随后只改变一个门。一次偏差不能确认故障原因。'
    ask = '在没有纠缠门的对照中，读数是否仍向同一位偏移？'
  } else if (/CZ|门的|省略|去掉|反例/i.test(question) && hasCZ(d)) {
    key = 'omit'
    answer =
      'CZ 只翻转 |11⟩ 分量的相位。后续旋转能把相位差变成可观察的频率差。保留所有其他门，再把有无 CZ 的结果并排比较。'
    ask = '这对线路在哪个测量方向上的差别最明显？'
  } else if (/纠缠|证明|相关|关联/.test(question)) {
    answer =
      '单一测量方向上的强关联也可能来自经典随机制备。你可以保持制备相同，在另一组新副本上用互补基读出，再检查两组数据是否都符合预言。'
    ask = '若每次随机准备 00 或 11，换到 X 基会怎样？'
  } else if (/相位|干涉/.test(question)) {
    key = 'flip'
    answer =
      '相对相位改变振幅的合成方式。直接测 Z 看不到最后一个 RZ 的相位作用，测 X 时不同路径可以相长或相消。'
    ask = '如果在末尾再增加半圈相位，哪两种读数会互换？'
  }
  const chosen = deals.find((x) => x.key === key) ?? deals[0]
  if (chosen.key !== key || key === 'flip' || tv(ideal(chosen.d), ideal(d)) < 1e-10)
    ask = '试着' + chosen.title + '。对比两张理想分布，哪些概率相同，哪些不同？'
  return { source: 'local', answer, question: ask, action: chosen.key }
}

// Keep short, explicitly negative statements about the limits of evidence.
// Do not strip an entire sentence: a later, positive claim must still be tested.
export const assertionText = (s: string) =>
  s
    .replace(/\s+/g, '')
    .replace(
      /(?:不足以|不能|无法|不应|难以|尚未|并未|没有|并不|不可|还不能|未能)(?:仅凭这[些个]?(?:计数|读数|结果|数据))?(?:直接|充分|单独|严格|独立|据此|就|确定地|可靠地|从而|明确|真正|完全|唯一|用于){0,3}(?:证明|证实|判断|确认|确定|认证)(?:了|存在|产生|获得|实现|就是|有|已|的|量子|这|是|两位|形成|发生){0,7}(?:纠缠|故障|损坏)/g,
      '',
    )
export const overclaim = (s: string) =>
  /(?:证明|证实|确认|认证|必然|肯定|一定)(?:了|存在|产生|获得|实现|就是|有|已|的|量子|这|是|两位|形成|为|处于|达到|状态){0,7}纠缠|(?:肯定|一定|必然|确定|证实|证明|无疑|确实).{0,10}(?:坏|故障|失效|损坏)|(?:故障|损坏).{0,6}(?:确认|确定|必然)/.test(
    assertionText(s),
  )
