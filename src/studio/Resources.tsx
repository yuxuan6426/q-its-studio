import { useEffect, useState } from 'react'
import type { Platform } from '../lab/runs.ts'
import { Segments } from './parts.tsx'
import '../assets/resources.css'

const options = [
  ['tianyan_sw', '全振幅仿真', '通用线路，查看理想采样'],
  ['tianyan_tn', '张量网络', '支持任意角旋转，适合对照全振幅结果'],
  ['tianyan_s', '稳定子', '只接收 Clifford 线路，旋转须为 90° 的整数倍'],
  ['tianyan_swn', '带噪仿真', '在各轨加入可核对的读出误差'],
  ['tianyan176', '176 真机', '使用物理量子位，可能长时间排队'],
] as const
type Device = Exclude<Platform, 'local'> | 'tianyan_sa'
type Catalog = { at: string; states: Record<Device, boolean> }
export function useResources(enabled: boolean, refresh = 0) {
  const [result, set] = useState<Catalog | null>()
  useEffect(() => {
    set(undefined)
    if (!enabled || !navigator.onLine || import.meta.env.DEV) return
    const controller = new AbortController()
    void fetch('/api/resources', {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12500)]),
    })
      .then((r) => r.json())
      .then(({ catalog }) => {
        if (controller.signal.aborted) return
        if (
          !Number.isFinite(Date.parse(catalog?.at)) ||
          ![...options.map(([id]) => id), 'tianyan_sa'].every(
            (k) => typeof catalog?.states?.[k] === 'boolean',
          )
        )
          set(null)
        else set(catalog)
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null)
      })
    return () => controller.abort()
  }, [enabled, refresh])
  return enabled ? result : null
}
export type Resources = ReturnType<typeof useResources>
export const resourceBlocked = (catalog: Resources, id: Platform) =>
  id !== 'local' && catalog?.states[id] === false
export function ResourceChoice({
  value,
  set,
  local = false,
  catalog,
  enabled,
  left,
}: {
  value: Platform
  set: (x: Platform) => void
  local?: boolean
  catalog: Resources
  enabled: boolean
  left: number
}) {
  const choices: [Platform, string][] = options.map(([k, title]) => [k, title])
  if (local) choices.unshift(['local', '编译检查'])
  const item = options.find(([k]) => k === value)
  return (
    <div className="resource-choice">
      <Segments<Platform>
        choices={choices}
        value={value}
        set={set}
        label={local ? '选择运行方式' : '选择后端'}
      />
      {item && (
        <div className="resource-note" role="status">
          <span>{item[2]}。</span>
          <span>
            {!enabled
              ? '未连接'
              : resourceBlocked(catalog, value)
                ? '暂不可用'
                : catalog
                  ? '平台运行中'
                  : '提交前核对状态'}
            {value !== 'tianyan176' && enabled && ' · 仿真余 ' + left + ' 项'}
          </span>
        </div>
      )}
    </div>
  )
}

export function ResourceList({ catalog, enabled }: { catalog: Resources; enabled: boolean }) {
  const entries = [
    ...options.slice(0, 4),
    ['tianyan_sa', '单振幅', '不提供本站所需的逐次采样，仅展示'] as const,
    options[4],
  ]
  return (
    <section className="device-list" aria-label="天衍计算资源">
      <div className="s-between wrap">
        <h3>天衍计算资源</h3>
        <small>
          {catalog
            ? '平台快照 · ' + new Date(catalog.at).toLocaleTimeString('zh-CN', { hour12: false })
            : !enabled
              ? '未连接'
              : catalog === undefined
                ? '正在核对平台…'
                : '暂未取得平台状态'}
        </small>
      </div>
      <ul>
        {entries.map(([id, title, detail]) => {
          const running = catalog?.states[id]
          return (
            <li key={id}>
              <div>
                <b>{title}</b>
                <small>{detail}</small>
              </div>
              <span className={running ? 'device-live' : ''}>
                {!enabled
                  ? '未连接'
                  : running === true
                    ? '运行中'
                    : running === false
                      ? '暂不可用'
                      : '待核对'}
              </span>
            </li>
          )
        })}
      </ul>
      <small>
        只展示本项目核对过的资源。状态缓存 5 分钟，提交前再次核验。四种云仿真共用仿真额度，不占用 176
        真机额度。
      </small>
    </section>
  )
}
