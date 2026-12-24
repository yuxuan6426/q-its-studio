import { followup, useModel } from '../ai/session.ts'
import { useEffect, useRef, useState } from 'react'
import { Lightbulb, LoaderCircle, Sparkles } from 'lucide-react'
import { acceptQuestion } from '../domain/coach.ts'
import { guidance, type Reason } from '../domain/lesson.ts'
import { createTutorSessionGate } from '../infra/tutorSession.ts'

export function Coach({ reason, disabled = false }: { reason: Reason; disabled?: boolean }) {
  const model = useModel()
  const [response, setResponse] = useState<string>()
  const [status, set] = useState<'ready' | 'busy' | 'offline' | 'model'>('ready')
  const gate = useRef(createTutorSessionGate()),
    controller = useRef<AbortController | null>(null)
  useEffect(() => {
    const g = gate.current
    return () => {
      g.reset(controller.current)
    }
  }, [reason])
  async function question() {
    const g = gate.current,
      token = g.reset(controller.current)
    const req = new AbortController()
    controller.current = req
    set('busy')
    const timer = window.setTimeout(() => req.abort(), 12000)
    try {
      const question = await followup(reason, req.signal)
      if (!g.accepts(token)) return
      if (!acceptQuestion(reason, question)) throw Error()
      setResponse(question)
      set('model')
    } catch {
      if (g.accepts(token)) {
        setResponse(undefined)
        set('offline')
      }
    } finally {
      window.clearTimeout(timer)
    }
  }
  return (
    <section className="coach">
      <h3>
        {status === 'model' ? <Sparkles size={17} /> : <Lightbulb size={18} />}
        {status === 'model' ? '大模型追问' : '想一想'}
      </h3>
      <p aria-live="polite">{response ?? guidance[reason]}</p>
      {!disabled && model.mode !== 'local' && status !== 'model' && (
        <div className="coach-row">
          <button type="button" className="text-link" disabled={status === 'busy'} onClick={question}>
            {status === 'busy' ? <LoaderCircle size={15} className="spinner" /> : <Sparkles size={15} />}
            {status === 'busy' ? '正在生成…' : status === 'offline' ? '重新尝试' : '换个问法'}
          </button>
          <small role="status">
            {status === 'offline' ? '大模型暂不可用，已保留本地追问。' : '仅发送理由类别至大模型开放平台'}
          </small>
        </div>
      )}
    </section>
  )
}
