import { ArrowLeftRight, ArrowRight } from 'lucide-react'
import firstLesson from '../../content/runs.json'
import { corr, labels, pct, wilson, type Cells } from '../../lab/engine.ts'
import { condition, fullLine, getBatch, sim, witness } from '../../lab/evidence.ts'
import { Help, Num, Segments, Tag } from '../parts.tsx'
import { archiveRow, Form, Numbers, PickRow, Sample, useChoice, useIndex, type View } from './shared.tsx'

const first = firstLesson.find((r) => r.backend === 'tianyan176' && r.program === 'pair')!
const pair = archiveRow('1-7', 'pair', 'bell.180.ZZ')
const keep = archiveRow('1-7', 'probe', 'bell.180.ZX')
const skip = archiveRow('1-7', 'probe', 'omit.ZX')

function Exchange({ ctx }: { ctx: View }) {
  const [view, flip] = useIndex('reverse', 2)
  const reverse = view === 1
  const c = pair.row.counts
  const w = reverse ? [0, 2, 1, 3] : [0, 1, 2, 3]
  return (
    <div className="r-columns">
      <div className="r-pane">
        <p>
          首课里，同值只有 {first.counts[0] + first.counts[3]} / {first.shots}。用相同位对重测
          Φ⁻，先检查读数的左右顺序会影响哪些判断。
        </p>
        <div className="swap-order">
          <div className="s-between wrap">
            <b>
              左 {reverse ? 'Q1' : 'Q7'}　右 {reverse ? 'Q7' : 'Q1'}
            </b>
            <button className="s-button" aria-pressed={reverse} onClick={() => flip(reverse ? 0 : 1)}>
              <ArrowLeftRight size={15} />
              交换位序
            </button>
          </div>
          <div className="swap-cells">
            {w.map((j, i) => (
              <div key={i} className={i === j ? '' : 'movable'}>
                <span>{labels[i]}</span>
                <strong>{c[j]}</strong>
                <small>原 {labels[j]}</small>
              </div>
            ))}
          </div>
          <Numbers
            items={[
              ['左位读 1', pct((c[w[2]] + c[3]) / 512, 2)],
              ['右位读 1', pct((c[w[1]] + c[3]) / 512, 2)],
              ['同值率', pct((c[0] + c[3]) / 512, 2), 'teal'],
            ]}
          />
        </div>
        <Help>01 与 10 互换，00 和 11 保持原位。显示顺序会改变你对单侧的判断，无法解释同值率偏低。</Help>
      </div>
      <Sample ctx={ctx} x={pair} focus={[0, 3]} title="原始位序">
        <div>
          <div className="r-reading">
            <strong>
              {c[0] + c[3]} / {pair.batch.shots}
            </strong>
          </div>
          <small>同值次数 · 理想同值率 100%</small>
        </div>
        <p>Q1 / Q7 在计算基和换基控制中都通过了筛查。加入双位门后，仍需要另做检验。</p>
        <a className="r-cell-link" href="#research/readout?edge=1-7">
          复核控制实验 <ArrowRight size={14} />
        </a>
      </Sample>
    </div>
  )
}
const probeSets = [
  ['保留 CZ', keep],
  ['省略 CZ', skip],
] as const
function Probe({ ctx }: { ctx: View }) {
  const [selected, select] = useIndex('probe', 2)
  const [which, choose] = useChoice('wire', 'right', ['right', 'left'] as const)
  const j = which === 'right' ? 2 : 1
  const zero = (c: Cells) => c[0] + c[j]
  const x = probeSets[selected][1],
    n = x.batch.shots
  const count = zero(x.row.counts),
    ref = wilson(count, n)
  const diff = (zero(keep.row.counts) - zero(skip.row.counts)) / n
  return (
    <div className="r-columns">
      <div className="r-pane">
        <p>
          保持制备和测量方向，只移除 CZ 门。左位 Q7 测 Z，右位 Q1 测 X。选择一位，检查它读到 0 的频率。
        </p>
        <Segments
          label="排查观测量"
          value={which}
          set={choose}
          choices={[
            ['right', '右位 Q1 · X'],
            ['left', '左位 Q7 · Z'],
          ]}
        />
        <div className="probe-bars">
          {probeSets.map(([title, { row }], i) => {
            const k = zero(row.counts),
              [a, b] = wilson(k, n)
            return (
              <button key={title} onClick={() => select(i)} aria-pressed={i === selected}>
                <span className="s-between">
                  <b>{title}</b>
                  <span>
                    {k} / {n}　<b>{pct(k / n, 2)}</b>
                  </span>
                </span>
                <span className="probe-track">
                  <i style={{ width: pct(k / n, 4) }} />
                  <em style={{ left: pct(a, 4), width: pct(b - a, 4) }} />
                </span>
              </button>
            )
          })}
          <div className="s-between">
            <small>0%</small>
            <small>50%</small>
            <small>100%</small>
          </div>
        </div>
        <Numbers
          items={[
            [
              '频率差',
              <>
                <Num v={diff * 100} d={2} /> 个百分点
              </>,
              'teal',
            ],
            ['理想保留', '50%'],
            ['理想省略', '100%'],
          ]}
        />
        <Help>
          {j === 2
            ? '如果理想制备后仅重置左位，右位依旧是等权混合，在 X 基读零的概率为 50%。实测保留 CZ 时更低。'
            : '若只把左位重置，左位应总是读到 0。实测保留 CZ 时仍有多次读到 1。'}
        </Help>
      </div>
      <Sample x={x} focus={[0, j]} ctx={ctx} title={probeSets[selected][0]}>
        <div>
          <div className="r-reading">
            <strong>{pct(count / n, 2)}</strong>
            <span>{j === 2 ? 'Q1' : 'Q7'} 读到 0</span>
          </div>
          <small>
            95% 区间　{pct(ref[0])} 至 {pct(ref[1])}
          </small>
        </div>
        <p>
          将 {labels[0]} 和 {labels[j]} 相加。横线标出逐项 Wilson 区间。频率差按保留减省略计算。
        </p>
      </Sample>
    </div>
  )
}

