import { isSketch } from '../src/composer/distribution.ts'
import { arrange } from './copilot.mjs'
import { isCodeRequest } from '../src/composer/requests.ts'
import { tableInput } from '../src/composer/branches.ts'
import { validAsk } from '../src/composer/copilot.ts'
import { compiler, isCompileRequest } from './compiler.mjs'
import { broker } from './cloud.mjs'
import { askGuide } from './guide.mjs'
import { resolveQuery, fallback } from '../src/lab/guide.ts'
import { createServer } from 'node:http'
import { randomInt } from 'node:crypto'
import { readFileSync, createReadStream, statSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { extname, join } from 'node:path'
import { validReason } from '../src/domain/coach.ts'
import { configuration, followup, local } from './model.mjs'

export const bindAddress = '127.0.0.1'
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
}
const headers = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
}
async function payload(req, maxSize) {
  let bytes = 0
  const chunks = []
  for await (const c of req) {
    bytes += c.length
    if (bytes > maxSize) return null
    chunks.push(c)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return null
  }
}
export function buildServer({
  publicGate = null,
  config = configuration(),
  guideConfig = config && process.env.QITS_GUIDE_MODEL
    ? { ...config, model: process.env.QITS_GUIDE_MODEL }
    : config,
  transport = fetch,
  timeout = 8500,
  maxRequests = 16,
  cloud = broker(),
  compilerPool = compiler(),
} = {}) {
  const build = JSON.parse(readFileSync(join(root, 'build.json'), 'utf8'))
  // A closed set of build outputs. Never translate HTTP paths into arbitrary file paths.
  const assets = new Map()
  for (const name of [...build.assets, 'build.json', 'sw.js']) {
    if (!/^(?:assets\/)?[\w.-]+$/.test(name) || name.includes('..') || !types[extname(name)])
      throw Error('invalid build manifest')
    const file = join(root, name)
    // Public releases are immutable. Stream large binary assets only on cache misses.
    const stream = publicGate && /\.(?:woff2?|ttf|png|webp)$/.test(name)
    assets.set('/' + name, stream ? { file, size: statSync(file).size } : readFileSync(file))
  }
  assets.set('/', assets.get('/index.html'))
  let count = 0,
    until = 0,
    active = 0
  const server = createServer(
    { requestTimeout: 12000, headersTimeout: 8000, maxHeaderSize: 8192 },
    async (req, res) => {
      let directWorker = false
      const respond = (code, data, content = 'application/json; charset=utf-8', cache = 'no-store') => {
        if (res.destroyed || res.writableEnded) return
        const raw = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
        res.writeHead(code, {
          ...headers,
          ...(directWorker
            ? { 'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src https:" }
            : {}),
          'Cache-Control': cache,
          'Content-Type': content,
          'Content-Length': raw.byteLength,
        })
        res.end(req.method === 'HEAD' ? undefined : raw)
      }
      try {
        const host = publicGate?.host ?? bindAddress + ':' + server.address().port
        const origin = publicGate?.origin ?? 'http://' + host
        if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin))
          return respond(403, { error: 'origin' })
        const route = req.url.split('?')[0]
        const api = route.startsWith('/api/')
        let guest = null
        if (publicGate && api) {
          if (
            req.headers['sec-fetch-site'] &&
            !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])
          )
            return respond(403, { error: 'origin' })
          guest = publicGate.identify(req, res)
          if (!guest) return respond(403, { error: 'origin' })
        }
        if (req.method === 'GET' || req.method === 'HEAD') {
          if (route === '/api/health')
            return respond(200, {
              application: 'q-its',
              version: build.version,
              revision: publicGate ? build.content.slice(0, 12) : build.revision,
              content: build.content,
              model: config ? 'configured' : 'local',
            })
          if (route === '/api/capabilities') {
            const info = {
              model: !!config,
              compiler: compilerPool.available,
              qiskit: compilerPool.second,
              ...cloud.status(),
            }
            return respond(200, guest ? guest.capabilities(info, !!config) : info)
          }
          if (route === '/api/resources')
            return respond(200, { catalog: (await cloud.resources?.()) ?? null })
          if (route.startsWith('/api/jobs/') && /^[a-f0-9]{32}$/.test(route.slice(10)))
            return respond(
              200,
              guest && !guest.owns(route.slice(10)) ? { error: 'missing' } : cloud.get(route.slice(10)),
            )
          const file = assets.get(route)
          if (!file) return respond(404, { error: 'missing' })
          directWorker = /^\/assets\/direct\.worker-[a-zA-Z0-9_-]+\.js$/.test(route)
          const cache = route.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
          const type = types[extname(route)] ?? types['.html']
          if (!Buffer.isBuffer(file)) {
            res.writeHead(200, {
              ...headers,
              'Cache-Control': cache,
              'Content-Type': type,
              'Content-Length': file.size,
            })
            if (req.method === 'HEAD') res.end()
            else await pipeline(createReadStream(file.file), res)
            return
          }
          return respond(200, file, type, cache)
        }
        if (
          req.method !== 'POST' ||
          ![
            '/api/coach',
            '/api/jobs',
            '/api/guide',
            '/api/compile',
            '/api/perform',
            '/api/arrange',
            '/api/prepare',
          ].includes(route)
        )
          return respond(405, { error: 'method' })
        if (
          req.headers.origin !== origin ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
        )
          return respond(403, { error: 'origin' })
        if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
          return respond(415, { error: 'type' })
        const maxSize =
          route === '/api/coach'
            ? 512
            : route === '/api/jobs'
              ? 2048
              : route === '/api/perform'
                ? 30000
                : route === '/api/compile' || route === '/api/arrange'
                  ? 12000
                  : 6800
        if (Number(req.headers['content-length']) > maxSize) return respond(413, { error: 'size' })
        let data = await payload(req, maxSize)
        if (route === '/api/jobs' || route === '/api/perform') {
          if (guest && !guest.known) return respond(200, { error: 'session' })
          return respond(
            200,
            route === '/api/jobs' ? cloud.submit(data, guest) : cloud.perform(data, guest),
          )
        }
        if (route === '/api/prepare') {
          if (!isSketch(data)) return respond(400, { error: 'input' })
          return respond(200, { score: await compilerPool.prepare(data) })
        }
        if (route === '/api/compile') {
          if (!isCompileRequest(data)) return respond(400, { error: 'input' })
          return respond(200, { programs: await compilerPool.run(data.score, data.priority) })
        }
        const guide = route === '/api/guide',
          composer = route === '/api/arrange'
        if (guide) data = resolveQuery(data)
        if (
          composer
            ? !validAsk(data)
            : guide
              ? !data
              : !data || Object.keys(data).length !== 1 || !validReason(data.reason)
        )
          return respond(400, { error: 'reason' })
        const offline = () => (composer ? { idea: null } : guide ? fallback(data) : local(data.reason))
        if (!config || (composer && (isCodeRequest(data.request) || tableInput(data.request))))
          return respond(200, offline())
        if (Date.now() >= until) {
          until = Date.now() + 60000
          count = 0
        }
        if (active >= 2 || count >= maxRequests || (guest && !guest.model()))
          return respond(200, offline())
        count++
        active++
        const trace = []
        const stream = composer && data.mode === 'draft' && req.headers.accept === 'application/x-ndjson'
        const report = stream
          ? (round) => {
              if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify({ round }) + '\n')
            }
          : undefined
        if (stream)
          res.writeHead(200, {
            ...headers,
            'Content-Type': 'application/x-ndjson; charset=utf-8',
            'Cache-Control': 'no-store, no-transform',
            'X-Accel-Buffering': 'no',
          })
        const abort = new AbortController()
        res.on('close', () => {
          if (!res.writableEnded) abort.abort()
        })
        try {
          const result = composer
            ? {
                idea: await arrange(data, {
                  attempts: guest
                    ? req.headers['x-qits-repair'] === '1' && data.mode === 'draft'
                      ? 2
                      : 1
                    : data.mode === 'draft'
                      ? 3
                      : 2,
                  trace,
                  report,
                  reserve: () => {
                    if (!guest) return true
                    if (count >= maxRequests || !guest.model()) return false
                    count++
                    return true
                  },
                  config: guideConfig,
                  transport,
                  signal: abort.signal,
                }),
                ...(trace.length === 1 && trace[0] === 'passed' ? {} : { trace }),
              }
            : guide
              ? await askGuide(data, { config: guideConfig, transport, signal: abort.signal })
              : await followup(data.reason, { config, transport, timeout, signal: abort.signal })
          if (stream) {
            if (!res.destroyed) res.end(JSON.stringify({ result }) + '\n')
          } else respond(200, result)
        } finally {
          active--
        }
      } catch {
        if (res.headersSent) res.destroy()
        else respond(500, { error: 'local-service' })
      }
    },
  )
  server.on('close', () => {
    publicGate?.close()
    cloud.close?.()
    compilerPool.close?.()
  })
  server.keepAliveTimeout = 3000
  return server
}
export async function start({ port = 0, ...opts } = {}) {
  const server = buildServer(opts)
  // Some hosts allocate ephemeral sockets in the range blocked by Fetch.
  // https://fetch.spec.whatwg.org/#port-blocking
  // Bind directly to a high unassigned port for isolated tests. Never
  // silently switch the port of a running preview or an explicit request.
  for (let attempt = 0; ; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        const ready = () => {
          server.off('error', failed)
          resolve()
        }
        const failed = (e) => {
          server.off('listening', ready)
          reject(e)
        }
        server.once('error', failed)
        server.once('listening', ready)
        server.listen(port || randomInt(49152, 65536), bindAddress)
      })
      break
    } catch (err) {
      if (port || attempt >= 15 || !['EADDRINUSE', 'EACCES'].includes(err.code)) throw err
    }
  }
  return { server, url: 'http://' + bindAddress + ':' + server.address().port }
}
export async function close(server) {
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()))
    server.closeAllConnections()
  })
}
