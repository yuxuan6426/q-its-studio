import { useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Music2,
  ScanSearch,
} from 'lucide-react'
import { pct } from '../../lab/engine.ts'
import {
  candidates,
  prediction,
  prepareRy,
  ry,
  ryCsv,
  ryRecord,
  ryReport,
  type RyAxis,
  type RyPoint,
} from '../../lab/ryStudy.ts'
import { valueAt } from '../../composer/sweep.ts'
import { Code, Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import { Form, useChoice, useIndex, usePlotWidth, type View } from './shared.tsx'
import '../../assets/rotation.css'

const source = (t: RyPoint) => (t.backend === 'tianyan176' ? '天衍 176' : '全振幅')
const clock = (text: string) => text.slice(0, 19).replace('T', ' ') + ' UTC'
const save = (name: string, data: unknown) =>
  download('qits-' + name + '.json', JSON.stringify(data, null, 2), 'application/json')
const interval = (t: RyPoint) => t.interval.map((v) => pct(v, 2)).join(' – ')
const points = (p: number) => (p * 100).toFixed(2)
const display = (g: number) => g + '°'
type Inspect = (t: RyPoint) => void
function Circuit({ t, ctx, close }: { t: RyPoint; ctx: View; close: () => void }) {
  const filename =
    'ry-' +
    (t.validation ? 'verify' : 'scan') +
    '-' +
    t.backend +
    '-Q' +
    t.wire +
    '-' +
    t.deg +
    '-' +
    t.axis
  const move = () => {
    close()
    ctx.roll.loadFree(t.score)
    if (!ctx.roll.mission) ctx.s.notify('已载入单轨 RY。打开「调参实验」可在这条线路上继续，原稿可撤销。')
  }
  return (
    <Dialog title={'RY(' + display(t.deg) + ') · ' + t.axis + ' 读出'} onClose={close}>
      <div className="s-stack">
        <div className="s-inline wrap">
          <Tag>
            {source(t)} · Q{t.wire}
          </Tag>
          <Tag kind="teal">
            {t.validation ? '独立复测' : '整圈扫描'} · 批内第 {t.sequence} 条
          </Tag>
        </div>
        <div className="raw-bins">
          {t.counts.map((c, i) => (
            <span key={i}>
              <b>{i}</b>
              {c}
            </span>
          ))}
        </div>
        <p>
          共 {t.shots} 次，读到 1 的比例为 {pct(t.value, 2)}，单点 95% Wilson 区间为 {interval(t)}
          。理想概率 {pct(t.ideal, 3)}。
        </p>
        <small>
          逻辑 Q0 映射到 Q{t.wire}。关闭读出校正。
          <br />
          提交于 {clock(t.submitted)}
          <br />
          回读于 {clock(t.received)}
        </small>
        <Code text={t.qcis} file={filename + '.qcis'} />
        <small>用记录文件可在实验簿做 A / B 比较。载入编排台只带入线路和读出设置。</small>
        {ctx.roll.mission && <Help>本关会暂停并保留进度，原稿可以撤销恢复。</Help>}
        <div className="s-between wrap">
          <button className="s-button" onClick={() => save('reading-' + filename, ryRecord(t))}>
            <Download size={15} />
            下载记录 JSON
          </button>
          <button className="s-primary" onClick={move}>
            <Music2 size={16} />
            载入编排台
          </button>
        </div>
      </div>
    </Dialog>
  )
}

function Scan({
  axis,
  active,
  select,
  fit,
}: {
  axis: RyAxis
  active: number
  select: (i: number) => void
  fit: boolean
}) {
  const { ref, width } = usePlotWidth(600)
  const isZ = axis === 'Z'
  const device = isZ ? ry.deviceZ : ry.deviceX,
    sim = isZ ? ry.simZ : ry.simX
  const w = Math.max(220, width),
    h = w < 400 ? 218 : 248
  const left = 42,
    right = w - 18,
    top = 17,
    base = h - 31
  const x = (deg: number) => left + (deg / 360) * (right - left)
  const y = (p: number) => base - (base - top) * p
  const path = (fn: (d: number) => number) =>
    Array.from({ length: 181 }, (_, i) => (i ? 'L' : 'M') + x(i * 2) + ' ' + y(fn(i * 2))).join('')
  const dt = device.rows[active],
    st = sim.rows[active]
  const summary =
    axis +
    ' 方向，' +
    dt.deg +
    '° 时读到 1 的理想概率为 ' +
    pct(dt.ideal, 2) +
    '，全振幅 ' +
    pct(st.value, 2) +
    '，真机 ' +
    pct(dt.value, 2)
  return (
    <div ref={ref} className="ry-plot">
      <svg
        viewBox={'0 0 ' + w + ' ' + h}
        role="img"
        aria-label={summary + '。使用下面的角度滑杆逐点查看。'}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const d = (((e.clientX - box.left) / box.width) * w - left) / (right - left)
          select(Math.round(Math.min(1, Math.max(0, d)) * 12) % 12)
        }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <path
              d={'M' + left + ' ' + y(t) + 'H' + right}
              stroke={t === 0.75 && isZ ? '#b38165' : '#e1e6f0'}
              strokeDasharray={t === 0.75 && isZ ? '4 4' : undefined}
            />
            <text x={left - 8} y={y(t) + 4} textAnchor="end">
              {pct(t, 0)}
            </text>
          </g>
        ))}
        {(w < 465 ? [0, 90, 180, 270, 360] : [0, 60, 120, 180, 240, 300, 360]).map((t) => (
          <g key={t}>
            <path d={'M' + x(t) + ' ' + top + 'V' + base} stroke="#e2e7f4" strokeDasharray="3 5" />
            <text x={x(t)} y={base + 21} textAnchor="middle">
              {t}°
            </text>
          </g>
        ))}
        <rect
          x={x(dt.deg) - 8}
          y={top - 5}
          width="16"
          height={base - top + 10}
          rx="6"
          fill="#1554b8"
          opacity=".09"
        />
        <path d={'M' + x(dt.deg) + ' ' + top + 'V' + base} stroke="#2563eb" strokeDasharray="3 4" />
        <path d={path((d) => prediction(d, axis))} stroke="#1554b8" fill="none" strokeWidth={2.7} />
        {isZ && fit && (
          <path
            d={path((d) => valueAt(ry.fit.f, d))}
            stroke="#17665e"
            strokeWidth={1.8}
            strokeDasharray="5 4"
            fill="none"
          />
        )}
        {sim.rows.map((p) => (
          <rect
            key={p.deg}
            x={x(p.deg) - 3.6}
            y={y(p.value) - 3.6}
            width={7.2}
            height={7.2}
            fill="white"
            stroke="#bb5a20"
            strokeWidth={2}
          />
        ))}
        {device.rows.map((p) => (
          <g key={p.deg}>
            <path
              d={'M' + x(p.deg) + ' ' + y(p.interval[0]) + 'V' + y(p.interval[1])}
              stroke="#1d665c"
              strokeWidth={1.4}
            />
            <circle
              cx={x(p.deg)}
              cy={y(p.value)}
              r={p === dt ? 6 : 4.2}
              fill="#087969"
              stroke="white"
              strokeWidth={1.3}
            />
          </g>
        ))}
      </svg>
      <div className="ry-adjust">
        <button className="s-icon" aria-label="前一个角度" onClick={() => select((active + 11) % 12)}>
          <ChevronLeft size={16} />
        </button>
        <input
          aria-label="整圈实测角度"
          type="range"
          min="0"
          step="30"
          max="330"
          value={dt.deg}
          aria-valuetext={display(dt.deg)}
          onChange={(e) => select(Number(e.target.value) / 30)}
        />
        <button className="s-icon" aria-label="后一个角度" onClick={() => select((active + 1) % 12)}>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

