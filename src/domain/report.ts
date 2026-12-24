import {
  datasetHash,
  distribution,
  hardwareStats,
  labels,
  matchRate,
  pair,
  percent,
  prepA,
  prepB,
  control,
  runs,
  sources,
  version,
  transferSample,
  candidates,
  reverse,
  gapTail,
  observedGap,
} from './physics.ts'
import {
  assess,
  describe,
  diagnosticNote,
  forecastNotes,
  guidance,
  hardwareNotes,
  modes,
  probeNotes,
  questions,
  revisionNote,
  titles,
  type Reason,
} from './lesson.ts'
import { answersOf, complete, current, isAttempt, type Attempt } from './session.ts'

export function reading(a: Attempt) {
  const known = answersOf(a)
  return a.entries.map(({ step, data }) => {
    const responses = questions(step, known, a.mode).map((q) => ({
      question: q.title,
      answer: describe(q, data[q.key]),
    }))
    const details: string[] = []
    switch (step) {
      case 'reason':
        details.push('本地追问 · ' + guidance[data.why as Reason])
        break
      case 'probe':
        details.push(probeNotes[data.next])
        break
      case 'forecast':
        if (known.verify)
          details.push(
            'X 基理论同值率依次为 ' +
              forecastNotes(known)
                .map((x) => x.key + ' ' + x.expected)
                .join('、') +
              '。',
          )
        break
      case 'verify':
        details.push('已查看 X 基，提交时角度为 ' + data.angle + '°。' + revisionNote(known))
        break
      case 'swap':
        details.push(
          '已交换位序，交换前后同值率均为 ' +
            percent(matchRate(pair.counts)) +
            '。' +
            hardwareNotes[data.cause],
        )
        break
      case 'diagnose':
        details.push(diagnosticNote(known))
        break
      case 'debrief':
        details.push('仅看 Z 基无法区分省略 CZ 和重置 Q7 两个假设。两者均未在真机上证实。')
        break
    }
    return { step, title: titles[step], responses, details }
  })
}
export function buildReport(a: Attempt) {
  if (!isAttempt(a)) throw Error('invalid attempt')
  const known = answersOf(a)
  const included = known.swap ? runs : known.verify ? [prepA, prepB] : []
  const angle = Number(known.verify?.angle ?? 0)
  return {
    format: 'qits.report.v1',
    dataset: version,
    sha256: datasetHash,
    lesson: '相同的读数，同一个量子态？',
    route: modes[a.mode],
    finished: complete(a),
    through: titles[current(a)],
    attempt: structuredClone(a),
    reading: reading(a),
    assessment: assess(known),
    observations: {
      order: labels,
      initial: [prepA.counts, prepB.counts],
      runs: included,
      sourceDate: '2026-12-23',
    },
    ...(known.verify
      ? {
          theory: {
            label: '理想计算，未采样',
            angles: [...new Set([0, angle, 90])]
              .sort((x, y) => x - y)
              .map((degrees) => ({
                degrees,
                probabilities: Object.fromEntries(candidates.map((k) => [k, distribution(k, degrees)])),
              })),
          },
        }
      : {}),
    ...(known.swap
      ? {
          hardware: {
            ...hardwareStats(),
            flipped: reverse(pair.counts),
            control: control.id,
            observed: pair.id,
            mapping: '暂按左 Q7、右 Q1 解读，需独立校验',
          },
        }
      : {}),
    ...(known.verify
      ? {
          sampling: {
            model: '两个独立的二项计数，每组 128 次，00 概率均为 1/2',
            gap: observedGap,
            tail: gapTail(observedGap),
          },
        }
      : {}),
    ...(known.transfer ? { challenge: { type: '构造情境', counts: transferSample } } : {}),
    limitations: '只描述本次作答。无身份标识，无学习效果推断。理论预测不代表新增实验。',
  }
}
export function markdown(a: Attempt) {
  const r = buildReport(a)
  const lines = [
    '# Q-ITS 实验记录　' + r.lesson,
    '',
    r.route + ' · ' + (r.finished ? '已完成' : '进度至' + r.through),
    '',
    r.limitations,
    '',
    '## 探究过程',
    '',
  ]
  for (const row of r.reading) {
    lines.push('### ' + row.title, '')
    for (const response of row.responses) lines.push('- ' + response.question + '　' + response.answer)
    for (const detail of row.details) lines.push('- ' + detail)
    lines.push('')
  }
  if (r.finished) {
    lines.push(
      '## 迁移解析',
      '',
      '构造情境，Z 基计数按 00、01、10、11 顺序为 ' + transferSample.join('、') + '。',
      '',
    )
    for (const x of r.assessment)
      lines.push(
        '### ' + x.dimension + '　' + (x.supported ? '证据充分' : '有待补充'),
        '',
        x.explanation,
        '',
      )
  }
  lines.push(
    '## 观测依据',
    '',
    '天衍归档于 ' + r.observations.sourceDate + '。每组 128 次，关闭读出矫正。',
    '',
    '| 来源 | 线路 | 00 | 01 | 10 | 11 | 同值率 |',
    '|---|---|---:|---:|---:|---:|---:|',
  )
  if (!r.observations.runs.length)
    r.observations.initial.forEach((c, i) =>
      lines.push(
        ' | 仿真记录 | ' + (i ? 'B' : 'A') + ' | ' + c.join(' | ') + ' | ' + percent(matchRate(c)) + ' |',
      ),
    )
  else
    for (const run of r.observations.runs)
      lines.push(
        '| ' +
          sources[run.kind] +
          ' | ' +
          run.id +
          ' | ' +
          run.counts.join(' | ') +
          ' | ' +
          percent(matchRate(run.counts)) +
          ' |',
      )
  if (r.hardware) {
    const h = r.hardware
    lines.push(
      '',
      '天衍 176 的关联实验同值为 ' +
        h.same +
        '/128，95% Wilson 区间为 ' +
        h.interval.map((p) => percent(p)).join(' 至 ') +
        '，假定每次采样独立且概率稳定。' +
        h.mapping +
        '。单次记录无法定位故障或确认纠缠。',
    )
  }
  if (r.theory) {
    lines.push(
      '',
      '## 理论预测',
      '',
      '每次使用新副本，两位同向旋转。表内为同值率，未采样。',
      '',
      '| 角度 | A | B | C |',
      '|---:|---:|---:|---:|',
    )
    for (const row of r.theory.angles)
      lines.push(
        '| ' +
          row.degrees +
          '° | ' +
          candidates.map((k) => percent(matchRate(row.probabilities[k]))).join(' | ') +
          ' |',
      )
    lines.push(
      '',
      '若两组各包含 128 次独立采样且 00 概率均为一半，两组 00 计数之差的绝对值至少为 ' +
        observedGap +
        ' 的概率约为 ' +
        percent(gapTail(observedGap)) +
        '。这是特定采样模型的预言，无法据此反推量子态相同的概率。',
    )
  }
  lines.push('', '数据版本 `' + version + '`', '', '归档 SHA-256 `' + datasetHash + '`', '')
  return lines.join('\n')
}
export function independentCheck(obj: unknown) {
  if (obj === null || typeof obj !== 'object' || !('attempt' in obj) || !isAttempt(obj.attempt))
    return false
  return JSON.stringify(obj) === JSON.stringify(buildReport(obj.attempt))
}
