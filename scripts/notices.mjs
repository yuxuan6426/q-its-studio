import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const text = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trimEnd()
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function collect() {
  const lock = JSON.parse(text('package-lock.json'))
  const deps = Object.entries(lock.packages).filter(([key, v]) => key && !v.dev)
  const output = [
    'Q-ITS third-party software notices',
    'Versions and terms from the locked production dependency tree.',
  ]
  for (const [path, meta] of deps) {
    const pkg = JSON.parse(text(join(path, 'package.json')))
    if (pkg.version !== meta.version) throw Error('Version mismatch in ' + path)
    const license = text(join(path, 'LICENSE'))
    if (!license || !meta.integrity) throw Error('Unverified package ' + path)
    output.push('--- ' + pkg.name + ' ' + pkg.version + ' (' + meta.license + ') ---', license)
  }
  const fonts = JSON.parse(text('third_party/font-notices.json'))
  if (fonts.length !== 20) throw Error('KaTeX font inventory changed')
  const names = new Set()
  for (const font of fonts) {
    if (font.sha256 !== sha(readFileSync(font.path))) throw Error('Verify new font license: ' + font.path)
    names.add(font.license.join('\n'))
  }
  output.push('--- KaTeX fonts ---', ...names, text('third_party/OFL-1.1.txt'))
  return output.join('\n\n') + '\n'
}
export function verify() {
  const notices = collect()
  if (text('third_party/LICENSES.txt') !== notices.trimEnd())
    throw Error('Run npm run notices and check the notices for changed dependencies.')
  return text('NOTICE') + '\n\n' + text('LICENSE') + '\n\n' + notices
}
if (process.argv.includes('--write')) writeFileSync('third_party/LICENSES.txt', collect())
