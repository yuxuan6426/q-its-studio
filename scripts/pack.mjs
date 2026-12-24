import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { datasetHash } from '../src/domain/physics.ts'
import { pocketTemplate } from './pocket.ts'
import { verify } from './notices.mjs'
writeFileSync('dist/LICENSES.txt', verify())
writeFileSync('dist/pocket.txt', await pocketTemplate())
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const archive = readFileSync('src/content/runs.json')
if (hash(archive) !== datasetHash) throw Error('Unexpected archive digest')
copyFileSync('src/content/runs.json', 'dist/runs.json')
const assets = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) =>
    join(f.parentPath, f.name)
      .replaceAll('\\', '/')
      .replace(/^dist\//, ''),
  )
  .filter((f) => !['build.json', 'sw.js'].includes(f))
  .sort()
const digest = createHash('sha256')
for (const name of assets) {
  digest.update(name)
  digest.update(readFileSync(join('dist', name)))
}
const sw = readFileSync('scripts/offline.js', 'utf8')
// Fontsource's Chinese families contain more than 200 subsets. Only fetch those in use.
const optional = assets
  .filter((k) => /^assets\/noto-(sans|serif)-sc-.*\.woff2$/.test(k))
  .map((k) => '/' + k)
const cacheList = [
  '/',
  ...assets
    .filter((k) => !/\.(ttf|woff)$/.test(k))
    .map((k) => '/' + k)
    .filter((k) => !optional.includes(k)),
]

const integrity = [...cacheList, ...optional].map((path) =>
  createHash('sha256')
    .update(readFileSync(join('dist', path === '/' ? 'index.html' : path.slice(1))))
    .digest('base64'),
)
digest.update(JSON.stringify([cacheList, optional, integrity]))
digest.update(sw)
const content = digest.digest('hex')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
let revision = 'workspace'
try {
  const git = (...args) =>
    execFileSync('git', args, { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim()
  const head = git('rev-parse', '--verify', 'HEAD')
  if (/^[a-f0-9]{40}$/.test(head))
    revision = head + (git('status', '--porcelain', '--untracked-files=no') ? '-modified' : '')
} catch {
  /* A source tree can be built without Git. */
}
const meta = { version, revision, content, assets }
writeFileSync('dist/build.json', JSON.stringify(meta))
writeFileSync(
  'dist/sw.js',
  'const CACHE=' +
    JSON.stringify('qits-assets-' + content) +
    ';\nconst FILES=' +
    JSON.stringify(cacheList) +
    ';\nconst OPTIONAL=' +
    JSON.stringify(optional) +
    ';\nconst INTEGRITY=' +
    JSON.stringify(integrity) +
    ';\n' +
    sw,
)
console.log('Q-ITS · ' + assets.length + ' files · ' + content.slice(0, 12))
