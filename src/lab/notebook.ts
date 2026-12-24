import { asKey, axisName, label, ordered, word } from '../composer/score.ts'
import { compilerName, measured } from '../composer/compiler.ts'
import { description, parseRun, runReport, type RecordRun, type PageRun } from '../composer/records.ts'
import { textScore } from '../composer/text.ts'
import { distance } from '../composer/wave.ts'
import { describe, platforms, readReport, report, type Trial } from './runs.ts'
import { equal, nativeLine, noiseText, pct, wilson } from './engine.ts'
import type { Result } from './workspace.ts'

export function scoreSheet(row: PageRun, example?: string) {
  const { r, note, imported } = row,
    s = r.score,
    x = description(r)
  const name =
    example ||
    ordered(s.notes).slice(0, 3).map(label).join(' · ') + (s.notes.length > 3 ? ' …' : '') ||
    '空白谱面'
  return {
    type: 'score' as const,
    source: r,
    name,
    example: !!example,
    imported,
    note,
    forecast: null,
    axis: axisName(s),
    n: s.n,
    logical: x.logical,
    physical: r.raw,
    expected: x.expected,
    ideal: x.ideal,
    difference: x.tv,
    freq: x.observed,
    qcis: x.qcis,
    mapping: x.mapping,
    path: r.path,
    code: textScore(s),
    method: compilerName[r.program.engine],
    inputKey: asKey(s),
  }
}
export function pairSheet(row: Result) {
  const { t, note, imported, forecast } = row,
    x = describe(t),
    code = t.d.gates.map((g) => nativeLine(g)).join('\n')
  return {
    type: 'pair' as const,
    source: t,
    name: code.split('\n').slice(0, 3).join(' · ') + (t.d.gates.length > 3 ? ' …' : '') || '空制备',
    example: false,
    imported,
    note,
    forecast,
    axis: x.axis,
    n: 2,
    logical: [...t.counts],
    physical: [...t.counts],
    expected: [...x.expected],
    ideal: [...x.ideal],
    difference: x.distance,
    freq: [...x.frequencies],
    qcis: x.qcis,
    mapping: [...t.pair],
    path: [...t.pair],
    code,
    method: '双比特原生门',
    inputKey: JSON.stringify([t.d.gates, t.d.axes]),
  }
}
export type Sheet = ReturnType<typeof scoreSheet> | ReturnType<typeof pairSheet>
// A matching record may be a second independent run. Ask the importer
// instead of silently duplicating a measurement or discarding a repeat.
export function sameObservation(a: Sheet, b: Sheet) {
  return (
    !a.example &&
    !b.example &&
    a.source.backend === b.source.backend &&
    a.source.shots === b.source.shots &&
    a.qcis === b.qcis &&
    a.mapping.join(',') === b.mapping.join(',') &&
    a.physical.join(',') === b.physical.join(',')
  )
}
export function originOf(a: Sheet) {
  return (a.imported ? '导入声明 · ' : a.example ? '样例 · ' : '') + platforms[a.source.backend]
}
export const labelsFor = (a: Sheet) => a.logical.map((_, i) => word(i, a.n))
export const orderFor = (a: Sheet) =>
  a.source.backend === 'local'
    ? '逻辑位序'
    : measured(a.path)
        .reverse()
        .map((q) => 'Q' + q)
        .join(' ')
export const mappingFor = (a: Sheet) => a.mapping.map((q, i) => 'Q' + i + ' → Q' + q).join('，')
export const noiseFor = (a: Sheet) => {
  const r = a.source
  return r.backend === 'tianyan176'
    ? '关闭读出矫正，实际噪声未知'
    : '模拟读错 P(1|0) / P(0|1) 分别为 ' +
        (r.backend === 'tianyan_swn' ? noiseText(r.noise, a.n) : '各轨 ' + r.noise.join('% / ') + '%')
}
export const shortAt = (s: string) =>
  new Date(s).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
