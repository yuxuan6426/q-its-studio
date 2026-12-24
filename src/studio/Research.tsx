import { useEffect, useRef, useState } from 'react'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/noto-serif-sc'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ScanSearch,
  ChartNoAxesCombined,
  CircleDotDashed,
  Clock3,
  Database,
  Grid3X3,
  Microscope,
  Network,
  ScanLine,
  SlidersHorizontal,
} from 'lucide-react'
import { allRows, physical, type Source, volume } from '../lab/evidence.ts'
import type { StudioState } from '../lab/workspace.ts'
import { SourceDetails } from './parts.tsx'
import { Interference } from './research/Interference.tsx'
import { Readout } from './research/Readout.tsx'
import { Fault } from './research/Fault.tsx'
import { Angles } from './research/Angles.tsx'
import { Correction } from './research/Correction.tsx'
import { Reconstruction } from './research/Reconstruction.tsx'
import { Stability } from './research/Stability.tsx'
import { Rotation } from './research/Rotation.tsx'
import { Sign } from './research/Sign.tsx'
import { Decision } from './research/Decision.tsx'
import type { RollState } from '../composer/session.ts'
import { Catalogue } from './research/Catalogue.tsx'
const menu = [
  [
    'fringe',
    '相位扫描',
    '单比特和双比特的干涉有何不同？',
    '转动相位，跟踪天衍 176、云仿真和理想预言。',
    Activity,
    Interference,
  ],
  [
    'readout',
    '拓扑与筛查',
    '哪些物理位适合继续实验？',
    '查看 66 个物理位及 94 条耦合边。选择一组实测位对，检查读出和换基。',
    Network,
    Readout,
  ],
  [
    'fault',
    '异常排查',
    '同值率下降，能归因于 CZ 吗？',
    '用位序、对照制备和互补测量逐个检验解释。',
    ScanLine,
    Fault,
  ],
  [
    'angles',
    'CHSH 角度',
    '四组角度能说明什么？',
    '在 XZ 平面调节测量轴，分清理论值、估计值和统计不确定度。',
    CircleDotDashed,
    Angles,
  ],
  [
    'correction',
    '读出校正',
    '校正后一定更接近目标吗？',
    '从四条标定线路估计读出矩阵，再用独立采样的六条线路检验。',
    SlidersHorizontal,
    Correction,
  ],
  [
    'tomography',
    '九基层析',
    '重建的矩阵是物理态吗？',
    '从九组局域测量构造密度矩阵，追踪每个元素的来源。',
    Grid3X3,
    Reconstruction,
  ],
  [
    'stability',
    '跨时段复测',
    '同一条线路的结果稳定吗？',
    '天衍 176 · Q20 / Q26。比较多次提交的原始计数及采样区间。',
    Clock3,
    Stability,
  ],
  [
    'decision',
    '相位判别',
    '选对了测量基，真机就能分清吗？',
    '从一对三轨谱面出发，比较理想预言、云仿真与天衍 176 的单次判别。',
    ScanSearch,
    Decision,
  ],
  [
    'rotation',
    '调参复测',
    '理想的 75%，真机也能调出来吗？',
    '先对比 120° 和 240°，换一个方向读出，再用一批独立样本检验调参效果。',
    Activity,
    Rotation,
  ],
  [
    'truth',
    '真值表盲点',
    '真值表一样，线路就等价吗？',
    '对照两种受控翻转，先找出相位差，再检验天衍 176 能否读出这个差别。',
    Grid3X3,
    Sign,
  ],
  [
    'data',
    '原始数据',
    '可复核的线路与计数',
    '按设备、任务和门序检索双比特主实验与跨时段复测。这里保留校正前的原始读数。',
    Database,
    Catalogue,
  ],
] as const
const groups: ReadonlyArray<{ label: string; keys: readonly string[] }> = [
  { label: '干涉与相位', keys: ['fringe', 'angles', 'decision'] },
  { label: '硬件拓扑与排查', keys: ['readout', 'fault', 'truth'] },
  { label: '校正与态层析', keys: ['correction', 'tomography'] },
  { label: '多轨复测与档案', keys: ['stability', 'rotation', 'data'] },
]
export function Research({
  s,
  ask,
  roll,
}: {
  s: StudioState
  roll: RollState
  ask: (e: Source) => void
}) {
  const [detail, show] = useState<Source>()
  const rail = useRef<HTMLElement>(null)
  const i = Math.max(
    0,
    menu.findIndex((m) => m[0] === s.route.split('?')[0]),
  )
  const [key, lab, title, info, , View] = menu[i]
  const next = menu[(i + 1) % menu.length],
    prev = menu[(i + menu.length - 1) % menu.length]
  useEffect(() => {
    const active = rail.current?.querySelector('a[aria-current]')
    if (active && rail.current && rail.current.scrollWidth > rail.current.clientWidth) {
      rail.current.scrollLeft +=
        active.getBoundingClientRect().left - rail.current.getBoundingClientRect().left - 8
    }
  }, [key])
  return (
    <div className="research">
      <aside className="r-side">
        <div className="r-side-body">
          <div>
            <h2>
              <Microscope size={19} />
              真机研究
            </h2>
            <small>天衍量子计算云平台</small>
          </div>
          <nav aria-label="研究主题" ref={rail}>
            {groups.map((group) => (
              <div className="r-nav-group" key={group.label}>
                <span className="r-nav-label">{group.label}</span>
                {group.keys.map((k) => {
                  const item = menu.find((m) => m[0] === k)
                  if (!item) return null
                  const [tag, name, , , Icon] = item
                  return (
                    <a key={tag} href={'#research/' + tag} aria-current={key === tag ? 'page' : undefined}>
                      <Icon size={16} />
                      {name}
                    </a>
                  )
                })}
              </div>
            ))}
          </nav>
          <div className="r-side-note">
            <ChartNoAxesCombined size={17} />
            <b>主实验归档</b>
            <small>
              {physical.length} 条真机线路
              <br />
              {allRows.length - physical.length} 条云仿真线路
              <br />共 {volume(allRows).toLocaleString()} 次采样
            </small>
          </div>
        </div>
      </aside>
      <div className="study" key={key}>
        <div className="s-heading">
          <div>
            <div className="s-kicker">
              研究 {String(i + 1).padStart(2, '0')} / {lab}
            </div>
            <h1>{title}</h1>
            <p>{info}</p>
          </div>
        </div>
        <View ctx={{ s, show, ask, roll }} />
        <div className="r-next">
          <a href={'#research/' + prev[0]}>
            <ArrowLeft size={15} />
            {prev[1]}
          </a>
          <a href={'#research/' + next[0]}>
            {next[1]}
            <ArrowRight size={15} />
          </a>
        </div>
      </div>
      {detail && <SourceDetails e={detail} studio={s} close={() => show(undefined)} />}
    </div>
  )
}
