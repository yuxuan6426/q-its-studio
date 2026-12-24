import { readFileSync, statSync } from 'node:fs'
import { readPocketHTML } from '../src/pocket/file.ts'
import { replay } from './replay.mjs'

try {
  const file = process.argv[2]
  if (!file || !statSync(file).isFile() || statSync(file).size > 4 * 1024 * 1024) throw Error()
  const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  if (/^<!doctype html>/i.test(raw)) {
    const source = readPocketHTML(raw).data
    const items = source.format === 'qits.sheets.1' ? source.records : [source]
    const checked = items.map((x) => replay(x).join('\n'))
    console.log('仅复算离线页内的实验数据，未运行或认证网页脚本。\n复算一致 · ' + checked.join('\n'))
  } else console.log('复算一致 · ' + replay(JSON.parse(raw)).join('\n'))
} catch {
  console.error('无法确认一致性，请提供本版直接导出的 JSON 或随身实验 HTML 文件。')
  process.exitCode = 1
}
