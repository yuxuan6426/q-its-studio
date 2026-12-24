import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'

// Only include the built client, transitive server imports and explicit operational files.
const files = new Map()
const sha = (data) => createHash('sha256').update(data).digest('hex')
const values = Object.entries(process.env)
  .filter(([k, v]) => /key|credential|secret|token|password/i.test(k) && v.length >= 14)
  .map(([, v]) => Buffer.from(v))
function add(name, override) {
  if (!/^[a-zA-Z0-9_-][a-zA-Z0-9._/-]*$/.test(name) || name.includes('..') || !lstatSync(name).isFile())
    throw Error('Unexpected input')
  const data = override ?? readFileSync(name)
  if (
    values.some((v) => data.includes(v)) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{28,}|[a-z]:[/\\](?:Users|Bots)[/\\]/i.test(
      data.toString('latin1'),
    )
  )
    throw Error('Sensitive release entry: ' + name)
  files.set(name, data)
}
function visit(name) {
  if (files.has(name)) return
  if (!/^(?:server|src)\/[\w./-]+\.(?:mjs|ts|json)$/.test(name))
    throw Error('Unexpected server dependency ' + name)
  add(name)
  if (name.endsWith('.json')) return
  for (const { fileName: dep } of ts.preProcessFile(files.get(name).toString('utf8'), true, true)
    .importedFiles) {
    if (dep.startsWith('node:')) continue
    if (!dep.startsWith('.')) throw Error('Unexpected runtime dependency ' + dep)
    visit(posix.join(posix.dirname(name), dep))
  }
}
visit('server/start.mjs')
for (const file of [
  'LICENSE',
  'NOTICE',
  'environment.yml',
  'third_party/OFL-1.1.txt',
  'third_party/font-notices.json',
  'tools/tianyan_bridge.py',
  'tools/compile_score.py',
  'tools/requirements-cloud.txt',
  'tools/requirements-compiler.txt',
  'deploy/public.env.example',
  'deploy/nginx-http.conf',
  'deploy/nginx-site.conf',
  'deploy/qits.service',
  'deploy/runtime.sh',
  'deploy/verify.mjs',
  'deploy/README.md',
])
  add(file)
const credits = readFileSync('THIRD_PARTY_NOTICES.md', 'utf8')
  .replaceAll('third_party/LICENSES.txt', 'dist/LICENSES.txt')
  .replace(
    /\[([^\]]+)\]\(((?:src|tests|scripts|docs)\/[^)]+|package-lock.json)\)/g,
    '$1 (repository path $2)',
  )
add('THIRD_PARTY_NOTICES.md', Buffer.from(credits))
const build = JSON.parse(readFileSync('dist/build.json', 'utf8'))
if (!/^[a-f0-9]{64}$/.test(build.content)) throw Error('No product hash')
for (const file of [...build.assets, 'sw.js']) {
  if (!/^(?:assets\/)?[\w.-]+\.(html|js|json|txt|woff2?|ttf|css|svg|png|webp)$/.test(file))
    throw Error('Unexpected client output')
  add('dist/' + file)
}
add('dist/build.json', Buffer.from(JSON.stringify({ ...build, revision: build.content.slice(0, 12) })))
const hashes = [...files.keys()]
  .sort()
  .map((name) => sha(files.get(name)) + '  ' + name + '\n')
  .join('')
const release = sha(hashes).slice(0, 16)
const parent = resolve('../deploy/releases')
const destination = join(parent, release)
if (!existsSync(destination)) {
  mkdirSync(parent, { recursive: true })
  mkdirSync(destination)
  for (const [name, data] of files) {
    const p = join(destination, name)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, data, { flag: 'wx' })
  }
  writeFileSync(join(destination, 'SHA256SUMS'), hashes, { flag: 'wx' })
}
if (readFileSync(join(destination, 'SHA256SUMS'), 'utf8') !== hashes)
  throw Error('A different release already occupies this path')
execFileSync(process.execPath, ['deploy/verify.mjs'], { cwd: destination, stdio: 'inherit' })
console.log(
  JSON.stringify({
    directory: destination,
    release,
    content: build.content,
    files: files.size,
    bytes: [...files.values()].reduce((s, d) => s + d.length, 0),
  }),
)
