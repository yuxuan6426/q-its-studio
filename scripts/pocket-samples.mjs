// Three examples, generated entirely from the teaching data in this repository.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { embedPocket } from '../src/pocket/file.ts'
import { projectFile } from '../src/composer/project.ts'
import { exampleDeck } from '../src/composer/gapExamples.ts'
import { starter } from '../src/composer/targets.ts'
import samples from '../src/content/premieres.json' with { type: 'json' }

const dir = join('test-results', 'pocket')
const template = readFileSync('dist/pocket.txt', 'utf8')
const records = ['三轨合奏原稿', '三轨合奏调优稿'].map(
  (title) =>
    samples.entries.find((x) => x.title === title && x.report.entry.backend === 'tianyan176').report,
)
const products = {
  piano: projectFile(starter(), { bpm: 104, mix: 'blend', objective: null }),
  challenge: exampleDeck(1).card,
  hardware: { format: 'qits.sheets.1', records },
}
mkdirSync(dir, { recursive: true })
for (const [k, packet] of Object.entries(products))
  writeFileSync(join(dir, k + '.html'), embedPocket(template, packet))
console.log('Wrote', Object.keys(products).length, 'offline experiments to', dir)
