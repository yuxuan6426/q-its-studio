import { ModelSettings } from './ModelSettings.tsx'
import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { StudioState } from '../lab/workspace.ts'
import { Dialog, Help } from './parts.tsx'
import { ResourceList, useResources } from './Resources.tsx'

type Snapshot = { current: boolean; planned: number; present: number; content: string }
type Build = { version: string; revision: string; content: string }
async function cacheSnapshot(): Promise<Snapshot | null> {
  const worker = navigator.serviceWorker?.controller
  if (!worker || worker.state !== 'activated') return null
  const entry = document.querySelector<HTMLScriptElement>('script[type=module][src]')?.src
  if (!entry) return null
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const done = (data: Snapshot | null) => {
      clearTimeout(timer)
      port1.close()
      resolve(data)
    }
    const timer = setTimeout(() => done(null), 2500)
    port1.onmessage = (e) => done(e.data)
    try {
      worker.postMessage({ type: 'qits-cache-check', entry: new URL(entry).pathname }, [port2])
    } catch {
      done(null)
    }
  })
}
async function build(): Promise<Build | null> {
  if (!navigator.onLine || import.meta.env.DEV) return null
  try {
    const r = await fetch('/api/health', {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    })
    if (!r.ok) return null
    const x = await r.json()
    if (
      x.application === 'q-its' &&
      typeof x.content === 'string' &&
      typeof x.revision === 'string' &&
      typeof x.version === 'string'
    )
      return x
  } catch {
    /* An offline browser can still inspect its own cache. */
  }
  return null
}

export function Runtime({ s, blocked, close }: { s: StudioState; blocked: boolean; close: () => void }) {
  const [settings, openSettings] = useState(false)
  const [serial, refresh] = useState(0)
  const [result, report] = useState<{ worker: Snapshot | null; server: Build | null }>()
  const { caps } = s
  const catalog = useResources(caps.cloud, serial)
  useEffect(() => {
    let disposed = false
    report(undefined)
    s.refresh()
    const changed = () => refresh((x) => x + 1)
    navigator.serviceWorker?.addEventListener('controllerchange', changed)
    window.addEventListener('online', changed)
    window.addEventListener('offline', changed)
    void Promise.all([cacheSnapshot(), build()]).then(([worker, server]) => {
      if (!disposed) report({ worker, server })
    })
    return () => {
      disposed = true
      navigator.serviceWorker?.removeEventListener('controllerchange', changed)
      window.removeEventListener('online', changed)
      window.removeEventListener('offline', changed)
    }
  }, [serial])
  if (settings)
    return (
      <ModelSettings
        site={s.siteCaps}
        close={() => {
          openSettings(false)
          refresh((x) => x + 1)
        }}
      />
    )
  const c = result?.worker
  const v = result?.server
  const stale = !!c && (!c.current || (v && v.content !== c.content))
  const complete = !!c && c.current && c.present === c.planned
  const status = import.meta.env.DEV
    ? '开发模式，不缓存页面'
    : !result
      ? '正在核对离线文件…'
      : stale
        ? '版本有变化，请保存后刷新'
        : complete
          ? '本版离线文件已就绪'
          : c
            ? '离线文件不完整'
            : '等待浏览器启用本版缓存'
  return (
    <Dialog title="运行状态" onClose={close}>
      <div className="s-stack runtime-status">
        <div className="s-between wrap">
          <b role="status">{status}</b>
          <button className="s-link" disabled={!result} onClick={() => refresh((x) => x + 1)}>
            <RefreshCw size={15} />
            重新检查
          </button>
        </div>
        <section className="record-box s-stack compact">
          <div>
            <b>浏览器</b>
            <span>
              {c
                ? c.present + ' / ' + c.planned + ' 份资源 · ' + c.content.slice(0, 12)
                : '暂无本版缓存清单'}
            </span>
          </div>
          <div>
            <b>当前存档</b>
            <span>{blocked ? '受限，请先导出' : '浏览器本地保存'}</span>
          </div>
          <div>
            <b>{caps.public || location.protocol === 'https:' ? '站点服务' : '本机服务'}</b>
            <span>
              {v
                ? 'v' +
                  v.version +
                  ' · ' +
                  v.revision.slice(0, 10) +
                  (v.revision.endsWith('-modified') ? ' · 工作副本' : '')
                : import.meta.env.DEV
                  ? '开发预览'
                  : result
                    ? '本次未连通'
                    : '检查中'}
            </span>
          </div>
        </section>
        <small>
          离线可以编辑、听谱、本地采样和查看已归档实验。首次打开或更新时，请保持连接到离线文件就绪。清除站点数据可能同时丢失缓存和未导出的记录。
        </small>
        <section className="record-box s-stack compact">
          <div>
            <b>编译器</b>
            <span>
              浏览器基础分解{caps.compiler ? ' · 按需 CQLib' : ''}
              {caps.qiskit ? ' · Qiskit' : ''}
            </span>
          </div>
          <div>
            <b>编排助教</b>
            <span>
              {s.modelChoice.expired
                ? 'Key 已清除 · 仅本地'
                : s.modelChoice.mode === 'personal'
                  ? s.modelChoice.model
                  : caps.model
                    ? caps.public
                      ? '共享 · 今日可用 ' + caps.modelLeft + ' 次'
                      : '本地规则与大模型'
                    : '本地规则'}
            </span>
            <button className="s-link" onClick={() => openSettings(true)}>
              模型设置
            </button>
          </div>
          <div>
            <b>天衍仿真</b>
            <span>{caps.cloud ? '今日还可提交 ' + caps.simLeft + ' 项' : '未连接'}</span>
          </div>
          <div>
            <b>天衍 176</b>
            <span>
              {caps.hardware
                ? '今日剩余 ' + caps.remaining + ' / ' + caps.ceiling + ' 次采样'
                : '未开放提交'}
            </span>
          </div>
        </section>
        <ResourceList catalog={catalog} enabled={caps.cloud} />
        <Help>
          {caps.public
            ? '真机今日最多还可提交 ' +
              caps.jobsLeft +
              ' 项。访客和全站共享限额同时生效，按北京时间零点更新。'
            : '这里核对本地配置和提交上限。'}
          未调用大模型或提交云任务。平台在线情况、排队与实际机时以天衍平台为准。
        </Help>
      </div>
    </Dialog>
  )
}
