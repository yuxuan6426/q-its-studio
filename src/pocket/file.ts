import { exact } from '../lab/engine.ts'
import { readEntry, scoreSheet, pairSheet, reportOf, type Sheet } from '../lab/notebook.ts'
import { type Settings, projectFile, readProject } from '../composer/project.ts'
import { type Card, openDeck } from '../composer/gaps.ts'
import { toRoll } from '../composer/transfer.ts'
import { validScore, type Score } from '../composer/score.ts'

export const marker = '__QITS_DATA_GOES_HERE__'
export const startTag = '<script type="application/json" id="qits-data">'
export type Payload =
  | ReturnType<typeof projectFile>
  | Card
  | { format: 'qits.sheets.1'; records: ReturnType<typeof reportOf>[] }

export function collectSheets(a: Sheet, b?: Sheet): Payload {
  return { format: 'qits.sheets.1', records: (b ? [a, b] : [a]).map(reportOf) }
}
export type Item = { score: Score; record?: Sheet }
export type Pocket = {
  items: Item[]
  settings: Settings
  deck?: ReturnType<typeof openDeck>
  data: Payload
}
export function openPocket(data: unknown): Pocket {
  if (!data || typeof data !== 'object' || !('format' in data)) throw Error('未发现实验。')
  const defaults: Settings = { bpm: 104, mix: 'blend', objective: null }
  if (data.format === 'qits.sheets.1') {
    if (
      !('records' in data) ||
      !exact(data, ['format', 'records']) ||
      !Array.isArray(data.records) ||
      ![1, 2].includes(data.records.length)
    )
      throw Error('请选择一条记录或一组对照。')
    const records = [...data.records].map((v) => {
      const entry = readEntry(v)
      return 'raw' in entry
        ? scoreSheet({ r: entry, imported: true, note: '' })
        : pairSheet({ t: entry, imported: true, note: '', forecast: null })
    })
    if (records[0].n !== records.at(-1)!.n) throw Error('两份记录的轨数必须相同。')
    const items = records.map((record) => ({
      score: record.type === 'score' ? record.source.score : toRoll(record.source.d),
      record,
    }))
    return { items, settings: defaults, data: collectSheets(records[0], records[1]) }
  }
  if (data.format === 'qits.gaps.1') {
    const deck = openDeck(data)
    return {
      items: [{ score: deck.card.base }],
      settings: { ...defaults, objective: deck.card.target },
      deck,
      data: deck.card,
    }
  }
  const { score, settings } = readProject(data)
  if (!validScore(score)) throw Error('补齐连线后即可导出离线演示。')
  return { items: [{ score }], settings: settings ?? defaults, data: projectFile(score, settings) }
}
// A tilted XZ measurement has to be compiled into explicit gates in
// the roll. For a two-preparation comparison remove all readout changes
// and start both copies with the same (editable) Z measurement.
export function hasTiltedReadout(spec: Pocket) {
  return spec.items.some(
    ({ record: r }) =>
      r?.type === 'pair' && r.source.d.axes.some((x) => typeof x === 'number' && x !== 0 && x !== 90),
  )
}
export function preparationView(spec: Pocket): Pocket {
  return {
    ...spec,
    items: spec.items.map(({ record, score }) => {
      if (!record) throw Error('需要实验记录。')
      return {
        score:
          record.type === 'pair'
            ? toRoll({ ...record.source.d, axes: [0, 0] })
            : { ...score, axes: score.axes.map(() => 'Z' as const) },
      }
    }),
  }
}
// Only validated experiment fields are carried over. No titles, prompts,
// timestamps, user notes, browser identifiers or platform task references.
export function embedPocket(template: string, payload: unknown) {
  const packed = JSON.stringify(openPocket(payload).data)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
  const parts = template.split(marker)
  if (parts.length !== 2 || !parts[0].endsWith(startTag) || !parts[1].startsWith('</script>'))
    throw Error('需要本版随身实验模板。')
  return parts[0] + packed + parts[1]
}
export function readPocketHTML(text: string) {
  const chunks = text.split(startTag)
  if (chunks.length !== 2) throw Error('实验数据段不唯一。')
  const end = chunks[1].indexOf('</script>')
  if (end < 1 || end > 300000) throw Error('请检查实验数据长度。')
  return openPocket(JSON.parse(chunks[1].slice(0, end)))
}