function Guide({ axis, open }: { axis: RyAxis; open: Inspect }) {
  const isZ = axis === 'Z'
  const set = ry.classifications.filter((t) => t.axis === axis)
  const device = isZ ? ry.deviceZ : ry.deviceX
  return (
    <div className="ry-pairs">
      <div>
        <h3>只读一次，能分清两种角度吗？</h3>
        <p>
          两种角度出现的机会相等。
          {isZ
            ? '理想读数完全相同。平局统一猜 120°，不根据实测差异改变规则。'
            : '120° 更容易读到 0，240° 更容易读到 1。见 0 猜前者，见 1 猜后者。'}
        </p>
        <small>天衍 176 · Q20 · 固定两角度的扫描判对数</small>
        <div role="group" aria-label="天衍 176 两个固定角度的判对数" className="s-inline wrap">
          {candidates.map((d) => (
            <button key={d} className="s-link" onClick={() => open(device.at(d))}>
              {d}° 判对 {isZ ? (d === 120 ? device.shots : 0) : device.at(d).counts[Number(d === 240)]} /{' '}
              {device.shots}
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      </div>
      <div className="ry-success">
        <div>
          <small>理想判对</small>
          <b>{pct(set[0].ideal, 2)}</b>
          <small>预定规则</small>
        </div>
        {set.map((t) => (
          <div key={t.backend}>
            <small>{t.backend === 'tianyan176' ? '天衍 176' : '全振幅'}</small>
            <b>{pct(t.accuracy, 2)}</b>
            <small>
              {t.correct} / {t.total}
            </small>
          </div>
        ))}
      </div>
    </div>
  )
}
function Validation({ open }: { open: Inspect }) {
  const [shown, reveal] = useState(false)
  return (
    <section className="s-card r-card ry-confirm">
      <div className="s-between wrap">
        <h2>把真机读数调到 75%</h2>
        <Tag kind="teal">Z 读出 · Q20 · 独立复测</Tag>
      </div>
      <p>
        先把 120° 与 240° 的读数留在一边，用剩下十个 Z
        基角度拟合真机曲线。水平线与曲线相交，给出两个候选角度。再对两组原角度、两组新角度各测 1,024 次。
      </p>
      <div className="ry-prediction">
        {ry.paired.map(({ base: t, adjusted: a }) => (
          <div className="ry-change" key={t.deg}>
            <div>
              <small>理想角度</small>
              <strong>{display(t.deg)}</strong>
            </div>
            <ArrowRight size={17} />
            <div>
              <small>根据拟合调整</small>
              <strong>{display(a.deg)}</strong>
            </div>
          </div>
        ))}
      </div>
      <div className="s-between wrap">
        <div>
          <h3>哪个更接近目标？</h3>
          <small>两组分别算与 75% 的绝对偏差，再取算术平均。</small>
        </div>
        <button
          className="s-button"
          aria-expanded={shown}
          aria-controls="ry-check"
          onClick={() => reveal(!shown)}
        >
          {shown ? '收起复测结果' : '揭开复测结果'}
          <ChevronDown size={15} />
        </button>
      </div>
      <div id="ry-check" hidden={!shown}>
        {shown && (
          <div className="s-stack">
            <div className="ry-checks">
              {(['base', 'adjusted'] as const).map((key, i) => (
                <div key={key} className="ry-result">
                  <div className="s-between wrap">
                    <b>{i ? '调整后' : '原角度'} · Z</b>
                    <small>
                      平均偏差 <strong>{points(ry[key])}</strong> 个百分点
                    </small>
                  </div>
                  {ry.paired.map((pair) => {
                    const t = pair[key]
                    return (
                      <button key={t.deg} onClick={() => open(t)} className="ry-inspect">
                        <span>
                          <b>{display(t.deg)}</b>　{t.positive} / {t.shots}
                        </span>
                        <strong>{pct(t.value, 2)}</strong>
                        <ChevronRight size={14} />
                        <span className="ry-track" aria-hidden="true">
                          <i style={{ width: pct(t.value, 6) }} />
                        </span>
                        <small>95% 区间　{interval(t)}</small>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
            <Help>
              这次复测中，两边的读数都更接近
              75%。模型只利用了十个真机角度，验证用的是同一批新样本。没有跨日期复现，不能据此保证下一批或其他物理位也会改善。
            </Help>
          </div>
        )}
      </div>
      <Form title="查看拟合方法和十份训练数据" info="Z 读出 · 按角度等权">
        <p>
          把角度换算为弧度，按最小二乘估计 c + a cos θ + b sin θ。使用 RY
          的理想函数形式作为近似，真实设备可能偏离这个形式。拟合值没有裁剪。
        </p>
        <p>
          c = {ry.fit.f.constant.toFixed(7)}，a = {ry.fit.f.cos.toFixed(7)}，b = {ry.fit.f.sin.toFixed(7)}
          。预测范围 {pct(ry.fit.low, 2)} 到 {pct(ry.fit.high, 2)}。训练点的均方根残差为{' '}
          {points(ry.fit.residual)} 个百分点。
        </p>
        <div className="ry-training">
          {ry.training.map((t) => (
            <button key={t.deg} className="s-button" onClick={() => open(t)}>
              <b>{display(t.deg)}</b>
              <span>
                {t.positive} / {t.shots}
              </span>
            </button>
          ))}
        </div>
        <p>
          两解取到 0.1°。若无两解、两解在同一半圈，或角度与对照重合，则按原计划停止。此次复测提交顺序为{' '}
          {ry.fit.plan.map(display).join('、')}。
        </p>
      </Form>
    </section>
  )
}

export function Rotation({ ctx }: { ctx: View }) {
  const [axis, pick] = useChoice<RyAxis>('axis', 'Z', ['Z', 'X'])
  const [active, select] = useIndex('at', 12, 4)
  const [fit, show] = useState(false),
    [row, inspect] = useState<RyPoint>()
  const device = axis === 'Z' ? ry.deviceZ : ry.deviceX
  const sim = axis === 'Z' ? ry.simZ : ry.simX
  const t = device.rows[active],
    u = sim.rows[active]
  function contrast() {
    ctx.roll.chooseContrast({ a: prepareRy(120, axis), b: prepareRy(240, axis), origin: 'rotation' })
  }
  return (
    <div className="ry-page">
      <section className="s-card r-card">
        <div className="s-between wrap">
          <div className="s-inline wrap">
            <h2>旋转后读到 1 的概率</h2>
            <Tag>全零输入 · 单轨 RY</Tag>
          </div>
          <Segments
            label="单轨扫描读出"
            value={axis}
            set={pick}
            choices={[
              ['Z', '测 Z'],
              ['X', '测 X'],
            ]}
          />
        </div>
        <div className="ry-bench">
          <div className="ry-left">
            <div className="ry-legend">
              <span>理想值</span>
              <span>全振幅</span>
              <span>天衍 176</span>
              {axis === 'Z' && (
                <label>
                  <input type="checkbox" checked={fit} onChange={(e) => show(e.target.checked)} />
                  十点拟合
                </label>
              )}
            </div>
            <Scan axis={axis} active={active} select={select} fit={fit} />
            <div className="s-between wrap">
              <div className="s-inline wrap">
                {candidates.map((d) => (
                  <button
                    className="s-button"
                    aria-pressed={t.deg === d}
                    key={d}
                    onClick={() => select(d / 30)}
                  >
                    看 {display(d)}
                  </button>
                ))}
              </div>
              <small>每隔 30° 取样 · 误差线为真机单点 95% 区间</small>
            </div>
          </div>
          <div className="ry-live">
            <div className="s-between wrap">
              <h3>RY({display(t.deg)})</h3>
              <Tag>{axis} 读出</Tag>
            </div>
            <div aria-live="polite">
              <small>理想概率</small>
              <strong>{pct(t.ideal, 2)}</strong>
              {fit && axis === 'Z' && (
                <small>
                  拟合预测 {pct(valueAt(ry.fit.f, t.deg), 2)} ·{' '}
                  {candidates.includes(t.deg) ? '留出点' : '训练点'}
                </small>
              )}
            </div>
            {[u, t].map((p) => (
              <button className="ry-inspect" key={p.backend} onClick={() => inspect(p)}>
                <b>
                  {source(p)} · Q{p.wire}
                </b>
                <strong>{pct(p.value, 2)}</strong>
                <ChevronRight size={15} />
                <small>
                  {p.positive} / {p.shots}　查看原始计数与指令
                </small>
              </button>
            ))}
            <small>
              整圈均方根误差（百分点）
              <br />
              全振幅 {points(sim.rmse)}　真机 {points(device.rmse)}
            </small>
          </div>
        </div>
        <Guide axis={axis} open={inspect} />
        <div className="s-between wrap">
          <small>点选一份记录，能把对应的线路载入编排台继续调参。</small>
          <button className="s-link" onClick={contrast}>
            <ScanSearch size={16} />
            对比两解的全部读出方向
          </button>
        </div>
      </section>
      <Validation open={inspect} />
      <section className="s-card r-card">
        <div className="s-between wrap">
          <h2>复核这轮实验</h2>
          <Tag kind="gray">
            {ry.points.length} 条线路 · {ry.total.toLocaleString()} 次采样
          </Tag>
        </div>
        <p>
          理想 Z 概率是 (1 − cos θ)/2，X 概率是 (1 − sin θ)/2。X
          读出会在测量前执行额外的换基操作。不同角度的原生门数也可能变化。单条线路的偏差不能单独归因于某个门。
        </p>
        <div className="s-inline wrap">
          <button className="s-button" onClick={() => save('ry-study', ryReport())}>
            <Download size={16} />
            导出整轮 JSON
          </button>
          <button className="s-button" onClick={() => download('qits-ry-study.csv', ryCsv(), 'text/csv')}>
            <Download size={16} />
            全部计数 CSV
          </button>
        </div>
        <small>
          CSV 的 batch_stage 对应整轮 JSON 的批次阶段，sequence 从 1 开始表示批内提交次序。真机 Z 扫描在
          stage 列细分为拟合用的 train 和留出的 held_out。
        </small>
        <Form title="采样顺序与判断边界" info="四组扫描和一次独立复测">
          <p>
            全振幅 Q0 和天衍 176 Q20 各做 Z、X 扫描。顺序为{' '}
            {[...device.rows]
              .sort((a, b) => a.sequence - b.sequence)
              .map((p) => display(p.deg))
              .join('、')}
            。每条独立重复 512 次。360° 不重复采样。
          </p>
          <p>
            判对率的比较只使用原始扫描的 120° 和 240°，A、B
            分别占一半。单点区间采用二项采样假设，不含系统误差，也没有覆盖整条曲线。所有原始读数均关闭平台读出校正。复测使用另一次提交。
          </p>
          <p>提交和回读是本地记录的时刻，真实执行可能受排队影响。详见单条记录或完整文件。</p>
        </Form>
      </section>
      {row && <Circuit t={row} ctx={ctx} close={() => inspect(undefined)} />}
    </div>
  )
}
