import { lazy, Suspense, useState } from 'react'
import { Clipboard, Check, ChevronDown } from 'lucide-react'
import {
  prepA,
  prepB,
  backends,
  sources,
  labels,
  matchRate,
  percent,
  type Run,
  type Candidate,
} from '../domain/physics.ts'
import { Chip, CountTable, Dialog, Tip } from './Common.tsx'
const Formula = lazy(() => import('./Formula.tsx'))
export function MathText({ tex }: { tex: string }) {
  return (
    <Suspense fallback={<span>公式加载中…</span>}>
      <Formula tex={tex} />
    </Suspense>
  )
}
const gateLabels: Record<string, string> = {
  Y2P: '绕 Y 轴旋转 +π/2',
  Y2M: '绕 Y 轴旋转 −π/2',
  CX: '控制位为 1 时翻转目标位',
  CZ: '给 11 分量乘以 −1',
  M: '沿 Z 方向读取这个比特',
  H: 'Hadamard 门，在 Z 与 X 的基矢之间变换',
  X: '翻转 0 与 1',
}
export function Circuit({ run }: { run: Run }) {
  const [index, setIndex] = useState(0)
  const ops = run.qcis.split('\n').map((line) => line.split(' '))
  const bits = ops.slice(-2).map((row) => row[1])
  return (
    <div className="circuit">
      <div className="gate-strip">
        <div className="wires">
          {bits.map((b) => (
            <span key={b}>{b}</span>
          ))}
        </div>
        {ops.map(([gate, ...targets], i) => (
          <button
            type="button"
            key={i}
            onClick={() => setIndex(i)}
            aria-pressed={index === i}
            aria-label={'第 ' + (i + 1) + ' 步 ' + ops[i].join(' ')}
            className={targets.length > 1 ? 'coupled' : ''}
          >
            {bits.map((bit) => (
              <span key={bit} className="wire">
                {!targets.includes(bit) ? null : targets.length > 1 &&
                  (bit === targets[0] || gate === 'CZ') ? (
                  <i className="control-dot" />
                ) : (
                  <b className={gate === 'M' ? 'read' : ''}>{gate === 'CX' ? '⊕' : gate}</b>
                )}
              </span>
            ))}
          </button>
        ))}
      </div>
      <div className="gate-tip" aria-live="polite">
        <code>{ops[index].join(' ')}</code>
        <span>{gateLabels[ops[index][0]]}</span>
      </div>
    </div>
  )
}
export function RunDetail({ run }: { run: Run }) {
  const [copy, set] = useState('')
  async function copyQCIS() {
    try {
      await navigator.clipboard.writeText(run.qcis)
      set('已复制')
    } catch {
      set('请手动选取下方文本')
    }
  }
  return (
    <div className="run-info">
      <div className="subline">
        <Chip kind={run.kind}>{sources[run.kind]}</Chip>
        <code>{run.backend}</code>
      </div>
      <h3>
        {backends[run.backend]} · {run.program === 'flip' ? '翻转控制' : '关联线路'}
      </h3>
      <CountTable
        series={[{ name: run.program === 'flip' ? '控制' : '关联', counts: run.counts }]}
        showRate
      />
      <dl className="record-meta">
        <dt>开始与完成</dt>
        <dd>
          {run.start.slice(0, 10)}　{run.start.slice(11, 19)} – {run.end.slice(11, 19)}（UTC+8）
        </dd>
        <dt>测量</dt>
        <dd>ZZ · {run.shots} 次 · 读出矫正关闭</dd>
        <dt>人工噪声</dt>
        <dd>{run.noise ? '仅 Q0 双向 2% 读出翻转' : '未添加'}</dd>
        {run.kind === 'hardware' && (
          <>
            <dt>物理位</dt>
            <dd>Q1、Q7 · 暂按左 Q7、右 Q1，校准快照缺失</dd>
          </>
        )}
      </dl>
      <h3>线路回放</h3>
      <p className="small">选择任意一列查看对应操作。门按照记录顺序从左向右执行。</p>
      <Circuit key={run.id} run={run} />
      <div className="row">
        <h3>QCIS 指令</h3>
        <button className="text-link" onClick={copyQCIS}>
          {copy === '已复制' ? <Check size={16} /> : <Clipboard size={16} />}
          {copy || '复制'}
        </button>
      </div>
      <pre>{run.qcis}</pre>
      <p className="small">来自归档计数。缺省结果补零，保留原读数顺序。此页不会向云端提交任务。</p>
    </div>
  )
}
export function PrepCards({ result = false }: { result?: boolean }) {
  const [open, setOpen] = useState<Run>()
  return (
    <div className="preps">
      {(
        [
          ['A', prepA],
          ['B', prepB],
          ['C', null],
        ] as [Candidate, Run | null][]
      ).map(([k, r], i) => (
        <div className="prep" key={k}>
          <div className="prep-title">
            <i className={'letter c' + i}>{k}</i>
            <strong>{['负相位 Bell 态', '正相位 Bell 态', '经典混合'][i]}</strong>
            {r && (
              <button className="text-link" onClick={() => setOpen(r)}>
                看线路
                <ChevronDown size={15} />
              </button>
            )}
          </div>
          {r ? (
            <>
              <MathText
                tex={
                  i === 0
                    ? '\\Phi^-=(|00\\rangle-|11\\rangle)/\\sqrt{2}'
                    : '\\Phi^+=(|00\\rangle+|11\\rangle)/\\sqrt{2}'
                }
              />
              <p>
                {i === 0
                  ? '两位先做 Y2P，再做 CZ，最后对第二位做 Y2M。'
                  : '先对第一位做 H，再用它控制第二位翻转。'}
              </p>
            </>
          ) : (
            <p>每次抛一枚公平硬币。正面准备 00，反面准备 11，忽略硬币的结果。</p>
          )}
          {result && (
            <div className="small">
              {r ? 'Z 基归档同值率 ' + percent(matchRate(r.counts)) : '仅作理论对照，无采样记录'}
            </div>
          )}
        </div>
      ))}
      {open && (
        <Dialog title="制备线路" onClose={() => setOpen(undefined)}>
          <RunDetail run={open} />
        </Dialog>
      )}
    </div>
  )
}
export function PhaseMath() {
  return (
    <div className="prose">
      <h3>负号去了哪里？</h3>
      <p>从全零开始。A 的两次 Y2P 给出 |++⟩。CZ 使 |11⟩ 分量变号，按第一位分组得到</p>
      <MathText tex="(|0\rangle|+\rangle+|1\rangle|-\rangle)/\sqrt{2}" />
      <p>
        第二位上的 Y2M 把 |+⟩ 送到 |0⟩，把 |−⟩ 送到 −|1⟩。所以 A 的两个分量异号。B 的 H 和 CX
        给出同号分量。
      </p>
      <h3>两位都换基</h3>
      <p>
        先重新制备，再对两位都做 H 并沿 Z 读取。这相当于测 X。H 使 0、1
        分别变成正、负叠加，振幅会相加或相消。
      </p>
      <MathText tex="(H\otimes H)|\Phi^-\rangle=(|01\rangle+|10\rangle)/\sqrt{2}" />
      <MathText tex="(H\otimes H)|\Phi^+\rangle=(|00\rangle+|11\rangle)/\sqrt{2}" />
      <p>C 是两种制备的概率平均。任一分支换基后四种读数都等可能，所以 C 的同值率是一半。</p>
      <h3>滑杆在算什么？</h3>
      <p>
        两位都测 XZ 平面内同一条轴。令 θ 为它和 Z 的夹角。M 是单比特测量算符，E 是联合读数取 ±1
        时的乘积均值。
      </p>
      <MathText tex="M=Z\cos\theta+X\sin\theta" />
      <MathText tex="E=\langle M\otimes M\rangle=\cos^2\theta+s\sin^2\theta" />
      <MathText tex="P_{\rm same}=(1+E)/2" />
      <p>
        对 A、B、C，系数 s 依次是 −1、1、0。两位的单独读数各自均匀，因此 {labels[0]} 与 {labels[3]}{' '}
        平分同值概率，{labels[1]} 与 {labels[2]} 平分剩余概率。
      </p>
      <Tip>限制在这三个已知候选，X 基的理论分布可以区分它们。两种测量基不足以完整重建任意未知态。</Tip>
    </div>
  )
}
