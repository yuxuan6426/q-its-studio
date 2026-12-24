import { isDeepStrictEqual } from 'node:util'
import { independentCheck } from '../src/domain/report.ts'
import { percent } from '../src/domain/physics.ts'
import { parseRun, description } from '../src/composer/records.ts'
import { readCompiled, readReceipt } from '../src/lab/recovery.ts'
import { axisName, counts, pending, validScore } from '../src/composer/score.ts'
import { omissionReport } from '../src/composer/omit.ts'
import { probeInputs, probeReport } from '../src/composer/probes.ts'
import { comparisonReport, inspectBasis, rankReadouts, tryBasis } from '../src/composer/distinguish.ts'
import { exportTerms, timeline } from '../src/composer/interference.ts'
import { readReport, describe, platforms } from '../src/lab/runs.ts'
import { exact, labels, pct } from '../src/lab/engine.ts'
import { groups, tomography, physicalProjection } from '../src/lab/evidence.ts'
import { openDeck, solutionReport } from '../src/composer/gaps.ts'
import { signReport } from '../src/lab/signStudy.ts'
import { ryReport, readRy } from '../src/lab/ryStudy.ts'
import { sweepReport } from '../src/composer/sweep.ts'
import { replayMove } from '../src/composer/moves.ts'
import { readProject } from '../src/composer/project.ts'
import { decisionReport, phaseStudy, phaseTotal } from '../src/lab/phaseEvidence.ts'
import { libraryRows, stabilityReport } from '../src/lab/stability.ts'

function requireMatch(ok) {
  if (!ok) throw Error('结构或复算结果不符')
}

// Integer counts, strings, circuit metadata and keys must match. The
// small allowance is for floating-point differences across JS engines.
function same(a, b) {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') {
    return (
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      !(Number.isInteger(a) && Number.isInteger(b)) &&
      Math.abs(a - b) <= 1e-11
    )
  }
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) && Array.isArray(b) && a.length === b.length && b.every((v, i) => same(a[i], v))
    )
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const keys = Object.keys(b)
  return (
    keys.length === Object.keys(a).length && keys.every((k) => Object.hasOwn(a, k) && same(a[k], b[k]))
  )
}

function checkLibrary(entries) {
  requireMatch(entries.length > 0 && entries.length <= libraryRows.length)
  const seen = new Set()
  let shots = 0
  for (const x of entries) {
    requireMatch(Number.isInteger(x?.shots) && x?.entries?.[0]?.counts?.every(Number.isSafeInteger))
    const i = libraryRows.findIndex(({ batch, row }) =>
      isDeepStrictEqual(x, { ...batch, entries: [row] }),
    )
    requireMatch(i >= 0 && !seen.has(i))
    seen.add(i)
    shots += libraryRows[i].batch.shots
  }
  return [
    '主实验档案 · ' + seen.size + ' 条原始记录 · ' + shots + ' 次采样',
    '线路、物理位、采集批次与计数均与随附档案一致。',
  ]
}

