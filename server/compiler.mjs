import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { actionList, compileDirect, rankPrograms, verify } from '../src/composer/compiler.ts'
import { checkShape, isSketch } from '../src/composer/distribution.ts'
import { simplify } from '../src/composer/wave.ts'
import { validScore } from '../src/composer/score.ts'
import { exact } from '../src/lab/engine.ts'

const script = fileURLToPath(new URL('../tools/compile_score.py', import.meta.url))
export function compilerSettings(env = process.env) {
  const { QITS_CLOUD_PYTHON: python, QITS_CLOUD_LIB: libs, QITS_COMPILER_LIB: extra } = env
  if (!python || !existsSync(python) || !libs || !existsSync(join(libs, 'cqlib'))) return null
  return { python, libs, extra: extra && existsSync(join(extra, 'qiskit')) ? extra : null }
}
// Only typed gate arguments are sent to an offline compiler. No upstream
// provider configuration, raw QASM or task handles cross this boundary.
function workers(opts) {
  let worker = null,
    waiting = null,
    queue = [],
    idle,
    closed = false
  const reset = () => {
    clearTimeout(idle)
    const old = worker
    worker = null
    if (old) {
      old.stdin.end()
      old.kill()
    }
  }
  const finish = (job, value) => {
    if (waiting !== job) return
    waiting = null
    clearTimeout(job.limit)
    job.resolve(value)
    idle = setTimeout(reset, 15000)
    idle.unref()
    next()
  }
  const failure = (cp) => {
    if (cp !== worker) return
    reset()
    if (waiting) finish(waiting, [])
  }
  function boot() {
    const env = {
      PYTHONPATH: [opts.libs, opts.extra].filter(Boolean).join(delimiter),
      PYTHONNOUSERSITE: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      PYTHONUTF8: '1',
      QISKIT_PARALLEL: 'FALSE',
      RAYON_NUM_THREADS: '1',
      OPENBLAS_NUM_THREADS: '1',
    }
    for (const name of [
      'PATH',
      'TMP',
      'TEMP',
      'SystemRoot',
      'WINDIR',
      'LANG',
      'HOME',
      'USERPROFILE',
      'LOCALAPPDATA',
    ])
      if (process.env[name]) env[name] = process.env[name]
    const cp = spawn(opts.python, ['-s', '-u', script], {
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    worker = cp
    cp.once('error', () => failure(cp))
    cp.once('close', () => failure(cp))
    cp.stdin.on('error', () => failure(cp))
    cp.stdout.setEncoding('utf8')
    let buf = ''
    cp.stdout.on('data', (part) => {
      if (cp !== worker || !waiting) return
      buf += part
      if (buf.length > 380000) {
        failure(cp)
        return
      }
      if (!buf.includes('\n')) return
      let data
      try {
        data = JSON.parse(buf.trim())
      } catch {
        failure(cp)
        return
      }
      buf = ''
      finish(waiting, Array.isArray(data) && data.length <= 3 ? data : [])
    })
  }
  function next() {
    if (waiting || closed || !queue.length) return
    clearTimeout(idle)
    const job = (waiting = queue.shift())
    // A cold Python process imports both compiler SDKs. Keep the tighter budget for later jobs.
    const timeout = worker ? 16000 : 40000
    job.limit = setTimeout(() => {
      if (waiting === job) failure(worker)
    }, timeout)
    try {
      if (!worker) boot()
      worker.stdin.write(job.text + '\n')
    } catch {
      failure(worker)
    }
  }
  return {
    run(text) {
      if (closed || !opts || queue.length >= 3) return Promise.resolve([])
      return new Promise((resolve) => {
        queue.push({ resolve, text })
        next()
      })
    },
    close() {
      closed = true
      reset()
      for (const x of queue) x.resolve([])
      queue = []
      if (waiting) finish(waiting, [])
      clearTimeout(idle)
    },
  }
}
export function isCompileRequest(body) {
  return (
    exact(body, ['score', 'priority']) &&
    validScore(body.score) &&
    ['gates', 'depth', 'cz'].includes(body.priority)
  )
}
export function compiler(opts = null) {
  const pool = workers(opts),
    cache = new Map()
  const run = async (s, priority = 'cz') => {
    if (!validScore(s)) throw Error('invalid score')
    const actions = actionList(s).map((g) => [g.op, g.q, g.to, g.deg])
    const key = JSON.stringify({ n: s.n, actions })
    let request = cache.get(key)
    if (!request) {
      request = (async () => {
        const list = await pool.run(key)
        const valid = []
        for (const program of [compileDirect(s), ...list]) {
          try {
            if (!valid.some((p) => p.engine === program.engine)) valid.push(verify(s, program))
          } catch {
            /* Do not offer a candidate that failed independent verification. */
          }
        }
        return valid
      })()
      cache.set(key, request)
      while (cache.size > 40) cache.delete(cache.keys().next().value)
    }
    const verified = await request
    if (opts && verified.length <= 1) cache.delete(key)
    return rankPrograms(verified, priority)
  }
  const prepare = async (sketch) => {
    if (!opts?.extra || !isSketch(sketch)) return null
    const [draft] = await pool.run(JSON.stringify({ sketch }))
    if (!validScore(draft) || !checkShape(draft, sketch).match) return null
    const s = simplify(draft).score
    return checkShape(s, sketch).match ? s : null
  }
  return { run, prepare, close: pool.close, available: !!opts, second: !!opts?.extra }
}
