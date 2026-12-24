import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pocketTemplate } from './pocket.ts'
import type { Plugin } from 'vite'

// The developer server is self-contained and always uses the local tutor.
// The production server separately verifies the archive and license inventory.
export function devResources(): Plugin {
  return {
    name: 'qits-local-resources',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0]
        if (pathname === '/api/coach') {
          res.setHeader('Content-Type', 'application/json')
          res.end('{"source":"local"}')
          return
        }
        if (pathname === '/pocket.txt') {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          void pocketTemplate()
            .then((text) => res.end(text))
            .catch(next)
          return
        }
        if (pathname === '/runs.json') {
          res.setHeader('Content-Type', 'application/json')
          res.end(readFileSync(resolve('src/content/runs.json')))
          return
        }
        if (pathname === '/LICENSES.txt') {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          const files = ['NOTICE', 'LICENSE', 'third_party/LICENSES.txt']
          res.end(files.map((k) => readFileSync(resolve(k), 'utf8').trimEnd()).join('\n\n') + '\n')
          return
        }
        next()
      })
    },
  }
}
