// Local preview of the static project page. No model, device or environment API.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join, extname } from 'node:path'

const port = Number(process.argv[2] || 43219)
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error('Expected a loopback port between 1024 and 65535.')
const host = '127.0.0.1'
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}
const paths = new Set([
  'index.html',
  'app.js',
  'experiment.js',
  'styles.css',
  'llms.txt',
  'assets/qits.svg',
  'assets/studio.png',
  'assets/duet.png',
  'assets/notebook.png',
  'assets/flow.svg',
  'assets/flow.en.svg',
  'assets/flow.dark.svg',
  'assets/flow.en.dark.svg',
])
const serve = createServer((req, res) => {
  const reply = (code, body = '') => {
    res.writeHead(code)
    res.end(body)
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  )
  if (req.headers.host !== host + ':' + port) return reply(400)
  if (!['HEAD', 'GET'].includes(req.method)) return reply(405)
  const path = req.url.split('?')[0].replace(/^\/(?:q-its-studio\/)?/, '') || 'index.html'
  if (!paths.has(path)) return reply(404)
  try {
    const data = readFileSync(join(import.meta.dirname, path))
    res.setHeader('Content-Type', types[extname(path)])
    res.setHeader('Content-Length', data.length)
    reply(200, req.method === 'GET' ? data : '')
  } catch {
    return reply(500)
  }
})
serve.listen(port, host, () => console.log('Q-ITS Pages · http://' + host + ':' + port + '/'))
