// Public mode sits behind one same-host TLS reverse proxy. The preview never uses its headers.
import { DatabaseSync } from 'node:sqlite'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { join, isAbsolute } from 'node:path'
import { mkdirSync } from 'node:fs'

export function publicSettings(env = process.env) {
  const origin = env.QITS_PUBLIC_ORIGIN
  const home = env.QITS_PUBLIC_STATE
  const url = new URL(origin)
  if (
    url.protocol !== 'https:' ||
    origin !== url.origin ||
    !url.hostname.includes('.') ||
    url.port ||
    isIP(url.hostname) ||
    !home ||
    !isAbsolute(home)
  ) {
    throw Error('公网模式需要唯一的 HTTPS 域名和独立的绝对状态目录')
  }
  const limit = (name, fallback, max) => {
    const value = String(env['QITS_PUBLIC_' + name] ?? fallback)
    if (!/^(0|[1-9]\d*)$/.test(value) || Number(value) > max) throw Error('Invalid limit ' + name)
    return Number(value)
  }
  // [site, browser, shared network]. Zero closes a capability.
  const caps = {}
  for (const [key, total, guest, max] of [
    ['model', 120, 12, 2400],
    ['sim', 24, 4, 192],
    ['shots', 2048, 512, 262144],
    ['jobs', 4, 1, 128],
  ]) {
    const name = key.toUpperCase()
    const site = limit(name, total, max)
    const each = limit(name + '_GUEST', guest, max)
    const network = limit(name + '_NETWORK', Math.min(max, each * 3), max)
    caps[key] = [site, each, network]
  }
  return { origin, home, caps }
}

const cookieName = '__Host-qits'
const day = (now) => new Date(now + 8 * 3600000).toISOString().slice(0, 10)
const networkOf = (ip) => {
  if (isIP(ip) === 4) return ip
  if (isIP(ip) !== 6 || ip.includes('%')) return null
  // Treat IPv6 privacy addresses on one /64 as a shared network.
  const norm = new URL('https://[' + ip + ']').hostname.slice(1, -1)
  const [start, end] = norm.split('::')
  const left = start ? start.split(':') : []
  const right = end ? end.split(':') : []
  return [...left, ...Array(8 - left.length - right.length).fill('0'), ...right].slice(0, 4).join(':')
}
export function publicAccess({ origin, home, caps }, now = Date.now) {
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(home, 'visitors.sqlite'))
  db.exec('PRAGMA busy_timeout=1500; PRAGMA synchronous=FULL')
  db.exec(
    'CREATE TABLE IF NOT EXISTS internal (id INTEGER PRIMARY KEY, value TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS uses (day TEXT, who TEXT, kind TEXT, used INTEGER NOT NULL, PRIMARY KEY(day,who,kind));' +
      'CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, who TEXT NOT NULL, day TEXT NOT NULL)',
  )
  db.prepare('INSERT OR IGNORE INTO internal VALUES(1,?)').run(randomBytes(32).toString('hex'))
  const secret = db.prepare('SELECT value FROM internal WHERE id=1').get().value
  if (!/^[0-9a-f]{64}$/.test(secret)) throw Error('Invalid public ledger')
  const hash = (value) => createHmac('sha256', secret).update(value).digest('hex')
  const check = db.prepare('SELECT used FROM uses WHERE day=? AND who=? AND kind=?')
  const charge = db.prepare(
    'INSERT INTO uses VALUES (?,?,?,?) ON CONFLICT(day,who,kind) DO UPDATE SET used=used+excluded.used',
  )
  const bind = db.prepare('INSERT INTO tickets VALUES (?,?,?)')
  const owner = db.prepare('SELECT who FROM tickets WHERE id=?')
  let cleaned = ''
  const host = new URL(origin).host
  function identify(req, res) {
    const h = req.headers
    const ip = h['x-real-ip']
    if (
      h.host !== host ||
      h['x-forwarded-proto'] !== 'https' ||
      typeof ip !== 'string' ||
      (h.origin && h.origin !== origin)
    )
      return null
    const network = networkOf(ip)
    if (!network) return null
    const raw =
      h.cookie
        ?.split(';')
        .map((x) => x.trim())
        .find((x) => x.startsWith(cookieName + '='))
        ?.slice(cookieName.length + 1) ?? ''
    const known =
      /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(raw) &&
      timingSafeEqual(Buffer.from(raw.slice(65)), Buffer.from(hash('sign/' + raw.slice(0, 64))))
    const token = known ? raw.slice(0, 64) : randomBytes(32).toString('hex')
    if (
      !known &&
      ['/api/capabilities', '/api/coach', '/api/arrange', '/api/guide'].includes(req.url.split('?')[0])
    )
      res.setHeader(
        'Set-Cookie',
        cookieName +
          '=' +
          token +
          '.' +
          hash('sign/' + token) +
          '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000',
      )
    const visitor = hash('visitor/' + token)
    const who = (d) => ['*', visitor, hash('network/' + d + '/' + network)]
    const remaining = (kind, d) =>
      Math.max(
        0,
        Math.min(...who(d).map((user, i) => caps[kind][i] - (check.get(d, user, kind)?.used ?? 0))),
      )
    function reserve(cost, id) {
      const today = day(now())
      db.exec('BEGIN IMMEDIATE')
      try {
        if (today !== cleaned) {
          db.prepare('DELETE FROM uses WHERE day < ?').run(day(now() - 2 * 86400000))
          db.prepare('DELETE FROM tickets WHERE day < ?').run(day(now() - 30 * 86400000))
        }
        if ((id && owner.get(id)) || Object.entries(cost).some(([k, n]) => remaining(k, today) < n)) {
          db.exec('ROLLBACK')
          return false
        }
        for (const [k, n] of Object.entries(cost))
          for (const user of who(today)) charge.run(today, user, k, n)
        if (id) bind.run(id, visitor, today)
        db.exec('COMMIT')
        cleaned = today
        return true
      } catch {
        db.exec('ROLLBACK')
        return false
      }
    }
    return {
      known,
      owns: (id) => known && owner.get(id)?.who === visitor,
      model: () => reserve({ model: 1 }),
      admit: (job) =>
        known &&
        reserve(job.backend === 'tianyan176' ? { shots: job.shots, jobs: 1 } : { sim: 1 }, job.id),
      capabilities(status, configured) {
        const d = day(now())
        const jobs = remaining('jobs', d)
        const shots = jobs ? remaining('shots', d) : 0
        const left = configured ? remaining('model', d) : 0
        const ceiling = Math.min(status.ceiling, ...caps.shots)
        return {
          ...status,
          public: true,
          model: left > 0,
          shared: configured,
          modelLeft: left,
          cloud: status.cloud,
          hardware: status.hardware && ceiling > 0 && Math.min(...caps.jobs) > 0,
          ceiling,
          remaining: status.hardware ? Math.min(status.remaining, shots) : 0,
          simLeft: status.cloud ? Math.min(status.simLeft, remaining('sim', d)) : 0,
          jobsLeft: status.hardware ? jobs : 0,
        }
      },
    }
  }
  return { origin, host, identify, close: () => db.close() }
}
