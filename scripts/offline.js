// The generated allowlist contains public files only. An older install stays
// active until every entry in the new cache has been verified and stored.
async function reusable(cache, path, expected) {
  if (!cache || !path.startsWith('/assets/')) return
  try {
    const hit = await cache.match(path)
    if (
      !hit ||
      hit.status !== 200 ||
      hit.redirected ||
      hit.type !== 'basic' ||
      hit.url !== new URL(path, self.location.origin).href ||
      hit.headers.get('x-content-type-options') !== 'nosniff' ||
      !hit.headers.get('content-security-policy')
    )
      return
    if (
      path.startsWith('/assets/direct.worker-') &&
      !hit.headers.get('content-security-policy').includes('connect-src https:')
    )
      return
    const bytes = await hit.clone().arrayBuffer()
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    if (btoa(String.fromCharCode(...digest)) === expected) return hit
  } catch {
    // A missing or unreadable old entry can be obtained from the network.
  }
}

async function installCore() {
  const existing = await caches.keys()
  const names = existing.filter((k) => /^qits-assets-[a-f0-9]{64}$/.test(k) && k !== CACHE)
  const prior = names.length ? await caches.open(names.at(-1)) : null
  const next = await caches.open(CACHE)
  let cursor = 0,
    failure
  async function download() {
    while (!failure && cursor < FILES.length) {
      const i = cursor++,
        path = FILES[i]
      try {
        let response = await reusable(prior, path, INTEGRITY[i])
        if (!response) {
          for (const attempt of [0, 1]) {
            try {
              response = await fetch(path, {
                credentials: 'omit',
                redirect: 'error',
                integrity: 'sha256-' + INTEGRITY[i],
                cache: !attempt && path.startsWith('/assets/') ? 'default' : 'reload',
                signal: AbortSignal.timeout(20000),
              })
              if (response.status !== 200) throw Error('Missing core resource')
              break
            } catch (error) {
              if (attempt || failure) throw error
              await new Promise((resume) => setTimeout(resume, 900))
            }
          }
        }
        await next.put(path, response)
      } catch (error) {
        failure = error
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, download))
  if (failure) {
    if (!existing.includes(CACHE)) await caches.delete(CACHE)
    throw failure
  }
  // Retain previously used font subsets without requesting the rest.
  if (prior) {
    let used
    try {
      used = new Set((await prior.keys()).map((r) => new URL(r.url).pathname))
    } catch {
      used = new Set()
    }
    for (const [i, path] of OPTIONAL.entries()) {
      if (!used.has(path)) continue
      const hit = await reusable(prior, path, INTEGRITY[FILES.length + i])
      if (hit) await next.put(path, hit).catch(() => {})
    }
  }
  await self.skipWaiting()
}
self.addEventListener('install', (event) => event.waitUntil(installCore()))
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('qits-assets-') && name !== CACHE) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (OPTIONAL.includes(url.pathname) && req.destination === 'font' && !url.search) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE)
        const cached = await cache.match(url.pathname)
        if (cached) return cached
        const reply = await fetch(req)
        if (
          reply.status === 200 &&
          !reply.redirected &&
          reply.headers.get('content-type')?.startsWith('font/woff2')
        ) {
          try {
            await cache.put(url.pathname, reply.clone())
          } catch {
            /* optional system fallback */
          }
        }
        return reply
      })(),
    )
    return
  }
  if (!FILES.includes(url.pathname)) return
  event.respondWith(
    (async () => {
      if (req.mode === 'navigate' && ['/', '/index.html'].includes(url.pathname)) {
        try {
          const r = await fetch(req, { signal: AbortSignal.timeout(4500) })
          if (r.ok) return r
        } catch {
          /* page already installed */
        }
      }
      const cache = await caches.open(CACHE)
      return (await cache.match(url.pathname)) || fetch(req)
    })(),
  )
})

// Check the controlling worker, rather than treating the existence of an
// installing worker or a cache from a previous release as proof of readiness.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'qits-cache-check' || !event.ports[0]) return
  const port = event.ports[0]
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE)
        const paths = new Set((await cache.keys()).map((request) => new URL(request.url).pathname))
        port.postMessage({
          current: FILES.includes(event.data.entry),
          planned: FILES.length,
          present: FILES.filter((path) => paths.has(path)).length,
          content: CACHE.slice('qits-assets-'.length),
        })
      } catch {
        port.postMessage(null)
      }
    })(),
  )
})