export function replay(input) {
  if (Array.isArray(input)) return checkLibrary(input)
  requireMatch(input && typeof input === 'object')
  switch (input.format) {
    case 'qits.report.v1': {
      requireMatch(independentCheck(input))
      const result = [input.route + ' · ' + input.reading.length + ' 个已提交步骤']
      if (input.hardware)
        result.push('天衍 176 同值率 ' + input.hardware.same + '/128 = ' + percent(input.hardware.rate))
      for (const row of input.assessment)
        result.push(row.dimension + '　' + (row.supported ? '证据充分' : '有待补充'))
      return result
    }
    case 'qits.studio.2': {
      const t = readReport(input),
        d = describe(t)
      return [
        '双比特 · ' + platforms[t.backend] + ' · ' + d.axis + ' · ' + t.shots + ' 次',
        '相对预测的总变差距离 ' + d.distance.toFixed(6),
        provenance(t),
      ]
    }
    case 'qits.score.1': {
      const r = parseRun(input),
        d = description(r)
      return [
        '编排记录 · ' +
          platforms[r.backend] +
          ' · ' +
          r.score.n +
          ' 轨 · ' +
          axisName(r.score) +
          ' · ' +
          r.shots +
          ' 次',
        '相对预测的总变差距离 ' + d.tv.toFixed(6) + ' · 逻辑计数 ' + d.logical.join(' '),
        provenance(r),
      ]
    }
    case 'qits.submission.1': {
      const v = readReceipt(input)
      return [
        '天衍 176 底稿 · ' + ('score' in v ? v.score.n + ' 轨' : '双比特') + ' · 计划 ' + v.shots + ' 次',
        '已核对线路、物理映射与采样设置，文件不包含提交或完成证明。',
      ]
    }
    case 'qits.compiled.1': {
      const { score, chosen: check } = readCompiled(input)
      return [
        '编译检查 · ' +
          score.n +
          ' 轨 · ' +
          check.size +
          ' 个原生门 · ' +
          check.cz +
          ' 个 CZ · 深度 ' +
          check.depth,
        '已核对全部输入列、末布局、读出映射和 QCIS。',
      ]
    }
    case 'qits.stability.1': {
      const ref = stabilityReport(input.data.series.length)
      // Only the Wilson endpoints may differ by small rounding errors.
      const discrete = ({ metrics, ...rest }) => ({
        ...rest,
        metrics: metrics.map(({ points, ...m }) => ({
          ...m,
          points: points.map((p) => {
            if (!p) return p
            const { low, high, ...fields } = p
            return fields
          }),
        })),
      })
      requireMatch(same(input, ref) && isDeepStrictEqual(discrete(input), discrete(ref)))
      return [
        '天衍 176 跨时段复测 · ' + ref.timeline.length + ' 批 · ' + ref.total + ' 次采样',
        '已核对固定线路、回读方式、同值与指定读数、Wilson 区间和执行时刻。',
      ]
    }
    case 'qits.gaps.1': {
      const deck = openDeck(input)
      return [
        '补全缺拍 · ' +
          deck.card.slots.length +
          ' 个位置，已穷举 ' +
          deck.table.length +
          ' 种填法，确认题目有解。',
      ]
    }
    case 'qits.filled.1': {
      const expected = solutionReport(openDeck(input.card), input.picks)
      requireMatch(same(input, expected))
      return [
        '补全缺拍 · 复原成功 · ' + expected.alternatives + ' 种有效填法',
        '目标态保真度 ' + expected.overlap.toFixed(8) + ' · Z 概率距离 ' + expected.tv.toFixed(8),
      ]
    }
    case 'qits.move.1': {
      const move = replayMove(input)
      requireMatch(same(input, move))
      return [
        '接着搭 · ' + move.next.n + ' 轨 · ' + move.cost.total + ' 个门',
        '复核全零输入下的制备，目标态保真度 ' +
          move.result.overlap.toFixed(8) +
          '，Z 概率的总变差距离 ' +
          move.result.tv.toFixed(8) +
          '。',
      ]
    }
    case 'qits.edit.2':
    case 'qits.edit.1': {
      const { score: s, settings } = readProject(input),
        k = s.notes.filter(pending).length
      return [
        '编辑谱面 · ' +
          s.n +
          ' 轨 · ' +
          s.steps +
          ' 拍 · ' +
          counts(s).total +
          ' 个门' +
          (settings ? ' · ' + settings.bpm + ' BPM' + (settings.objective ? ' · 含创作目标' : '') : ''),
        k ? '仍有 ' + k + ' 个联动门待补全，仅确认草稿格式。' : '谱面结构有效，尚未采样。',
      ]
    }
    case 'qits.ry.1': {
      const check = readRy(input.data)
      const reference = ryReport()
      requireMatch(isDeepStrictEqual(input.data, reference.data) && same(input, reference))
      return [
        '单轨 RY · ' + check.points.length + ' 条云端线路 · ' + check.total + ' 次采样',
        '十点拟合 · 同批新样本检验 · 平均绝对偏差 ' + pct(check.base, 4) + ' → ' + pct(check.adjusted, 4),
      ]
    }
    case 'qits.sweep.1': {
      const { spec, selected, samples } = input
      const expected = sweepReport(spec, selected?.deg, samples === null ? null : samples?.plan)
      if (samples !== null) {
        requireMatch(Array.isArray(samples.rows) && samples.rows.length === expected.samples.rows.length)
        for (const row of samples.rows)
          requireMatch(
            Number.isSafeInteger(row.seed) &&
              Number.isSafeInteger(row.positive) &&
              Number.isSafeInteger(row.deg) &&
              Array.isArray(row.counts) &&
              row.counts.every(Number.isSafeInteger),
          )
      }
      requireMatch(same(input, expected))
      const { analysis } = expected
      const summary = [
        '单门调参 · ' +
          spec.meter.basis +
          ' · ' +
          spec.meter.read +
          ' · ' +
          (analysis.attainable ? '目标可达' : '目标不可达'),
        '理想范围 ' +
          analysis.low.toFixed(8) +
          ' 到 ' +
          analysis.high.toFixed(8) +
          ' · 选定 ' +
          selected.deg +
          '° 时 ' +
          expected.selected.value.toFixed(8),
      ]
      if (samples)
        summary.push(
          '重放 ' +
            samples.plan.points +
            ' 个角度，各 ' +
            samples.plan.shots +
            ' 次本地采样。已核对逐项计数、区间和拟合。',
        )
      return summary
    }
    case 'qits.omission.1': {
      const { original, removed } = input
      requireMatch(validScore(original) && Array.isArray(removed) && removed.every(Number.isInteger))
      const report = omissionReport(original, removed)
      requireMatch(
        same(input, report) &&
          input.pairTolerance === report.pairTolerance &&
          input.compareTolerance === report.compareTolerance,
      )
      for (const k of ['normalizedResidual', 'traceDistance', 'tv']) {
        requireMatch(
          input[k] >= 0 && input[k] >= report.compareTolerance === report[k] >= report.compareTolerance,
        )
      }
      requireMatch(
        input.normalizedResidual <= report.pairTolerance ===
          report.normalizedResidual <= report.pairTolerance,
      )
      const verdicts = {
        original: '原稿',
        equivalent: '变换保持',
        readout: '读数可分',
        state: '制备态可分',
        process: '其他输入可能区分',
        small: '微小差异',
      }
      return [
        '拆门试听 · 暂停 ' + removed.length + ' 个门 · ' + verdicts[report.verdict],
        '全零输入 ' +
          report.axes +
          ' 基概率距离 ' +
          report.tv.toFixed(8) +
          ' · 全矩阵残差 ' +
          report.normalizedResidual.toExponential(3),
      ]
    }
    case 'qits.paths.1': {
      const { score, cut, readout, wire, angleDegrees } = input
      requireMatch(validScore(score) && typeof readout === 'string' && /^[01]{1,6}$/.test(readout))
      const expected = exportTerms(timeline(score), cut, parseInt(readout, 2), wire, angleDegrees)
      requireMatch(same(input, expected))
      return [
        '干涉实验 · 切入点 ' + cut + ' · 追踪 ' + readout + ' · ' + expected.terms.length + ' 项贡献',
        '连续演化 ' +
          pct(expected.coherent, 5) +
          ' · 中途测全部 Z 并忘掉结果 ' +
          pct(expected.afterIgnoredZ, 5),
      ]
    }
    case 'qits.decision.1': {
      const checked = decisionReport(input.axis, input.rule)
      requireMatch(isDeepStrictEqual(input.raw, checked.raw) && same(input, checked))
      return [
        '三轨相位判别 · ' + input.axis + ' · ' + (checked.original ? '预先确定的规则' : '探索性规则'),
        '核对 ' +
          phaseStudy.length +
          ' 组档案、' +
          phaseTotal +
          ' 次有效采样和各组判对数。失败批次保留为空。',
      ]
    }
    case 'qits.sign.1': {
      const verified = signReport()
      requireMatch(isDeepStrictEqual(input.data, verified.data) && same(input, verified))
      return [
        '受控翻转 · 48 条线路 · ' + verified.total + ' 次采样',
        ...verified.analysis.map(
          ({ backend, test }) =>
            platforms[backend] + ' · 0+ 输入，XX 读出 · 按事先规则判对 ' + test.hits + ' / ' + test.total,
        ),
      ]
    }
    case 'qits.inputs.1': {
      requireMatch(Array.isArray(input.original) && input.original.length === 2)
      const scan = probeInputs(...input.original)
      const view = scan.inspect(input.selected)
      requireMatch(same(input, probeReport(scan, view)))
      return [
        '输入检查 · ' + scan.tests.length + ' 组输入 · 选用 ' + input.selected,
        '读出前过程重合度 ' +
          scan.process.toFixed(8) +
          ' · 所选输入的最佳逐轨读出 ' +
          view.prediction.options[0].basis +
          ' · 单次理想判对率 ' +
          pct((1 + view.prediction.options[0].tv) / 2, 5),
      ]
    }
    case 'qits.discrimination.1': {
      const { preparation, selected, trial } = input
      requireMatch(Array.isArray(preparation) && preparation.length === 2 && typeof selected === 'string')
      const plan = rankReadouts(...preparation),
        exp = inspectBasis(plan, selected)
      if (trial !== null) {
        const a = parseRun(trial.a),
          b = parseRun(trial.b)
        requireMatch(
          a.backend === 'local' &&
            b.backend === 'local' &&
            a.shots === b.shots &&
            b.shots === trial.shots,
        )
        for (const key of ['shots', 'correct', 'total', 'hitA', 'hitB', 'ties'])
          requireMatch(Number.isSafeInteger(trial[key]))
      }
      const sample =
        trial === null ? undefined : tryBasis(exp, trial.shots, [trial.a.entry.seed, trial.b.entry.seed])
      requireMatch(same(input, comparisonReport(plan, exp, sample)))
      const summary = [
        '选基对照 · ' +
          plan.options.length +
          ' 个方向组合 · ' +
          selected +
          ' 单次理想判对率 ' +
          pct(exp.accuracy, 5),
        '逐轨最佳 ' + plan.options[0].basis + ' · 任意单份测量上限 ' + pct(plan.bound, 5),
      ]
      if (sample) summary.push('独立种子重放 · 判对 ' + trial.correct + ' / ' + trial.total + ' 次')
      return summary
    }
    default: {
      if (input.entries) return checkLibrary([input])
      const b = groups.find((x) => x.stage === 'pauli' && isDeepStrictEqual(input.source, x))
      requireMatch(b)
      const linear = tomography(b),
        projected = physicalProjection(linear.rho)
      requireMatch(
        same(input, {
          basis: labels,
          source: b,
          method: 'linear inversion + Frobenius projection',
          linear,
          projected,
        }),
      )
      return [
        '九组读出层析 · ' + platforms[b.backend] + ' · ' + 9 * b.shots + ' 次',
        '与 Φ⁺ 的重叠 · 线性 ' + linear.overlap.toFixed(6) + ' · 投影后 ' + projected.overlap.toFixed(6),
      ]
    }
  }
}

function provenance(entry) {
  return entry.backend === 'local'
    ? '使用原始种子逐项重放计数。'
    : '核对计算与报告内部的一致性，无法据此认证外部平台来源。'
}
