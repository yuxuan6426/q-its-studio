import { DatabaseSync } from 'node:sqlite'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { compile } from '../src/lab/engine.ts'
import { measured, nativeCode, permute } from '../src/composer/compiler.ts'
import { validBins } from '../src/composer/wave.ts'
import { verifiedRun, expectedBins } from '../src/composer/records.ts'
const dimension = (spec) => spec.score?.n ?? 2
import { validSpec, isId, messages } from '../src/lab/runs.ts'
import { submittedCode } from '../src/lab/simulators.ts'
import { receiptReader } from './receipts.mjs'

const bridge = fileURLToPath(new URL('../tools/tianyan_bridge.py', import.meta.url))
const day = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
const no = (error) => ({ error })
function limited(value, max) {
  const n = Number(value)
  return Number.isSafeInteger(n) && n >= 0 && n <= max ? n : 0
}
export function settings(env = process.env) {
  const python = env.QITS_CLOUD_PYTHON,
    libs = env.QITS_CLOUD_LIB,
    root = env.QITS_CLOUD_HOME,
    key = env.QITS_CLOUD_KEY
  if (
    !key ||
    !python ||
    !libs ||
    !root ||
    !existsSync(python) ||
    !existsSync(join(libs, 'cqlib_tianyan'))
  )
    return null
  return {
    python,
    libs: resolve(libs),
    root: resolve(root),
    key,
    limit: limited(env.QITS_QPU_SHOTS, 262144),
    handoff: true,
  }
}
export function childRunner(opts, spec, file, onUpdate, finish) {
  const { key, python, libs } = opts
  const env = {
    PYTHONPATH: libs,
    PYTHONNOUSERSITE: '1',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    QITS_CLOUD_KEY: key,
  }
  for (const k of [
    'PATH',
    'TEMP',
    'TMP',
    'SystemRoot',
    'WINDIR',
    'LOCALAPPDATA',
    'USERPROFILE',
    'HOME',
    'LANG',
    'SSL_CERT_FILE',
  ])
    if (process.env[k]) env[k] = process.env[k]
  const cp = spawn(python, ['-s', bridge, file, ...(opts.handoff ? ['--handoff'] : [])], {
    stdio: ['pipe', 'pipe', 'ignore'],
    env,
    windowsHide: true,
  })
  let buf = '',
    result
  const timer = setTimeout(
    () => {
      cp.kill()
      finish(no('uncertain'))
    },
    opts.handoff ? 120000 : spec.backend === 'tianyan176' ? 10920000 : 1860000,
  )
  const exit = () => {
    clearTimeout(timer)
    finish(result || no('uncertain'))
  }
  cp.once('error', exit)
  cp.once('close', exit)
  cp.stdin.on('error', () => {})
  cp.stdout.setEncoding('utf8')
  cp.stdout.on('data', (part) => {
    buf += part
    if (buf.length > 8192) {
      cp.kill()
      return
    }
    while (buf.includes('\n')) {
      const i = buf.indexOf('\n'),
        line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      let m
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      if (m.stage === 'waiting' || m.stage === 'submitting') onUpdate(m.stage)
      if (m.stage === 'waiting' && opts.handoff) result = { handoff: true }
      if (m.stage === 'failed' && Object.hasOwn(messages, m.code)) result = no(m.code)
      if (m.stage === 'completed' && validBins(m.counts, dimension(spec), spec.shots))
        result = { counts: m.counts }
    }
  })
  const circuit = spec.score
    ? { format: 'score-v1', pair: measured(spec.path), qcis: nativeCode(spec.program, spec.path) }
    : { pair: spec.pair, qcis: compile(spec.d, spec.pair) }
  circuit.qcis = submittedCode(spec.backend, circuit.qcis)
  // Compare ideal readout before noise, in physical measurement order.
  if (spec.score && spec.backend !== 'tianyan176') {
    const expected = expectedBins(spec.score)
    const bins = Array(expected.length)
    expected.forEach((p, i) => {
      bins[permute(i, spec.program.layout)] = p
    })
    circuit.ideal = bins
  }
  cp.stdin.end(
    JSON.stringify({ backend: spec.backend, shots: spec.shots, noise: spec.noise, ...circuit }) + '\n',
  )
}
export function broker(opts = null, launch = childRunner, observer) {
  // A long hardware queue must not block a different public visitor's simulation.
  // Keep one runner per resource class and a single writer for both kinds of receipts.
  const active = new Map()
  const records = new Map()
  const file = (id) => join(opts.root, id + '.json')
  function save(meta, create = false) {
    if (create) writeFileSync(file(meta.id), JSON.stringify(meta), { flag: 'wx', mode: 0o600 })
    else {
      const tmp = file(meta.id) + '.tmp'
      writeFileSync(tmp, JSON.stringify(meta), { mode: 0o600 })
      renameSync(tmp, file(meta.id))
    }
    records.set(meta.id, meta)
  }
  let broken = false,
    writer = null,
    closing = false
  const reader = receiptReader(
    opts,
    (id, result) => {
      const row = records.get(id)
      if (closing || !row || row.stage !== 'waiting') return
      const fields = validBins(result.counts, row.width ?? 2, row.shots)
        ? { stage: 'completed', counts: result.counts }
        : {
            stage: 'failed',
            error: ['uncertain', 'rejected'].includes(result.error) ? result.error : 'readout',
          }
      try {
        save({ ...row, ...fields })
      } catch {
        broken = true
        records.set(id, { ...row, stage: 'failed', error: 'uncertain' })
      }
    },
    observer,
  )
  function release() {
    if (writer) {
      writer.close()
      writer = null
    }
  }
  function close() {
    closing = true
    reader.close()
    broken = true
    if (!active.size) release()
  }
  if (opts) {
    try {
      mkdirSync(opts.root, { recursive: true, mode: 0o700 })
      // SQLite holds the OS lock even across multiple ports, and releases it after a crash.
      writer = new DatabaseSync(join(opts.root, 'writer.sqlite'))
      writer.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE')
      for (const name of readdirSync(opts.root)) {
        if (!/^[a-f0-9]{32}\.json$/.test(name)) continue
        const j = JSON.parse(readFileSync(join(opts.root, name), 'utf8'))
        if (
          !isId(j.id) ||
          j.id + '.json' !== name ||
          ![64, 128, 256, 512, 1024, 2048].includes(j.shots) ||
          (j.width !== undefined && (!Number.isInteger(j.width) || j.width < 1 || j.width > 6)) ||
          typeof j.hardware !== 'boolean' ||
          typeof j.day !== 'string' ||
          typeof j.at !== 'string' ||
          !Number.isFinite(Date.parse(j.at)) ||
          new Date(j.at).toISOString() !== j.at ||
          new Date(Date.parse(j.at) + 8 * 3600000).toISOString().slice(0, 10) !== j.day ||
          typeof j.signature !== 'string' ||
          !/^[a-f0-9]{64}$/.test(j.signature) ||
          !['queued', 'submitting', 'waiting', 'completed', 'failed'].includes(j.stage) ||
          (j.stage === 'completed'
            ? !validBins(j.counts, j.width ?? 2, j.shots)
            : j.counts !== undefined) ||
          (j.stage === 'failed'
            ? typeof j.error !== 'string' || !Object.hasOwn(messages, j.error)
            : j.error !== undefined)
        )
          throw Error('invalid receipt')
        if (!['completed', 'failed'].includes(j.stage)) {
          if (reader.watch(j)) save({ ...j, stage: 'waiting' })
          else save({ ...j, stage: 'failed', error: 'uncertain' })
        } else records.set(j.id, j)
      }
    } catch {
      broken = true
      reader.close()
      release()
    }
  }
  function status() {
    const items = [...records.values()].filter((x) => x.day === day())
    const ceiling = opts?.limit || 0
    const remaining = Math.max(0, ceiling - items.reduce((s, r) => s + (r.hardware ? r.shots : 0), 0))
    return {
      cloud: !!opts && !broken,
      hardware: !!opts && !broken && ceiling > 0,
      ceiling,
      remaining,
      simLeft: Math.max(0, 192 - items.filter((x) => !x.hardware).length),
    }
  }
  function get(id) {
    const row = records.get(id)
    if (!row) return no('missing')
    const { at, stage, counts, error } = row
    return { id, at, stage, ...(counts ? { counts } : {}), ...(error ? { error } : {}) }
  }
  function submit(spec, score, guest) {
    if (!(score ? verifiedRun(spec) : validSpec(spec, false))) return no('input')
    if (!opts) return no('unavailable')
    if (broken) return no('storage')
    const { id, shots } = spec
    const content = score
      ? [spec.backend, spec.path, spec.shots, spec.noise, spec.score, spec.program]
      : [spec.backend, spec.pair, spec.shots, spec.noise, spec.d.gates, spec.d.axes]
    // Canonicalize field order, retaining operation order and every angle.
    const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
    const signature = digest(
      score
        ? [
            ...content.slice(0, 4),
            spec.score.n,
            spec.score.steps,
            spec.score.axes,
            spec.score.notes.map((g) => [g.op, g.q, g.to, g.deg, g.at]),
            spec.program.engine,
            spec.program.layout,
            spec.program.gates,
          ]
        : content,
    )
    if (records.has(id)) {
      if (guest && !guest.owns(id)) return no('stale')
      const existing = records.get(id).signature
      return existing === signature || (score && existing === digest(content)) ? get(id) : no('stale')
    }
    const hardware = spec.backend === 'tianyan176'
    for (const [ticket, running] of active) {
      if (!guest || !running.shared || hardware === running.hardware || guest.owns(ticket))
        return no('busy')
    }
    if (reader.busy(spec, guest)) return no('busy')
    if (hardware && !opts.limit) return no('unavailable')
    const quota = status()
    if (hardware ? shots > quota.remaining : !quota.simLeft) return no('budget')
    const at = new Date()
    const meta = {
      id,
      day: new Date(+at + 8 * 3600000).toISOString().slice(0, 10),
      at: at.toISOString(),
      stage: 'queued',
      shots,
      hardware,
      signature,
      ...(score ? { width: dimension(spec) } : {}),
      ...(opts.handoff ? { target: [spec.backend, score ? measured(spec.path) : spec.pair] } : {}),
    }
    try {
      if (guest && !guest.admit(spec)) return no('budget')
      save(meta, true)
    } catch {
      return no('storage')
    }
    active.set(id, { hardware, shared: !!guest })
    let writeFailed = false
    function update(fields) {
      if (!active.has(id) || writeFailed) return
      try {
        save({ ...records.get(id), ...fields })
      } catch {
        broken = true
        records.set(id, { ...meta, stage: 'failed', error: 'uncertain' })
        writeFailed = true
      }
    }
    function finish(result) {
      if (!active.has(id)) return
      if (validBins(result?.counts, dimension(spec), shots))
        update({ stage: 'completed', counts: result.counts })
      else if (
        opts.handoff &&
        !writeFailed &&
        (result?.handoff || result?.error === 'uncertain') &&
        (closing || reader.watch(meta))
      )
        update({ stage: 'waiting' })
      else
        update({
          stage: 'failed',
          error: Object.hasOwn(messages, result?.error) ? result.error : 'uncertain',
        })
      active.delete(id)
      if (closing && !active.size) release()
    }
    try {
      launch(
        opts,
        spec,
        join(opts.root, id + '.receipt'),
        (stage) => {
          if (['waiting', 'submitting'].includes(stage)) update({ stage })
        },
        finish,
      )
    } catch {
      finish(no('uncertain'))
    }
    return get(id)
  }
  return {
    get,
    submit: (spec, guest) => submit(spec, false, guest),
    perform: (spec, guest) => submit(spec, true, guest),
    status,
    resources: reader.resources,
    close,
  }
}
