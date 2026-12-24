// Isolated HTTPS exercise for a TLS terminator and an independent provider on loopback.
import { createServer } from 'node:https'
import { request, createServer as httpServer } from 'node:http'
import { connect } from 'node:net'
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, rmSync, mkdtempSync, realpathSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { X509Certificate, createHash } from 'node:crypto'
import { start, close } from '../server/app.mjs'
import { publicSettings, publicAccess } from '../server/public.mjs'

export async function localTLS({ options, provider, inspect = () => {} }) {
  const base = realpathSync(tmpdir()),
    root = mkdtempSync(join(base, 'qits-loopback-'))
  const remove = () => {
    if (
      realpathSync(root) !== root ||
      dirname(root) !== base ||
      !basename(root).startsWith('qits-loopback-')
    )
      throw Error('wrong temporary path')
    rmSync(root, { recursive: true, maxRetries: 4 })
  }
  let api, proxy, router
  try {
    const key = join(root, 'key.pem'),
      cert = join(root, 'cert.pem')
    const ini = join(root, 'request.cnf')
    writeFileSync(
      ini,
      '[req]' +
        String.fromCharCode(10) +
        'distinguished_name=dn' +
        String.fromCharCode(10) +
        '[dn]' +
        String.fromCharCode(10),
    )
    execFileSync(
      'openssl',
      [
        'req',
        '-config',
        ini,
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=qits.example.test',
        '-addext',
        'subjectAltName=DNS:qits.example.test,DNS:models.example.test',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'pipe', windowsHide: true },
    )
    const tls = { key: readFileSync(key), cert: readFileSync(cert) }
    const spki = new X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' })
    const pin = createHash('sha256').update(spki).digest('base64')
    let origin, model
    proxy = createServer(tls, async (req, res) => {
      try {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const body = Buffer.concat(chunks)
        if ('https://' + req.headers.host === model && provider)
          return await provider({ req, res, body, origin, model })
        if ('https://' + req.headers.host !== origin || !api) {
          res.writeHead(400)
          res.end()
          return
        }
        inspect(req, body)
        const upstream = request(
          {
            hostname: '127.0.0.1',
            port: api.server.address().port,
            path: req.url,
            method: req.method,
            headers: {
              ...req.headers,
              host: new URL(origin).host,
              'x-forwarded-proto': 'https',
              'x-real-ip': req.socket.remoteAddress,
            },
          },
          (reply) => {
            res.writeHead(reply.statusCode, reply.headers)
            reply.pipe(res)
          },
        )
        upstream.on('error', () => {
          if (!res.headersSent) res.writeHead(502)
          res.end()
        })
        res.on('close', () => {
          if (!res.writableEnded) upstream.destroy()
        })
        upstream.end(body)
      } catch {
        res.writeHead(500)
        res.end()
      }
    })
    await new Promise((resolve, reject) => {
      proxy.once('error', reject)
      proxy.listen(0, '127.0.0.1', resolve)
    })
    origin = 'https://qits.example.test:' + proxy.address().port
    model = 'https://models.example.test:' + proxy.address().port
    // Route exactly the two test names to the local listener. No test DNS or external service.
    router = httpServer((_, res) => {
      res.writeHead(403)
      res.end()
    })
    router.on('connect', (req, socket, head) => {
      if (![origin, model].includes('https://' + req.url)) {
        socket.destroy()
        return
      }
      const peer = connect(proxy.address().port, '127.0.0.1', () => {
        socket.write('HTTP/1.1 200 Connection Established' + String.fromCharCode(13, 10, 13, 10))
        if (head.length) peer.write(head)
        peer.pipe(socket)
        socket.pipe(peer)
      })
      socket.on('error', () => peer.destroy())
      peer.on('error', () => socket.destroy())
      socket.on('close', () => peer.destroy())
      peer.on('close', () => socket.destroy())
    })
    await new Promise((resolve, reject) => {
      router.once('error', reject)
      router.listen(0, '127.0.0.1', resolve)
    })
    const policy = publicSettings({
      QITS_PUBLIC_ORIGIN: 'https://qits.example.test',
      QITS_PUBLIC_STATE: root,
    })
    api = await start({ ...options(root), publicGate: publicAccess({ ...policy, origin }) })
    return {
      origin,
      model,
      args: [
        '--proxy-server=http://127.0.0.1:' + router.address().port,
        '--ignore-certificate-errors-spki-list=' + pin,
      ],
      async close() {
        await close(router)
        await close(proxy)
        await close(api.server)
        remove()
      },
    }
  } catch (e) {
    if (router?.listening) await close(router)
    if (proxy?.listening) await close(proxy)
    if (api) await close(api.server)
    remove()
    throw e
  }
}
