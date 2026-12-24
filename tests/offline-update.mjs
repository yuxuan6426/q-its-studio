// Compare a genuine earlier cache (optional CLI argument) with the built client.
// Only a temporary loopback fixture is exposed, and no model or cloud API is involved.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { chromium, expect } from './playwright-runtime.mjs'
import assert from 'node:assert/strict'

const source = resolve(process.argv[2] || 'dist')
const unpack = (folder) => {
  const script = readFileSync(join(folder, 'sw.js'), 'utf8')
  const manifest = JSON.parse(readFileSync(join(folder, 'build.json')))
  const [key, files, fonts] = script
    .split('\n')
    .slice(0, 3)
    .map((x) => JSON.parse(x.slice(x.indexOf('=') + 1, -1)))
  assert.equal(key, 'qits-assets-' + manifest.content)
  for (const path of [...files, ...fonts]) {
    assert.ok(
      path === '/' ||
        (/^\/(?:assets\/)?[\w.-]+$/.test(path) &&
          !path.includes('..') &&
          manifest.assets.includes(path.slice(1))),
    )
  }
  return { files, fonts, key, manifest, folder, script }
}
const before = unpack(source),
  after = unpack('dist')
const initialKey = before.key === after.key ? 'qits-assets-' + '1'.repeat(64) : before.key
const file = (version, path) =>
  readFileSync(join(version.folder, path === '/' ? 'index.html' : path.slice(1)))
const stable = after.files.filter(
  (path) =>
    path.startsWith('/assets/') &&
    before.files.includes(path) &&
    file(before, path).equals(file(after, path)),
)
const single = after.fonts.find((path) => before.fonts.includes(path))
assert.ok(stable.length > 4 && single)
const expired = stable.find((path) => path.endsWith('.woff2'))
assert.ok(expired)
const hash = (b) => createHash('sha256').update(b).digest('hex')
let setup = true,
  broken = false
const network = []
const http = createServer((req, res) => {
  const path = req.url
  if (req.method !== 'GET') {
    res.writeHead(405)
    res.end()
    return
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src https: 'self'")
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (path === '/fixture') {
    res.setHeader('Content-Type', 'text/html')
    return res.end('<!doctype html><title>Offline cache regression</title>')
  }
  if (path === '/sw.js') {
    res.setHeader('Content-Type', 'text/javascript')
    return res.end(after.script)
  }
  const version = setup ? before : after
  if (!version.files.includes(path) && !version.fonts.includes(path)) {
    res.writeHead(404)
    return res.end()
  }
  if (!setup) network.push(path)
  if ((path === expired && setup) || (path === '/' && broken)) return res.end('outdated')
  res.end(file(version, path))
})
await new Promise((ok) => http.listen(0, '127.0.0.1', ok))
const browser = await chromium.launch({ headless: true })
try {
  for (const fail of [true, false]) {
    setup = true
    broken = fail
    network.length = 0
    const ctx = await browser.newContext()
    try {
      const page = await ctx.newPage()
      await page.goto('http://127.0.0.1:' + http.address().port + '/fixture')
      await page.evaluate(
        async ({ initialKey, files }) => {
          const old = await caches.open(initialKey)
          await old.addAll(files)
          await old.put('/private-fixture', new Response('not part of client'))
        },
        { initialKey, files: [...before.files, single] },
      )
      setup = false
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.register('/sw.js')
        const worker = reg.installing ?? reg.waiting ?? reg.active
        window.finished = worker?.state
        worker?.addEventListener('statechange', () => {
          window.finished = worker.state
        })
      })
      await expect
        .poll(() => page.evaluate(() => window.finished), { timeout: 35000 })
        .toBe(fail ? 'redundant' : 'activated')
      const state = await page.evaluate(
        async ({ target, expired, single }) => {
          const names = await caches.keys()
          const cache = await caches.open(target)
          const paths = (await cache.keys()).map((r) => new URL(r.url).pathname)
          const oldIndex = await cache.match('/')
          const copy = await cache.match(expired)
          const digest = await crypto.subtle.digest('SHA-256', await copy.arrayBuffer())
          return {
            names,
            paths,
            validIndex: oldIndex?.ok,
            retained: !!(await cache.match(single)),
            digest: Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join(''),
          }
        },
        { target: fail ? initialKey : after.key, expired, single },
      )
      if (fail) {
        assert.deepEqual(state.names, [initialKey])
        assert.ok(state.validIndex)
        assert.equal(network.filter((path) => path === '/').length, 2)
        continue
      }
      assert.deepEqual(state.names, [after.key])
      assert.equal(state.digest, hash(file(after, expired)))
      assert.ok(state.retained && state.validIndex)
      assert.deepEqual(state.paths.sort(), [...after.files, single].sort())
      const expected = after.files.filter((k) => !stable.includes(k) || k === expired)
      assert.deepEqual(network.slice().sort(), expected.slice().sort())
      const bytes = (list) => list.reduce((n, path) => n + file(after, path).length, 0)
      console.log(
        JSON.stringify({
          from: before.manifest.content,
          to: after.manifest.content,
          core: after.files.length,
          fetched: network.length,
          reused: stable.length - 1,
          totalBytes: bytes(after.files),
          requestedBytes: bytes(network),
          retainedVerifiedFont: true,
          corruptedEntryRefetched: true,
          invalidInstallKeptOldCache: true,
          unlistedEntriesCopied: false,
        }),
      )
    } finally {
      await ctx.close()
    }
  }
} finally {
  await browser.close()
  http.closeAllConnections()
  await new Promise((ok) => http.close(ok))
}
