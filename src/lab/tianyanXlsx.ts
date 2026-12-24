import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js/index-native.js'
import { rawTable } from './recovery.ts'

// Deliberately limited to the unedited Tianyan statusResult export.
// Never execute workbook code, resolve external references, or recover
// integers from the rounded or corrected probabilities on graphResult.
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rel = 'http://schemas.openxmlformats.org/package/2006/relationships'
const KiB = 1024
class SheetIssue extends Error {}
function guard(
  value: unknown,
  why = '工作簿结构不符。请使用天衍任务详情中直接下载的原始 XLSX。',
): asserts value {
  if (!value) throw new SheetIssue(why)
}
async function readXML(
  files: Map<string, FileEntry>,
  path: string,
  limit: number,
  tag: string,
  ns = main,
) {
  const entry = files.get('xl/' + path)
  guard(entry && entry.uncompressedSize > 0 && entry.uncompressedSize <= limit)
  // Bound emitted bytes independently of the directory metadata.
  const buffer = new Uint8Array(entry.uncompressedSize)
  let offset = 0
  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      guard(offset + chunk.byteLength <= buffer.length)
      buffer.set(chunk, offset)
      offset += chunk.byteLength
    },
  })
  await entry.getData(sink, {
    useWebWorkers: false,
    useCompressionStream: true,
    checkCrc32: true,
    checkOverlappingEntry: true,
    strictness: 'strict',
  })
  guard(offset === buffer.length)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  guard(!/<!|<\?(?!xml\s)|<[^>]*\bxlink:/i.test(text))
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const root = doc.documentElement
  guard(
    root.localName === tag &&
      root.namespaceURI === ns &&
      !doc.doctype &&
      doc.getElementsByTagName('parsererror').length === 0,
  )
  guard(!root.getElementsByTagNameNS('*', 'f').length, '不接受含公式的读数。请重新下载未编辑的原始表格。')
  return root
}
function children(parent: Element, tag: string) {
  const list = Array.from(parent.children)
  guard(list.every((t) => t.namespaceURI === main && t.localName === tag))
  return list
}
function unique(parent: Element, tag: string) {
  const matches = Array.from(parent.children).filter(
    (t) => t.namespaceURI === main && t.localName === tag,
  )
  guard(matches.length === 1)
  return matches[0]
}

export async function readWorkbook(file: Blob) {
  guard(file.size > 0 && file.size <= 2 * 1024 * KiB, '请选择 2 MB 以内的天衍原始工作簿。')
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false, strictness: 'strict' })
  let rows: string[][]
  try {
    const files = new Map<string, FileEntry>()
    let count = 0,
      size = 0
    for await (const part of reader.getEntriesGenerator()) {
      guard(++count <= 48 && !part.encrypted && part.filename.length < 180)
      const name = part.filename
      guard(
        !name.includes('..') &&
          !name.includes('\\') &&
          !name.startsWith('/') &&
          !/\.bin$|externalLinks|macrosheets/i.test(name),
      )
      if (part.directory) continue
      size += part.uncompressedSize
      guard([0, 8].includes(part.compressionMethod) && size <= 6 * 1024 * KiB && !files.has(name))
      files.set(name, part)
    }
    const book = await readXML(files, 'workbook.xml', 32 * KiB, 'workbook')
    const sheets = children(unique(book, 'sheets'), 'sheet')
    const ids = sheets.filter((s) => s.getAttribute('name') === 'statusResult')
    guard(
      ids.length === 1 && ids[0] === sheets[0],
      '第一张表应为 statusResult 逐次读数。概率表不能代替原始计数。',
    )
    const id = ids[0].getAttributeNS(office, 'id')
    guard(id)
    const wb = await readXML(files, '_rels/workbook.xml.rels', 32 * KiB, 'Relationships', rel)
    const links = Array.from(wb.children)
    guard(
      links.every(
        (t) => t.namespaceURI === rel && t.localName === 'Relationship' && !t.hasAttribute('TargetMode'),
      ),
    )
    const sheet = links.filter((l) => l.getAttribute('Id') === id)
    guard(
      sheet.length === 1 &&
        sheet[0].getAttribute('Type') === office + '/worksheet' &&
        sheet[0].getAttribute('Target') === 'worksheets/sheet1.xml',
    )
    const strings = links.filter((t) => t.getAttribute('Type') === office + '/sharedStrings')
    guard(strings.length === 1 && strings[0].getAttribute('Target') === 'sharedStrings.xml')
    const sst = await readXML(files, 'sharedStrings.xml', 256 * KiB, 'sst')
    const items = children(sst, 'si').map((si) => {
      const t = unique(si, 't')
      guard(si.children.length === 1 && t.children.length === 0)
      return t.textContent
    })
    guard(items.length <= 5000)
    const table = await readXML(files, 'worksheets/sheet1.xml', 1536 * KiB, 'worksheet')
    const lines = children(unique(table, 'sheetData'), 'row')
    guard(lines.length >= 2 && lines.length <= 2049)
    rows = lines.map((line, i) => {
      guard(line.getAttribute('r') === String(i + 1) && line.children.length <= 6)
      return children(line, 'c').map((c, j) => {
        guard(
          c.getAttribute('r') === 'ABCDEF'[j] + (i + 1) &&
            c.children.length === 1 &&
            c.getAttribute('t') === 's',
          '表格有跳列或单元格格式已改变。请下载原始表格。',
        )
        const v = unique(c, 'v')
        guard(
          v.children.length === 0 &&
            /^(0|[1-9]\d{0,3})$/.test(v.textContent) &&
            +v.textContent < items.length,
        )
        return items[+v.textContent]
      })
    })
  } catch (e) {
    if (e instanceof SheetIssue) throw e
    throw new SheetIssue('工作簿已损坏、加密或当前浏览器无法解压。请选择平台原始 XLSX。')
  } finally {
    await reader.close()
  }
  return rawTable(rows)
}
