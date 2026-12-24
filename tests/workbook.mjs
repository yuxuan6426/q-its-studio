// Minimal synthetic copy of the subset of spreadsheet XML used in a
// statusResult export. No actual device workbook or job number is needed.
import { Uint8ArrayWriter, TextReader, ZipWriter } from '@zip.js/zip.js/index-native.js'
import { receipt } from '../src/lab/recovery.ts'
import { bell } from '../src/lab/engine.ts'
import { id } from '../src/lab/runs.ts'

export function archivedSpec() {
  return receipt({ id: id(), pair: [20, 26], d: bell(), noise: [0, 0], shots: 64, backend: 'tianyan176' })
}
export async function mockWorkbook({
  header = 'Q20',
  rows = 64,
  sheet = 'statusResult',
  formula = false,
} = {}) {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  const put = async (path, text) => zip.add('xl/' + path, new TextReader(text))
  await put(
    'workbook.xml',
    `<workbook xmlns="${ns}" xmlns:r="${office}"><sheets><sheet name="${sheet}" r:id="r1"/><sheet name="graphResult" r:id="r2"/></sheets></workbook>`,
  )
  const links = [
    ['worksheet', 'worksheets/sheet1.xml'],
    ['worksheet', 'worksheets/sheet2.xml'],
    ['sharedStrings', 'sharedStrings.xml'],
  ]
  await put(
    '_rels/workbook.xml.rels',
    `<Relationships xmlns="${pkg}">${links.map(([type, target], i) => `<Relationship Id="r${i + 1}" Type="${office}/${type}" Target="${target}"/>`).join('')}</Relationships>`,
  )
  await put(
    'sharedStrings.xml',
    `<sst xmlns="${ns}">${['Q26', header, '0', '1'].map((x) => '<si><t>' + x + '</t></si>').join('')}</sst>`,
  )
  const cells = (r, values) =>
    `<row r="${r}">${values.map((v, n) => `<c t="s" r="${'AB'[n]}${r}">${formula && r === 2 ? '<f>0+1</f>' : ''}<v>${v}</v></c>`).join('')}</row>`
  const body = Array.from({ length: rows }, (_, i) => cells(i + 2, i % 4 ? [2, 3] : [3, 2])).join('')
  await put(
    'worksheets/sheet1.xml',
    `<worksheet xmlns="${ns}"><sheetData>${cells(1, [0, 1])}${body}</sheetData></worksheet>`,
  )
  await put(
    'worksheets/sheet2.xml',
    `<worksheet xmlns="${ns}"><sheetData><row r="1"><c r="A1"><v>0.999999</v></c></row></sheetData></worksheet>`,
  )
  return {
    name: 'test.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await zip.close()),
  }
}