export const reportOf = (a: Sheet) => (a.type === 'score' ? runReport(a.source) : report(a.source))
export function readEntry(o: unknown): RecordRun | Trial {
  if (o && typeof o === 'object' && 'format' in o && o.format === 'qits.score.1') return parseRun(o)
  return readReport(o)
}
export function verifyAgain(a: Sheet) {
  const replay = readEntry(reportOf(a))
  return equal('raw' in replay ? replay.raw : replay.counts, a.physical)
}
export function compare(a: Sheet, b: Sheet) {
  if (a.n !== b.n) throw Error('请选择轨数相同的记录。')
  const issues: string[] = []
  if (a.axis !== b.axis) issues.push('读出方向不同')
  if (a.inputKey !== b.inputKey) issues.push('门序、拍号或读出设置有变化')
  if (a.source.backend !== b.source.backend) issues.push('运行后端不同')
  if (a.source.shots !== b.source.shots) issues.push('采样数不同')
  if (!equal(a.mapping, b.mapping)) issues.push('输出映射不同')
  if (!equal(a.source.noise, b.source.noise)) issues.push('读出噪声设置不同')
  if (a.qcis !== b.qcis) {
    const sameSequence =
      a.type === 'score' && b.type === 'score' && equal(a.source.program.gates, b.source.program.gates)
    issues.push(sameSequence ? '原生门序相同，物理位不同' : '原生指令不同')
  }
  if (a.imported || b.imported) issues.push('导入数据的来源未认证')
  const duplicate =
    (a.source.seed !== null && a.source.seed === b.source.seed) || equal(reportOf(a), reportOf(b))
  if (duplicate) issues.push('存在共享种子或相同记录')
  // For independent shots in two records, apply Hoeffding to the
  // signed weighted sum of indicators, then union bound over all bins.
  const band = Math.sqrt(
    0.5 * (1 / a.source.shots + 1 / b.source.shots) * Math.log((2 * a.logical.length) / 0.05),
  )
  const rows = a.freq.map((x, i) => {
    const diff = b.freq[i] - x
    return { i, diff, lo: Math.max(-1, diff - band), hi: Math.min(1, diff + band) }
  })
  const largest = rows.reduce((v, r) => (Math.abs(v.diff) < Math.abs(r.diff) ? r : v), rows[0])
  return {
    issues,
    rows,
    duplicate,
    largest,
    tv: distance(a.freq, b.freq),
    expected: distance(a.expected, b.expected),
  }
}
export function sheetCSV(a: Sheet, b?: Sheet) {
  const diff = b && compare(a, b)
  const header = [
    'bits_q_high_to_low',
    'ideal_a',
    'expected_a',
    'count_a',
    'frequency_a',
    'wilson_low_a',
    'wilson_high_a',
  ]
  if (b)
    header.push(
      'ideal_b',
      'expected_b',
      'count_b',
      'frequency_b',
      'wilson_low_b',
      'wilson_high_b',
      'frequency_b_minus_a',
      'simultaneous_lower',
      'simultaneous_upper',
    )
  return (
    [
      header.join(','),
      ...labelsFor(a).map((bits, i) => {
        const row: (string | number)[] = [
          '"' + bits + '"',
          a.ideal[i],
          a.expected[i],
          a.logical[i],
          a.freq[i],
          ...wilson(a.logical[i], a.source.shots),
        ]
        if (b && diff)
          row.push(
            b.ideal[i],
            b.expected[i],
            b.logical[i],
            b.freq[i],
            ...wilson(b.logical[i], b.source.shots),
            diff.rows[i].diff,
            ...(diff.duplicate ? ['', ''] : [diff.rows[i].lo, diff.rows[i].hi]),
          )
        return row.join(',')
      }),
    ].join('\r\n') + '\r\n'
  )
}
const fixed = (x: number) => x.toFixed(6)
export function sheetMarkdown(a: Sheet, b?: Sheet, includeNotes = false) {
  const table = (a: Sheet, side: string) => {
    const r = a.source
    return [
      '## ' + side + ' · ' + originOf(a),
      '',
      a.n + ' 轨 · ' + a.axis + ' 读出 · ' + r.shots + ' 次 · ' + a.method + '。读数最右为 Q0。',
      '',
      r.backend === 'local'
        ? '本地伪随机采样，种子 ' + r.seed + '。QCIS 为可供复算的编译结果，采样使用逻辑线路。'
        : '原始读数从左到右为 ' + orderFor(a) + '。末端映射为 ' + mappingFor(a) + '。',
      '',
      noiseFor(a) + '。',
      '',
      a.imported ? '本条从文件导入，只检查内部一致性，未认证来源。' : '',
      '',
      '| 读数 | 理想 | 预测 | 计数 | 频率 | 逐项 Wilson 95% 区间 |',
      '| --- | ---: | ---: | ---: | ---: | --- |',
      ...labelsFor(a).map(
        (l, i) =>
          '| `' +
          l +
          '` | ' +
          [
            fixed(a.ideal[i]),
            fixed(a.expected[i]),
            a.logical[i],
            fixed(a.freq[i]),
            wilson(a.logical[i], r.shots).map(fixed).join(' – '),
          ].join(' | ') +
          ' |',
      ),
      '',
      '与预测的总变差距离为 ' +
        fixed(a.difference) +
        '。' +
        (r.noise.some(Boolean) ? '预测包含已设置的读出噪声。' : '预测使用理想演化。'),
      '',
      '### 逻辑输入',
      '',
      '```text',
      a.code || '空制备',
      '```',
      '',
      '### 原生 QCIS',
      '',
      '```text',
      a.qcis,
      '```',
      '',
      '原始计数按位串升序排列。',
      '',
      '```text',
      a.physical.join(', '),
      '```',
      '',
      ...(includeNotes && a.note
        ? [
            '### 手记',
            '',
            ...a.note
              .replace(/\r\n?/g, '\n')
              .split('\n')
              .map((v) => '    ' + v),
            '',
          ]
        : []),
    ]
  }
  const lines = [
    '# Q-ITS ' + (b ? '对照实验' : '实验记录'),
    '',
    '所有区间均假定同一条件下重复采样相互独立。单个测量基的结果无法独立证明纠缠，也不能据此判定某个门发生故障。',
    '',
  ]
  if (b) {
    const d = compare(a, b)
    lines.push(
      '## 差异摘要',
      '',
      'A 与 B 的经验总变差距离为 ' + fixed(d.tv) + '，预测分布间的距离为 ' + fixed(d.expected) + '。',
      '',
      d.issues.length ? '需区分的条件包括' + d.issues.join('、') + '。' : '两次记录的设置一致。',
      '',
      '| 读数 | B − A | 同时 95% 界 |',
      '| --- | ---: | --- |',
      ...d.rows.map(
        (x) =>
          '| `' +
          word(x.i, a.n) +
          '` | ' +
          pct(x.diff, 3) +
          ' | ' +
          (d.duplicate ? '—' : pct(x.lo, 3) + ' – ' + pct(x.hi, 3)) +
          ' |',
      ),
      '',
      '频率差按 B 减 A 计算。假定两组采样独立，对各读数使用 Hoeffding 界并取并集界。疑似重复时不展示差异界。条件变化只能做描述性对比。',
      '',
    )
  }
  lines.push(...table(a, 'A'))
  if (b) lines.push(...table(b, 'B'))
  return lines.join('\n')
}
