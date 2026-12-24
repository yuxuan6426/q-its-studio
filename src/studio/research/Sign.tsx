import { useState } from 'react'
import { ArrowRight, Download, Music2, ScanSearch } from 'lucide-react'
import { labels, pct } from '../../lab/engine.ts'
import { hiddenSign } from '../../composer/probes.ts'
import { signSchedule, signDevices, signControls } from '../../composer/signExperiment.ts'
import {
  signCsv,
  signPanels,
  signRecord,
  signReport,
  signTotal,
  resultText,
  type SignRow,
} from '../../lab/signStudy.ts'
import { Code, Dialog, Help, Segments, Tag, download } from '../parts.tsx'
import { Form, useChoice, useIndex, type View } from './shared.tsx'
import '../../assets/sign.css'

const variants = { A: '线路 A', B: '线路 B', read: '制备参考', round: '目标往返', linked: '往返间加 CZ' }
const who = (t: SignRow) => (t.backend === 'tianyan176' ? '天衍 176' : '全振幅仿真')
const json = (slug: string, v: unknown) =>
  download('qits-' + slug + '.json', JSON.stringify(v, null, 2), 'application/json')
const utc = (v: string) => v.replace('T', ' ').replace('Z', ' UTC')
function Detail({ row, close, ctx }: { row: SignRow; close: () => void; ctx: View }) {
  const name = 'sign-' + row.name
  return (
    <Dialog title={variants[row.side] + ' · 输入 ' + row.input + ' · 读出 ' + row.axis} onClose={close}>
      <div className="s-stack">
        <div className="s-inline wrap">
          <Tag>
            {who(row)} · Q{row.path.join(' / Q')}
          </Tag>
          <Tag kind="gray">
            {row.kind === 'primary' ? '首轮' : '追加诊断'} · 批内第 {row.sequence} 条
          </Tag>
        </div>
        <div className="raw-bins">
          {row.counts.map((x, i) => (
            <span key={i}>
              <b>{labels[i]}</b>
              {x}
            </span>
          ))}
        </div>
        <p>
          读到{row.target}的次数为 {resultText(row.observed)}。单条线路的 95% Wilson 区间为{' '}
          {row.observed.interval.map((x) => pct(x, 2)).join(' 至 ')}。
        </p>
        <small>
          最右位为 Q{row.path[0]}，对应逻辑 Q0。读出校正已关闭。
          <br />
          提交于 {utc(row.submitted)}
          <br />
          回读于 {utc(row.received)}
        </small>
        <Code text={row.qcis} file={name + '.qcis'} />
        <small>
          可把单条 JSON 导入实验簿。载入编排台会带入这次的输入、线路与读出方向。原稿可以撤销恢复。
        </small>
        {ctx.roll.mission && <Help>当前关卡会暂停并保留进度。</Help>}
        <div className="s-between wrap">
          <button className="s-button" onClick={() => json(name, signRecord(row))}>
            <Download size={15} />
            下载记录 JSON
          </button>
          <button
            className="s-primary"
            onClick={() => {
              close()
              ctx.roll.loadFree(row.score)
            }}
          >
            <Music2 size={15} />
            载入编排台
          </button>
        </div>
      </div>
    </Dialog>
  )
}
type Inspect = (row: SignRow) => void
function Counts({ row, open }: { row: SignRow; open: Inspect }) {
  return (
    <div className={'sign-counts variant-' + row.side}>
      <div className="s-between wrap">
        <h3>{variants[row.side]}</h3>
        <Tag kind="gray">期待{row.target}</Tag>
      </div>
      <div className="s-between">
        <small>理想概率用竖线标记</small>
        <small>原始计数</small>
      </div>
      {row.counts.map((value, i) => (
        <div className="sign-meter" key={i}>
          <b>{labels[i]}</b>
          <span aria-hidden="true">
            <i style={{ width: pct(value / row.shots, 5) }} />
            <em style={{ left: pct(row.ideal[i], 2) }} />
          </span>
          <span className="sign-ideal">理想 {pct(row.ideal[i], 0)}</span>
          <strong>{value}</strong>
        </div>
      ))}
      <button className="s-link" onClick={() => open(row)}>
        {variants[row.side]} · 查看指令与记录 <ArrowRight size={14} />
      </button>
    </div>
  )
}
function Claim({ input, axis }: { input: string; axis: string }) {
  if (input !== '0+') {
    const i = parseInt(input, 2)
    return (
      <p>
        输入 {input}。Q0 为 {input[1]}，目标轨 Q1 {input[1] === '1' ? '翻转' : '保持原值'}。理想读数都是{' '}
        <b>{labels[i ^ (i % 2 ? 2 : 0)]}</b>。
        {i % 2 ? 'B 还多出一个负号，单独制备这一项看不到它。' : '换成 Q0 为 1 的输入，再留意 B 的符号。'}
      </p>
    )
  }
  return (
    <div className="sign-state">
      <div className="sign-expr">
        <b>A</b>
        <span>
          |00⟩ <i>+</i> |11⟩
        </span>
        <b>B</b>
        <span>
          |00⟩ <i>−</i> |11⟩
        </span>
      </div>
      <p>
        Q0 先过 H，Q1 保持 0。两项等幅，省略共同归一化系数。
        {axis === 'XX'
          ? '按理想模型，两轨都测 X 后，A 只读到同值，B 只读到异值。下方显示实际计数。'
          : '按理想模型，全测 Z 时相对负号不改变这两个读数的概率。'}
      </p>
    </div>
  )
}