function Complement({ ctx }: { ctx: View }) {
  const [id, pick] = useChoice('set', '1-7', ['1-7', fullLine, sim])
  const [sign, phase] = useChoice('phase', 'minus', ['minus', 'plus'] as const)
  const [index, set] = useIndex('row', 4, 1)
  const b = getBatch(id, 'pair'),
    mix = getBatch(id, 'mix'),
    positive = sign === 'plus'
  const { score, x, z, lower } = witness(b, positive)
  const e = (corr(mix.entries[0].counts) + corr(mix.entries[1].counts)) / 2
  const rows = [z, x, ...mix.entries]
  const d = condition(index < 2 ? b : mix, rows[index])
  const names = ['ZZ 关联', 'XX 关联', '制备 00 测 XX', '制备 11 测 XX']
  return (
    <div className="r-columns">
      <div className="r-pane">
        <div className="s-between wrap">
          <Segments
            label="关联数据"
            value={id}
            choices={[
              ['1-7', 'Q1 / 7'],
              [fullLine, 'Q20 / 26'],
              [sim, '全振幅'],
            ]}
            set={pick}
          />
          <Segments
            label="制备目标"
            value={sign}
            set={phase}
            choices={[
              ['minus', 'Φ⁻'],
              ['plus', 'Φ⁺'],
            ]}
          />
        </div>
        <p>ZZ 对两种相位给出相同的理想预言。改测 XX 再看符号，并与分别制备 00 和 11 的等权对照相比。</p>
        <div className="table-zone">
          <table className="s-table">
            <thead>
              <tr>
                <th>目标</th>
                <th>基</th>
                <th>理想 E</th>
                <th>实测 E</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key} className={index === i ? 'r-selected' : ''}>
                  <th>
                    <button className="r-cell-link" aria-pressed={i === index} onClick={() => set(i)}>
                      {i < 2 ? (positive ? 'Φ⁺' : 'Φ⁻') : i === 2 ? '00' : '11'}
                    </button>
                  </th>
                  <td>{i === 0 ? 'ZZ' : 'XX'}</td>
                  <td>{i >= 2 ? '0' : i === 0 || positive ? '+1' : '−1'}</td>
                  <td>
                    <Num v={corr(r.counts)} d={4} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Numbers
          items={[
            [positive ? 'Ezz + Exx' : 'Ezz − Exx', <Num v={score} d={4} />],
            ['单侧下限', <Num v={lower} d={4} />, lower > 1 ? 'teal' : 'amber'],
            ['等权对照 Exx', <Num v={e} d={4} />],
          ]}
        />
        <Help alert={lower <= 1}>
          {lower > 1
            ? '下限超过 1。全振幅仿真给出了预期的关联结构，可以作为程序对照。'
            : '下限未超过 1。这组结果没有通过此见证条件，仍不能据此判断状态可分。'}
        </Help>
      </div>
      <Sample ctx={ctx} x={d} focus={[0, 3]} title={names[index]}>
        <div className="r-reading">
          <strong>
            <Num v={corr(d.row.counts)} d={4} />
          </strong>
          <span>关联 E</span>
        </div>
        <p>00 和 11 加总后除以采样数，乘 2 再减 1。等权对照取两条控制线路的关联均值。</p>
      </Sample>
    </div>
  )
}
export function Fault({ ctx }: { ctx: View }) {
  const [step, choose] = useChoice('test', 'cz', ['order', 'cz', 'basis'] as const)
  const more = getBatch('1-7', 'probe')
  return (
    <>
      <section className="s-card r-card">
        <div className="surface-title">
          <Segments
            value={step}
            set={choose}
            label="排查步骤"
            choices={[
              ['order', '交换位序'],
              ['cz', '去掉 CZ'],
              ['basis', '改测 XX'],
            ]}
          />
          <Tag kind="gray">一次只改一个条件</Tag>
        </div>
        {step === 'order' ? (
          <Exchange ctx={ctx} />
        ) : step === 'cz' ? (
          <Probe ctx={ctx} />
        ) : (
          <Complement ctx={ctx} />
        )}
        <Form title="为什么只用 ZZ 容易误判？">
          <p>
            如果省略 CZ，理想末态是左位 0、右位正叠加。如果先理想制备 Φ⁻，再把左位重置为
            0，右位处于等权混合。两种解释在 ZZ 都给出 00 与 01 各半，测 ZX 才能看出右位的差别。
          </p>
          <div className="s-inline wrap">
            {more.entries.map((row) => (
              <PickRow key={row.key} ctx={ctx} b={more} row={row} />
            ))}
          </div>
          <p>
            实际两组记录相差很大。仅凭这些数据，无法把异常归因于一扇门或一次重置。可继续交错重复两条线路，记录时间，并在两侧分别做已知输入和换基控制。
          </p>
        </Form>
        <Form title="见证条件怎样推导？" info="可分上界与采样假设">
          <p>
            在受信任的局域测量和相同制备下，单个乘积态的 Ezz ± Exx
            是两组布洛赫向量分量的内积。两者长度都不超过 1，混合后的上界仍为 1。选择目标后要事先固定符号。
          </p>
          <p>
            对两组 ±1 读数分别取单侧 Hoeffding 下界，各分配 2.5% 的出错概率。两组各有 N
            次独立同分布的采样，合计减去 2√(2 ln 40 / N)。这是单个预设检验的 95%
            保守下限，事后选择位对或符号时不提供联合保证。
          </p>
          <p>
            对照均值来自两条单独运行的线路，并未重新采样混合态。设备误差、系统漂移和测量轴偏差也可能破坏前提。
          </p>
        </Form>
      </section>
      <section className="s-card r-card">
        <div className="surface-title">
          <h2>换一组数据挑战你的解释</h2>
          <Tag kind="teal">有限预算</Tag>
        </div>
        <div className="s-between wrap">
          <p>在候选故障已知的本地黑箱里，选择最有信息量的测量。</p>
          <a className="r-cell-link" href="#quest/blind">
            进入黑箱挑战 <ArrowRight size={15} />
          </a>
        </div>
      </section>
    </>
  )
}
