import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'
const root = fileURLToPath(new URL('../', import.meta.url))
const expected = readFileSync(join(root, 'SHA256SUMS'), 'utf8')
const items = readdirSync(root, { recursive: true, withFileTypes: true })
if (items.some((entry) => !entry.isDirectory() && !entry.isFile()))
  throw Error('Unexpected file type in release')
const hashes = items
  .filter((f) => f.isFile())
  .map((f) => relative(root, join(f.parentPath, f.name)).replaceAll('\\', '/'))
  .filter((n) => n !== 'SHA256SUMS')
  .sort()
  .map(
    (n) =>
      createHash('sha256')
        .update(readFileSync(join(root, n)))
        .digest('hex') +
      '  ' +
      n +
      '\n',
  )
  .join('')
if (hashes !== expected) throw Error('Release contents have changed')
console.log('Q-ITS release verified: ' + createHash('sha256').update(hashes).digest('hex').slice(0, 16))