export function Sign({ ctx }: { ctx: View }) {
  const [backend, choose] = useChoice('device', 'tianyan176', signDevices)
  const [index, select] = useIndex('case', signSchedule.length, 5)
  const [row, show] = useState<SignRow>()
  const hw = backend === 'tianyan176'
  const panel = signPanels[hw ? 1 : 0],
    pair = panel.pairs[index],
    { a, b, input, axis } = pair
  return (
    <div className="s-stack sign-study">
      <section className="s-card r-card">
        <div className="s-between wrap">
          <h2>把旋转反过来会怎样？</h2>
          <Segments
            label="翻转实验设备"
            value={backend}
            set={choose}
            choices={[
              ['tianyan_sw', '全振幅仿真'],
              ['tianyan176', '天衍 176'],
            ]}
          />
        </div>
        <div className="sign-diagram">
          <div>
            <b>A</b>
            <span>Y₂⁻</span>
            <i>CZ</i>
            <span>Y₂⁺</span>
          </div>
          <div>
            <b>B</b>
            <span>Y₂⁺</span>
            <i>CZ</i>
            <span>Y₂⁻</span>
          </div>
        </div>
        <p>
          A 是受控翻转的原生分解。B 交换了目标轨 Q1 上两次旋转的方向。Y₂⁺ 与 Y₂⁻ 分别表示绕 Y 轴转 +90° 与
          −90°。两版都由 Q0 控制。下方每格先写输入，再写读出方向。最右位是 Q0，+ 表示先放一个 H。
        </p>
        <div className="sign-select" role="group" aria-label="选择输入与测量基">
          {signSchedule.map(([x, y], i) => (
            <button key={i} aria-pressed={index === i} onClick={() => select(i)}>
              <b>{x}</b>
              <span>{y}</span>
            </button>
          ))}
        </div>
        <Claim input={input} axis={axis} />
        <div className="s-between wrap">
          <b>
            {who(a)} · Q{a.path.join(' / Q')} · 每条 {a.shots} 次
          </b>
          <Tag kind="gray">读出 {axis}</Tag>
        </div>
        <div className="sign-comparison">
          <Counts row={a} open={show} />
          <Counts row={b} open={show} />
        </div>
        <div className="s-between wrap">
          <small>
            两版总变差距离　理想 {pct(pair.ideal, 2)}　实测 {pct(pair.empirical, 2)}
          </small>
          <button
            className="s-link"
            onClick={() => ctx.roll.chooseContrast({ ...hiddenSign, origin: 'truth', signCase: index })}
          >
            <ScanSearch size={16} />
            自己找能区分的输入
          </button>
        </div>
        <Help>
          {axis === 'XX' ? (
            <>
              只在这一组判别。先固定两版等可能，同值猜 A，异值猜 B。A 判对 {a.observed.hits} 次，B 判对{' '}
              {b.observed.hits} 次，合计 <b>{resultText(panel.test)}</b>。
              {hw ? '这轮低于盲猜的期望值，仍沿用原规则。' : '这组仿真计数符合预定规则。'}实测 TV
              只描述两组样本的分布差异。若用同一批计数挑选猜法再打分，可能高估它在新样本上的表现。
            </>
          ) : (
            <>
              两条理想线路的分布相同，按理想规则，选 A 或 B 的期望判对率都是
              50%。实测频率可能不同，这里不据此改判。
            </>
          )}
        </Help>
      </section>
      <section className="s-card r-card">
        <div className="s-between wrap">
          <h2>偏差在哪一步出现？</h2>
          <Tag>{who(a)} · 追加诊断</Tag>
        </div>
        <p>
          首轮真机在 XX 下判对 {resultText(signPanels[1].test)}，全振幅仿真为{' '}
          {resultText(signPanels[0].test)}。回查 00、10 等输入时，真机在 Z
          读出下就有偏差。我们另做了一批对照，逐步改动线路。
        </p>
        <div className="sign-checks">
          <div className="sign-header">
            <b>输入</b>
            {signControls.map((key) => (
              <b key={key}>{variants[key]}</b>
            ))}
          </div>
          {panel.diagnostics.map((g) => (
            <div key={g.input}>
              <b>{g.input}</b>
              {g.rows.map((t) => (
                <button className="sign-cell" key={t.side} onClick={() => show(t)}>
                  <span>读 {t.target}</span> <strong>{t.observed.hits}</strong>
                  <span className="sr-only">
                    {' '}
                    次，输入 {t.input}，{variants[t.side]}，查看指令
                  </span>
                  <i style={{ width: pct(t.observed.value, 5) }} />
                </button>
              ))}
            </div>
          ))}
        </div>
        <small>
          格内是每 512 次中读到目标值的次数，点击可看原始计数。控制位 Q0 为 1 时，加 CZ
          一列的期望读数会随翻转改变。
        </small>
        {panel.groups.map(({ control, values: [, round, linked] }) => (
          <div className="s-between wrap" key={control}>
            <b>固定 Q0 = {control}</b>
            <span>
              目标往返 {round.hits} / {round.total}　加 CZ 后 {linked.hits} / {linked.total}
            </span>
          </div>
        ))}
        <p>
          {hw ? '这批数据中，控制位为 0 的两条线路偏差更大。' : '这次全振幅仿真的三组命中率一致。'}
          后两列的指令只差一枚 CZ。观察到的差异仍包含制备、门、读出及不同时刻的影响，无法直接换算为 CZ
          的错误率。
        </p>
        <Form title="对照设计与原生门细节">
          <p>
            制备参考使用 X 或保持 0。Q0 取 0 时，统一加 Y2P、Y2M 使控制轨显式参与。若参考组 Q1 取
            0，编译器也给空闲目标补 Y2P、Y2M。「目标往返」在 Q1 上采用 Y2M、Y2P。因此目标原为 0
            时，这两列的目标脉冲数量相同、顺序相反。
          </p>
          <p>
            追加诊断按照 01、10、00、11
            提交，每个输入下三种设置的次序循环左移一位。它在首轮结果返回后设计，单独分析。批次时间按本机提交和回读记录，可能包含排队时间。
          </p>
        </Form>
        <div className="s-between wrap">
          <small>4 批 · 48 条 · {signTotal.toLocaleString()} 次采样 · 读出校正关闭</small>
          <div className="s-inline wrap">
            <button className="s-button" onClick={() => json('sign-study', signReport())}>
              <Download size={15} />
              整轮 JSON
            </button>
            <button
              className="s-button"
              onClick={() => download('qits-sign-study.csv', signCsv(), 'text/csv')}
            >
              <Download size={15} />
              全部计数 CSV
            </button>
          </div>
        </div>
      </section>
      {row && <Detail row={row} ctx={ctx} close={() => show(undefined)} />}
    </div>
  )
}
