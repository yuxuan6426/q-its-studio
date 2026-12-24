// Schedule only safe reads. Submission and quota-changing operations never use this path.
type Environment = {
  available: () => boolean
  onChange: (wake: () => void) => () => void
  schedule: (action: () => void, ms: number) => number
  clear: (timer: number) => void
}
const browser: Environment = {
  available: () => navigator.onLine && !document.hidden,
  onChange: (wake) => {
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('offline', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('offline', wake)
    }
  },
  schedule: (action, ms) => window.setTimeout(action, ms),
  clear: (timer) => window.clearTimeout(timer),
}

export function readTimer(read: () => void, env: Environment = browser) {
  let timer: number | undefined,
    pending = false,
    closed = false
  function arm(ms: number) {
    if (timer !== undefined) env.clear(timer)
    timer = undefined
    if (closed || !pending || !env.available()) return
    timer = env.schedule(() => {
      timer = undefined
      if (closed || !pending || !env.available()) return
      pending = false
      read()
    }, ms)
  }
  const unsubscribe = env.onChange(() => arm(240))
  return {
    after(ms: number) {
      if (closed) return
      pending = true
      arm(ms)
    },
    close() {
      if (closed) return
      closed = true
      unsubscribe()
      if (timer !== undefined) env.clear(timer)
    },
  }
}

export const reconnectDelays = [2000, 15000, 60000, 120000] as const
