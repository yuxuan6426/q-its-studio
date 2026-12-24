import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Cloud, Download, LoaderCircle, Workflow } from 'lucide-react'
import { design, noiseText, shotsList, type Gate, type Noise } from '../../lab/engine.ts'
import { receipt } from '../../lab/recovery.ts'
import { id, platforms, type Platform } from '../../lab/runs.ts'
import { convertCircuit } from '../../lab/simulators.ts'
import { ResourceChoice, useResources, resourceBlocked } from '../Resources.tsx'
import type { StudioState } from '../../lab/workspace.ts'
import {
  backToBench,
  bare,
  compilerName,
  defaultPath,
  flagged,
  identity,
  maxNative,
  measured,
  nativeCode,
  outputs,
  paths,
  rankPrograms,
  validPath,
  type Verified,
} from '../../composer/compiler.ts'
import { asKey, validScore } from '../../composer/score.ts'
import { buildPrograms, type RollState } from '../../composer/session.ts'
import type { Limits } from '../../composer/targets.ts'
import { qasm } from '../../composer/text.ts'
import { Code, Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import { Trace } from './Trace.tsx'
import { Form } from '../research/shared.tsx'
type Props = { r: RollState; s: StudioState; close: () => void }
const pathName = (v: number[]) => v.map((q) => 'Q' + q).join(' → ')
function Layout({ v, path }: { v: Verified; path: number[] }) {
  const m = outputs(v, path)
  return (
    <div className="routing-info">
      <div className="s-between wrap">
        <h3>编译后位序</h3>
        <small>初始物理位 → 最终物理位</small>
      </div>
      <div className="routing-rows">
        {path.map((q, i) => (
          <div key={q}>
            <b>Q{i}</b>
            <span>
              Q{q} <ArrowRight size={13} /> <strong>{'Q' + m[i]}</strong>
            </span>
          </div>
        ))}
      </div>
      <small>
        平台按 {pathName(measured(path))} 测量，回读按末布局还原为逻辑顺序，最右位为 Q0。
        {v.layout.some((q, i) => q !== i)
          ? '这条线路的末布局发生了交换，直接读取平台位串可能会解读错误。'
          : ''}
      </small>
    </div>
  )
}
export function Compile({ s, r, close, cloud = false }: Props & { cloud?: boolean }) {
  const v = r.data.score
  const [priority, setPriority] = useState(r.limits.priority)
  const [list, result] = useState<Verified[] | undefined>(r.candidates)
  const [index, choose] = useState(0)
  const [attempt, retry] = useState(0)
  const [msg, note] = useState('')
  const [where, device] = useState<Platform>(cloud ? 'tianyan_sw' : 'local')
  const [shots, amount] = useState(r.data.shots)
  const [noise] = useState<Noise>([4, 12])
  const [more, expand] = useState(false)
  const [diagram, display] = useState(!cloud)
  const [running, send] = useState(false)
  const hardware = where === 'tianyan176',
    remote = where !== 'local',
    noisy = where === 'tianyan_swn'
  const options = useMemo(() => paths(v.n), [v.n])
  const [selected, map] = useState<number[]>(() => (v.n === 2 && s.mapped ? s.mapped : defaultPath(v.n)))
  const path = hardware ? selected : identity(v.n)
  const ranked = list ? rankPrograms(list, priority) : []
  const chosen = ranked[index]
  const catalog = useResources(s.caps.cloud && remote)
  const conversion = chosen ? convertCircuit(where, nativeCode(chosen, path)) : null
  const disabledReason = resourceBlocked(catalog, where)
    ? '当前资源未运行或不属于免费额度。请选择其他后端。'
    : conversion && !conversion.ok
      ? conversion.reason
      : ''
  const browserFirst = s.caps.public && attempt === 0
  const ok =
    chosen &&
    !disabledReason &&
    chosen.size <= maxNative &&
    validPath(path, v.n, hardware) &&
    s.caps.cloud &&
    !r.blocked &&
    !s.w.pending &&
    !r.data.pending &&
    (hardware ? s.caps.hardware && s.caps.remaining >= shots : s.caps.simLeft > 0)
  const code = conversion?.ok ? conversion.text : ''
  const bench = chosen ? backToBench(chosen) : null
  useEffect(() => {
    const ctrl = new AbortController()
    if (!list && validScore(v))
      buildPrograms(v, priority, ctrl.signal, attempt === 0 ? s.browserCompiler : !s.caps.compiler)
        .then((data) => {
          if (ctrl.signal.aborted) return
          if (!data.length) throw Error()
          result(data)
          r.programs({ key: asKey(v), list: data })
        })
        .catch(() => {
          if (!ctrl.signal.aborted) note('当前谱面无法完成编译。请先使用助教检查。')
        })
    return () => ctrl.abort()
  }, [v, attempt])
  async function submit() {
    if (!chosen || !ok || running) return
    send(true)
    await r.launch({
      id: id(),
      score: v,
      program: bare(chosen),
      backend: where,
      path,
      noise: noisy ? noise : [0, 0],
      shots,
    })
    send(false)
    close()
  }
  return (
    <Dialog wide title="编译与运行" onClose={close}>
      <div className="s-stack compile-view">
        {!validScore(v) ? (
          <>
            <Help alert>还有联动门未连接。点击调优可以补上另一条轨道，你也可以回去自己选择。</Help>
            <button
              className="s-primary"
              onClick={() => {
                close()
                void r.ask('补全联动门并试跑。', 'tune')
              }}
            >
              一键调优并试跑
            </button>
          </>
        ) : (
          <>
            <ResourceChoice
              value={where}
              set={device}
              local
              catalog={catalog}
              enabled={s.caps.cloud}
              left={s.caps.simLeft}
            />
            {remote && (
              <div className="s-between wrap">
                <b>{platforms[where]}</b>
                <label className="s-select-line">
                  采样次数
                  <select value={shots} onChange={(e) => amount(+e.target.value)}>
                    {shotsList.map((x) => (
                      <option key={x} value={x}>
                        {x} 次
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {hardware && (
              <div className="s-stack compact">
                <label className="s-field">
                  物理路径 · 按逻辑轨 Q0 起映射
                  <select
                    value={selected.join('-')}
                    onChange={(e) => map(e.target.value.split('-').map(Number))}
                  >
                    {options.map((p) => (
                      <option value={p.join('-')} key={p.join('-')}>
                        {pathName(p)}
                        {flagged(p) ? ' · 有异常记录' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <small>
                  从天衍 176 拓扑快照中枚举 {options.length}{' '}
                  条链。每条链只列一个方向，按单门误差与读零误差之和排序。三轨默认采用有实测记录的 Q13 /
                  Q20 / Q26，其他宽度优先从 Q20 出发。提交时复核实际使用的耦合边。
                </small>
                {flagged(path) && (
                  <Help alert>
                    此路径涉及 Q32 或包含此前未通过筛查、运行失败的边。可以选择其他路径做对照。
                  </Help>
                )}
              </div>
            )}
            {noisy && (
              <Help>
                各轨独立的读出翻转参数 P(1|0) / P(0|1)，{noiseText(noise, v.n)}
                。计算含噪预期时会同时考虑实际末布局。
              </Help>
            )}
            {!chosen ? (
              msg ? (
                <Help alert>{msg}</Help>
              ) : (
                <div role="status" className="s-inline">
                  <LoaderCircle className="spinning" size={17} />
                  生成候选并逐列检查等价性…
                </div>
              )
            ) : (
              <>
                {s.caps.compiler && ranked.length === 1 && chosen.engine === 'direct' && (
                  <div className="s-between wrap">
                    <small role="status">
                      {browserFirst
                        ? '浏览器已完成基础分解。需要更多候选时可启动服务器编译器。'
                        : '本次仅有基础分解通过复核。可继续使用，或稍后重新比较。'}
                    </small>
                    <button
                      className="s-link"
                      disabled={running}
                      onClick={() => {
                        choose(0)
                        result(undefined)
                        note('')
                        retry((x) => x + 1)
                      }}
                    >
                      {browserFirst ? '比较服务器编译器' : '重新比较编译器'}
                    </button>
                  </div>
                )}
                <div className="s-between wrap">
                  <h3>比较原生门开销</h3>
                  <Segments<Limits['priority']>
                    label="优先优化指标"
                    choices={[
                      ['cz', '少用 CZ'],
                      ['depth', '减小深度'],
                      ['gates', '减少门数'],
                    ]}
                    value={priority}
                    set={(p) => {
                      setPriority(p)
                      choose(0)
                    }}
                  />
                </div>
                <div className="programs">
                  <div>
                    <span>编译器</span>
                    <span>CZ</span>
                    <span>深度</span>
                    <span>门数</span>
                    <i />
                  </div>
                  {ranked.map((p, i) => (
                    <button key={p.engine} aria-pressed={index === i} onClick={() => choose(i)}>
                      <b>{compilerName[p.engine]}</b>
                      <span>{p.cz}</span>
                      <span>{p.depth}</span>
                      <span>{p.size}</span>
                      <i>{index === i && <Check size={14} />}</i>
                    </button>
                  ))}
                </div>
                <div className="s-between wrap">
                  <div className="s-inline wrap">
                    <Tag kind="teal">{1 << v.n} 个输入列已核对</Tag>
                    <small>最大偏差 {chosen.error.toExponential(2)}</small>
                  </div>
                  <button className="s-link" aria-expanded={diagram} onClick={() => display(!diagram)}>
                    <Workflow size={15} />
                    {diagram ? '收起线路图' : '查看编译回放'}
                  </button>
                </div>
                {diagram && <Trace s={v} v={chosen} path={path} />}

                {(!browserFirst || !s.caps.compiler) && ranked.length < 4 && (
                  <small>
                    已列出 {ranked.length} 个可验证候选。离线、缺少可选 SDK
                    或某个方案未通过检查时，可用候选会减少。
                  </small>
                )}
                <Layout v={chosen} path={path} />
                <button
                  className="s-link"
                  disabled={!code}
                  aria-expanded={more && !!code}
                  onClick={() => expand(!more)}
                >
                  <Workflow size={15} />
                  {more ? '收起' : '展开'} QCIS 和导出选项
                </button>
                {more && code && (
                  <>
                    <Code text={code} file="qits-score.qcis" />
                    <div className="s-inline wrap">
                      <button
                        className="s-button"
                        onClick={() => download('qits-circuit.qasm', qasm(v) + '\n')}
                      >
                        <Download size={15} />
                        逻辑 QASM
                      </button>
                      <button
                        className="s-button"
                        onClick={() =>
                          download(
                            'qits-compiled.json',
                            JSON.stringify(
                              {
                                format: 'qits.compiled.1',
                                score: v,
                                chosen,
                                path,
                                readout: outputs(chosen, path),
                                qcis: code,
                              },
                              null,
                              2,
                            ),
                            'application/json',
                          )
                        }
                      >
                        <Download size={15} />
                        含映射 JSON
                      </button>
                      {hardware && chosen.size <= maxNative && (
                        <button
                          className="s-button"
                          onClick={() =>
                            download(
                              'qits-submission.json',
                              JSON.stringify(
                                receipt({
                                  id: id(),
                                  score: v,
                                  program: bare(chosen),
                                  backend: 'tianyan176',
                                  path,
                                  noise: [0, 0],
                                  shots,
                                }),
                                null,
                                2,
                              ),
                              'application/json',
                            )
                          }
                        >
                          <Download size={15} />
                          补录底稿
                        </button>
                      )}
                    </div>
                  </>
                )}
                {!remote ? (
                  <div className="s-between wrap">
                    <button
                      className="s-button"
                      onClick={() => {
                        r.local(v, chosen)
                        close()
                      }}
                    >
                      本地试跑
                    </button>
                    {bench && (
                      <button
                        className="s-button"
                        onClick={() => {
                          s.load(design(bench as Gate[]))
                          close()
                        }}
                      >
                        载入双比特工坊 <ArrowRight size={14} />
                      </button>
                    )}
                    <button className="s-primary" onClick={() => device('tianyan_sw')}>
                      <Cloud size={15} />
                      选择天衍后端
                    </button>
                  </div>
                ) : (
                  <>
                    {chosen.size > maxNative ? (
                      <Help alert>
                        原生门数超过服务设置的 {maxNative} 门上限。请简化谱面或选择另一候选。
                      </Help>
                    ) : !ok ? (
                      <Help alert>
                        {disabledReason
                          ? disabledReason
                          : !s.caps.cloud
                            ? '此服务未接入天衍，仍可导出线路或本地试跑。'
                            : r.blocked
                              ? '浏览器存档不可写，未提交。'
                              : r.data.pending || s.w.pending
                                ? '已有一项任务在运行，请等待回读。'
                                : hardware && !s.caps.hardware
                                  ? '此服务没有开启物理机。'
                                  : '当日剩余额度不足，可选择更小的采样数。'}
                      </Help>
                    ) : (
                      <Help alert={hardware}>
                        {hardware
                          ? '提交会消耗服务端账户的真机机时。今日还可申请 ' +
                            s.caps.remaining.toLocaleString() +
                            ' 次采样，与账户余额分开统计。'
                          : '准备提交一条云仿真线路。'}{' '}
                        {where === 'tianyan_s' && '已将原生门等价转换到 H、S 和 CZ。'}
                        关闭页面后可用同一浏览器回来查看结果。
                        {s.caps.public && '使用站点共享额度，回执绑定当前浏览器会话。'}
                        服务会核验线路，只向天衍发送编译后的指令和运行参数。关闭读出矫正，不重投失败任务。
                      </Help>
                    )}
                    <div className="s-between wrap">
                      <button className="s-button" onClick={close}>
                        返回编辑
                      </button>
                      <button className="s-primary" disabled={!ok || running} onClick={submit}>
                        <Cloud size={15} />
                        {running ? '正在提交' : hardware ? '提交 176 真机' : '提交云仿真'} · {shots} 次
                      </button>
                    </div>
                  </>
                )}
                <Form title="编译后的线路如何验证？">
                  <p>
                    按一条相邻链编译，统计包含换基与空闲轨补门，未计入末尾测量。优先显示符合服务提交上限的方案。深度按门的先后依赖计算，不代表硬件脉冲时长。
                  </p>
                  <p>
                    在输出端先把逻辑位序还原，用同一个全局相位对齐全部输入列。最大偏差为所有复振幅之差的最大模，须不超过
                    3 × 10⁻⁸。
                  </p>
                  <p>
                    每条候选都需通过原生门白名单、相邻位、输出排列和全矩阵复算。输出端的交换可被吸收到末布局，不一定会出现三次受控翻转。为保证每轨都能读出，空闲物理位补入相反的两次旋转。
                  </p>
                  <p>
                    本地采样直接使用逻辑线路的理想演化，云端收到的是经核对的
                    QCIS。全矩阵通过只表示理想变换符合预期。网络、硬件状态或执行错误仍会影响实际回读。
                  </p>
                </Form>
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
