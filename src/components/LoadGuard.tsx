import { Component, type ReactNode } from 'react'
import { Dialog } from './Common.tsx'

type Props = { children: ReactNode; close?: () => void; back?: () => void }

// Keep the editor, local state, active requests, and notebook alive if a
// separate view has not finished caching or fails to render. Never retry
// the user's command as part of a reload.
export class LoadGuard extends Component<Props, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    const { children, close, back } = this.props
    if (!this.state.failed) return children
    const title = '这个工具暂时无法打开'
    const copy = navigator.onLine
      ? '可能有文件尚未加载。请先保存正在编辑的内容，确认本机预览正常后再刷新。'
      : '当前处于离线状态。如果文件还没有缓存，请先保存正在编辑的内容，恢复本机连接后再刷新。'
    const actions = (
      <div className="load-recovery" role="alert">
        <p>{copy}</p>
        <div>
          {close && (
            <button className="s-primary" onClick={close}>
              返回原页面
            </button>
          )}
          {back && (
            <button className="s-primary" onClick={back}>
              回到编排台
            </button>
          )}
          <button className="s-button" onClick={() => location.reload()}>
            刷新页面
          </button>
        </div>
      </div>
    )
    return close ? (
      <Dialog title={title} onClose={close}>
        {actions}
      </Dialog>
    ) : (
      <section className="load-error">
        <h2>{title}</h2>
        {actions}
      </section>
    )
  }
}
