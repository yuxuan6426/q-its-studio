import { useRef, useEffect, useState } from 'react'
import { FileDown } from 'lucide-react'
import { embedPocket, type Payload } from '../pocket/file.ts'
import { download } from './parts.tsx'

export function PocketButton({
  make,
  caption = '导出离线演示页',
  quiet = false,
}: {
  make: () => Payload
  caption?: string
  quiet?: boolean
}) {
  const [busy, set] = useState(false),
    [notice, warn] = useState('')
  const job = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      job.current?.abort()
      job.current = null
    },
    [],
  )
  const save = async () => {
    if (job.current) return
    const abort = new AbortController()
    job.current = abort
    set(true)
    warn('')
    try {
      const packet = make()
      const res = await fetch('/pocket.txt', {
        signal: abort.signal,
        redirect: 'error',
        credentials: 'omit',
      })
      if (!res.ok) throw Error()
      const html = embedPocket(await res.text(), packet)
      if (job.current === abort)
        download(
          packet.format === 'qits.gaps.1'
            ? 'qits-puzzle.html'
            : packet.format === 'qits.sheets.1'
              ? 'qits-evidence.html'
              : 'qits-player.html',
          html,
          'text/html',
        )
    } catch {
      if (job.current === abort) warn('离线页未生成。请检查谱面与本机缓存，也可直接导出 JSON。')
    } finally {
      if (job.current === abort) {
        job.current = null
        set(false)
      }
    }
  }
  return (
    <>
      <button
        className={quiet ? 's-link' : 's-button'}
        aria-busy={busy}
        aria-disabled={busy}
        onClick={() => void save()}
      >
        <FileDown size={15} />
        {busy ? '正在打包…' : caption}
      </button>
      {notice && <small role="alert">{notice}</small>}
    </>
  )
}
